// Partwise MusicXML, including the compressed .mxl container. Only score XML
// is read. Images, external identifiers and embedded files are never loaded.
import { writeArrangementMidi } from "../midi-writer.js";

const limit=12*1024*1024;
const number=(el,path,fallback=0)=>Number(el.querySelector(path)?.textContent ?? fallback);
const steps=[0,2,4,5,7,9,11];

function parseXml(text) {
  if(text.length>limit || /<!ENTITY/i.test(text)) throw Error("Небезопасное или слишком большое описание нот.");
  const doc=new DOMParser().parseFromString(text,"application/xml");
  if(doc.querySelector("parsererror")) throw Error("Не удалось прочитать MusicXML.");
  return doc;
}

async function unpack(bytes) {
  const data=new DataView(bytes.buffer);
  const word=i=>data.getUint16(i,true), long=i=>data.getUint32(i,true);
  let end=bytes.length-22;
  while(end>=0 && long(end)!==0x06054b50) end--;
  if(end<0 || word(end+10)>512) throw Error("Неверный архив MXL.");
  let cursor=long(end+16);
  const entries=new Map();
  for(let i=0;i<word(end+10);i++) {
    if(long(cursor)!==0x02014b50) throw Error("Повреждённый архив MXL.");
    const name=new TextDecoder().decode(bytes.subarray(cursor+46,cursor+46+word(cursor+28)));
    entries.set(name,{method:word(cursor+10),length:long(cursor+20),offset:long(cursor+42)});
    cursor+=46+word(cursor+28)+word(cursor+30)+word(cursor+32);
  }
  async function xml(name) {
    const e=entries.get(name);
    if(!e || ![0,8].includes(e.method) || long(e.offset)!==0x04034b50) throw Error("В MXL не найдена партитура.");
    const start=e.offset+30+word(e.offset+26)+word(e.offset+28);
    const stream=new Blob([bytes.slice(start,start+e.length)]).stream();
    const reader=(e.method ? stream.pipeThrough(new DecompressionStream("deflate-raw")) : stream).getReader();
    const parts=[];
    let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done) break;
      if((size+=value.length)>limit) {await reader.cancel(); throw Error("Слишком большой файл нот.");}
      parts.push(value);
    }
    return parseXml(await new Blob(parts).text());
  }
  const header=await xml("META-INF/container.xml");
  return xml(header.querySelector("rootfile")?.getAttribute("full-path"));
}

export async function readScore(file) {
  if(file.size>limit) throw Error("MusicXML ограничен 12 МиБ.");
  const xml=/\.mxl$/i.test(file.name)?await unpack(new Uint8Array(await file.arrayBuffer())):parseXml(await file.text());
  if(xml.documentElement.localName!=="score-partwise") throw Error("Нужен MusicXML в формате score-partwise.");
  const title=xml.querySelector("work-title, movement-title")?.textContent?.trim() || file.name.replace(/\.[^.]+$/,"");
  const tempoEvents=[],meterEvents=[],pedalEvents=[],notes=[];
  const ties=new Map();
  const parts=Array.from(xml.querySelectorAll("score-partwise > part"));
  for(const [idx,part] of parts.entries()) {
    let divisions=1,bar=0,barLength=4,transpose=0;
    for(const measure of part.querySelectorAll(":scope > measure")) {
      let at=bar,prev=bar,end=bar;
      for(const el of measure.children) {
        const duration=number(el,"duration")/divisions;
        if(el.localName==="attributes"){
          divisions=Math.max(1,number(el,"divisions",divisions));
          transpose=number(el,"transpose chromatic",transpose);
          const numerator=number(el,"time beats"),denominator=number(el,"time beat-type");
          if(numerator>0 && [1,2,4,8,16,32].includes(denominator)) {
            meterEvents.push({beat:bar,numerator,denominator});
            barLength=numerator*4/denominator;
          }
        } else if(el.localName==="backup") at=Math.max(bar,at-duration);
        else if(el.localName==="forward") at+=duration;
        else if(el.localName==="direction" || el.localName==="sound"){
          const sound=el.localName==="sound"?el:el.querySelector("sound");
          const bpm=Number(sound?.getAttribute("tempo")) || number(el,"per-minute");
          const when=Math.max(0,at+number(el,"offset")/divisions);
          if(bpm>=10 && bpm<=500) tempoEvents.push({beat:when,bpm});
          const pedal=el.querySelector("pedal")?.getAttribute("type");
          if(pedal) pedalEvents.push({beat:when,value:pedal==="stop"?0:127});
        } else if(el.localName==="note" && duration>0) {
          const chord=el.querySelector("chord");
          if(!chord){prev=at;at+=duration;}
          end=Math.max(end,prev+duration);
          const step="CDEFGAB".indexOf(el.querySelector("pitch step")?.textContent ?? "?");
          if(step<0) continue;
          const pitch=(number(el,"pitch octave")+1)*12+steps[step]+number(el,"pitch alter")+transpose;
          if(!Number.isInteger(pitch) || pitch<21 || pitch>108) continue;
          const key=[idx,number(el,"staff"),number(el,"voice"),pitch].join("/");
          const existing=ties.get(key);
          const note=existing && el.querySelector('tie[type="stop"]') ? existing :
            {pitch,startBeat:prev,durationBeats:duration,velocity:84,
             hand:el.querySelector("staff")?(number(el,"staff")===2?"left":"right"):(idx>0 || pitch<60?"left":"right")};
          if(note===existing) note.durationBeats+=duration;
          else notes.push(note);
          if(el.querySelector('tie[type="start"]')) ties.set(key,note); else ties.delete(key);
          if(notes.length>30000 || !Number.isFinite(at) || at>100000) throw Error("Партитура слишком длинная.");
        }
        end=Math.max(end,at);
      }
      bar=end>bar?end:bar+barLength;
    }
  }
  if(!notes.length) throw Error("В MusicXML нет доступных нот фортепиано.");
  const score=writeArrangementMidi({tempoEvents,meterEvents,pedalEvents,timeSignature:meterEvents[0]},
    {rightHand:notes.filter(n=>n.hand==="right"),leftHand:notes.filter(n=>n.hand==="left")});
  return {title,buffer:score.buffer};
}

const encode=text=>String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
function pitchXml(pitch) {
  const pc=pitch%12,step=steps.filter(v=>v<=pc).length-1;
  return "<pitch><step>"+"CDEFGAB"[step]+"</step><alter>"+(pc-steps[step])+"</alter><octave>"+(Math.floor(pitch/12)-1)+"</octave></pitch>";
}

// Independent voices with explicit backups preserve overlapping note lengths.
export function exportScore(doc) {
  const tick=b=>Math.round(480*b);
  const xml=['<?xml version="1.0" encoding="UTF-8"?>','<score-partwise version="4.0"><work><work-title>'+encode(doc.song.title)+'</work-title></work>',
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'];
  const count=doc.barCount();
  for(let i=0;i<count;i++){
    const a=doc.beatAtBarIndex(i),b=doc.beatAtBarIndex(i+1);
    const len=tick(b-a);
    const meter=doc.song.meterEvents?.filter(m=>m.beat<=a).at(-1) ?? doc.song.timeSignature ?? {numerator:4,denominator:4};
    xml.push('<measure number="'+(i+1)+'"><attributes><divisions>480</divisions><time><beats>'+meter.numerator+'</beats><beat-type>'+meter.denominator+'</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>');
    for(const event of doc.song.tempoEvents ?? []) if(event.beat>=a && event.beat<b)
      xml.push('<direction><direction-type><words>♩ = '+Number(event.bpm)+'</words></direction-type><offset>'+tick(event.beat-a)+'</offset><sound tempo="'+Number(event.bpm)+'"/></direction>');
    let cursor=0;
    const voices=[[],[]];
    for(const note of doc.notesIn(a,b,"both")){
      const end=note.startBeat+note.durationBeats;
      if(end<=a || note.startBeat>=b) continue;
      const start=Math.max(0,tick(note.startBeat-a)),stop=Math.min(len,tick(end-a));
      if(stop<=start) continue;
      const staff=note.hand==="left"?2:1;
      const v=voices[staff-1];
      let j=v.findIndex(pos=>pos<=start);
      if(j<0) j=v.length;
      v[j]=stop;
      if(cursor>start) xml.push("<backup><duration>"+(cursor-start)+"</duration></backup>");
      if(cursor<start) xml.push("<forward><duration>"+(start-cursor)+"</duration></forward>");
      xml.push("<note>"+pitchXml(note.pitch)+"<duration>"+(stop-start)+"</duration>"+
        (note.startBeat<a?'<tie type="stop"/>':"")+(end>b?'<tie type="start"/>':"")+
        "<voice>"+(j*2+staff)+"</voice><staff>"+staff+"</staff></note>");
      cursor=stop;
    }
    if(cursor<len) xml.push("<forward><duration>"+(len-cursor)+"</duration></forward>");
    xml.push("</measure>");
  }
  return xml.join("")+"</part></score-partwise>";
}
