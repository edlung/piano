// Suggestions, never automatic deletions. Score time is in beats, comparison
// with another recognizer uses the tempo map and an absolute 90 ms window.
const names={missing:"Пробелы в мелодии",octave:"Октавы",density:"Плотность",harmony:"Гармония"};
export const issues=Object.entries(names);

function octave(right,reference,ms){
  const peaks=right.filter((n,i)=>!i||n.startBeat!==right[i-1].startBeat);
  // A near-octave excursion and immediate return, ignoring octave doublings.
  for(let i=1;i<peaks.length-1;i++){
    const [a,b,c]=peaks.slice(i-1,i+2);
    if(Math.abs(a.pitch-c.pitch)<=3&&Math.abs(Math.abs(a.pitch-b.pitch)-12)<=1&&
       ms(c)-ms(a)<1400&&!right.some(n=>n.startBeat===b.startBeat&&Math.abs(n.pitch-b.pitch)===12))return true;
  }
  if(!reference.length||!right.length)return false;
  let pos=0,differences=0;
  for(const n of right){
    const t=ms(n);
    while(pos<reference.length&&ms(reference[pos])<t-90)pos++;
    let exact=false,other=false;
    for(let j=pos;j<reference.length&&ms(reference[j])<=t+90;j++){
      const delta=Math.abs(reference[j].pitch-n.pitch);
      exact ||= !delta;other ||= delta===12;
    }
    if(other&&!exact&&!right.some(x=>Math.abs(ms(x)-t)<=90&&Math.abs(x.pitch-n.pitch)===12))differences++;
  }
  return differences>=Math.max(Math.min(2,right.length),right.length*.6);
}

// A bar can begin on the tail of a different chord. Check at the note,
// allowing common seventh chords and ignoring unrecognized extensions.
function chordAt(chords,at,fallback){
  if(!chords.length)return fallback;
  const label=chords.find(c=>c.start<=at&&at<c.end)?.name;
  const m=/^([A-G])([b#]?)(m|min|maj)?(7)?$/.exec(label||"");
  if(!m)return null;
  const root=({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[m[1]]+(m[2]==="#"?1:m[2]==="b"?-1:0);
  const intervals=[0,m[3]==="m"||m[3]==="min"?3:4,7];
  if(m[4])intervals.push(m[3]==="maj"?11:10);
  return {label,tones:intervals.map(d=>(root+d+12)%12)};
}

function crowded(notes,bar,ms,level){
  const beats=bar.b-bar.a;
  if(notes.length>Math.max(3,beats*[1.5,3.25,5][level]))return true;
  const limit=[4,8,12][level];
  return notes.some((n,i)=>i>=limit&&ms(n)-ms(notes[i-limit])<1000);
}

export function reviewScore(score,version,local=score){
  const flags=[];
  const ms=n=>score.map.beatToSeconds(n.startBeat)*1000;
  const notes=version.notes;
  let cursor=0,heldUntil=0,lastMelody=-2;
  const byBar=score.bars.map(bar=>{
    const start=cursor;
    while(cursor<notes.length&&notes[cursor].startBeat<bar.b)cursor++;
    return notes.slice(start,cursor);
  });
  for(const {i,a,b,chord} of score.bars){
    const flag=(kind,reason)=>flags.push({i,kind,reason});
    const right=byBar[i].filter(n=>n.hand==="right");
    const left=byBar[i].filter(n=>n.hand==="left");
    const ref=local.bars[i]?.notes.filter(n=>n.hand==="right")??[];
    const middle=left.length&&lastMelody===i-1&&byBar[i+1]?.some(n=>n.hand==="right");
    if(!right.length&&heldUntil<=a&&(ref.length>=2||middle))
      flag("missing",ref.length>=2?"В исходной партии есть верхний голос. Проверьте паузу правой руки.":
        "Сопровождение продолжается между двумя фразами. Здесь может быть пауза или пропущенная мелодия.");
    if(right.length)lastMelody=i;
    for(const n of right)heldUntil=Math.max(heldUntil,n.startBeat+n.durationBeats);
    if(octave(right,local===score?[]:ref,ms))
      flag("octave","Возможен сдвиг на октаву. Сравните высоту мелодии с оригиналом.");
    const heavy=[left,right].find(group=>crowded(group,{a,b},ms,version.level));
    if(heavy)flag("density",(heavy===left?"Левая":"Правая")+" рука · "+heavy.length+" нажатий за такт. Попробуйте медленнее или упростите фразу.");
    if(chord&&!chord.inferred){
      const strong=left.filter(n=>Math.abs(n.startBeat-a-Math.round(n.startBeat-a))<.14||n.durationBeats>=.75);
      const mismatches=new Map();
      for(const n of strong){
        const active=chordAt(score.harmony??[],ms(n)/1000,chord);
        if(!active||active.tones.includes(n.pitch%12))continue;
        mismatches.set(active.label,(mismatches.get(active.label)||0)+1);
      }
      const suspect=Array.from(mismatches).find(([,n])=>n>=2&&n*2>strong.length);
      if(suspect)flag("harmony","Опорные ноты баса расходятся с аккордом "+suspect[0]+". Проверьте смену аккорда на слух.");
    }
  }
  return flags;
}
