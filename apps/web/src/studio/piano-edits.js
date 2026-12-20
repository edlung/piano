import {playability} from "./piano-score.js";

const tick=beat=>Math.round(480*beat);
function must(pass){
  if(!pass)throw Error("Правка не подходит для этих тактов и выбранной руки. Исходная версия сохранена.");
}
function within(n,bar,hand){
  return n.hand===hand&&tick(n.startBeat)>=tick(bar.a)&&tick(n.startBeat)<tick(bar.b);
}

// Both the local editor and the isolated lab use the same one-bar contract.
// Selection and revision always come from the host, never from the proposal.
export function applyEdits(score,version,selection,changes) {
  const {first,last,hand}=selection;
  must(["right","left"].includes(hand)&&Array.isArray(changes)&&changes.length&&changes.length<=last-first+1);
  const touched=new Set(),review=new Set();
  let notes=version.notes;
  for(const edit of changes) {
    const i=edit.bar-1;
    const bar=score.bars[i];
    must(bar&&Number.isInteger(edit.bar)&&edit.revision===version.revision&&i>=first&&i<=last&&!touched.has(i));
    touched.add(i);
    const before=notes.filter(n=>within(n,bar,hand));
    const manual=edit.intent==="note";
    must((before.length||manual)&&Array.isArray(edit.keep)&&Array.isArray(edit.review)&&Array.isArray(edit.add)&&edit.add.length<=64);
    const ids=new Set(before.map(n=>n.id));
    for(const group of [edit.keep,edit.review])must(new Set(group).size===group.length&&group.every(id=>ids.has(id)));
    if(edit.review.length)review.add(i);
    const keep=new Set([...edit.keep,...edit.review]);
    // A tie across the right selection edge must survive unchanged.
    must(before.every(n=>keep.has(n.id)||tick(n.startBeat+n.durationBeats)<=tick(score.bars[last].b)));
    const add=edit.add.map((n,j)=>{
      must(n.hand===hand&&["pitch","tick","length","velocity"].every(k=>Number.isInteger(n[k]))&&
        n.pitch>=21&&n.pitch<=108&&n.length>0&&n.tick>=0&&n.length+n.tick<=tick(bar.b-bar.a)&&
        n.velocity>=1&&n.velocity<=127&&["arranged_bass","arranged_chord","harmony","melody"].includes(n.role));
      if(manual){
        must(n.role==="melody"&&(edit.restore===true&&(hand==="right"||
          edit.filtered===true&&edit.add.length===1&&edit.keep.length===before.length)||before.some(orig=>
          Math.abs(orig.pitch-n.pitch)===12&&tick(orig.startBeat-bar.a)===n.tick&&tick(orig.durationBeats)===n.length)));
      }else if(n.role==="melody")must(before.some(orig=>orig.pitch===n.pitch&&tick(orig.startBeat-bar.a)===n.tick));
      else must(bar.chord?.tones.includes(n.pitch%12));
      return {hand,pitch:n.pitch,startBeat:bar.a+n.tick/480,durationBeats:n.length/480,velocity:n.velocity,
        id:"rev-"+version.revision+"-"+i+"-"+j,generated:true,role:n.role};
    });
    must(keep.size+add.length>0||manual&&before.length===1);
    notes=notes.filter(n=>!ids.has(n.id)||keep.has(n.id)).concat(add);
  }
  must(notes.length>0);
  const check=playability(notes,score.map,version.level,version.span,false,version.leftSpan??version.span);
  if(check.errors.length)throw Error(check.errors[0].reason+". Правка отклонена.");
  must(new Set(notes.map(n=>n.id)).size===notes.length);
  return {...version,notes:check.accepted,revision:version.revision+1,review:[...review]};
}

export function propose(score,version,selection,command){
  const {first,last,hand}=selection;
  const text=command.trim().toLowerCase();
  const limits=/такт[а-я]*\s*(\d+)(?:\s*[-‒–—]\s*(\d+))?/.exec(text);
  if(limits && (Number(limits[1])!==first+1||Number(limits[2]??limits[1])!==last+1))
    throw Error("Такты в команде и в полях не совпадают.");
  if((/прав(ая|ой|ую)/u.test(text)&&hand==="left")||(/левую|бас/.test(text)&&hand==="right"))
    throw Error("Выберите указанную в команде руку.");
  const reduce=/бас|одиноч|мелоди|проще|упрост/.test(text);
  const soften=/тише|мягче|плавне/.test(text);
  if(!reduce&&!soften)throw Error("Поддерживаются одиночный бас, мелодия и более тихое исполнение.");
  const edits=[];
  for(const bar of score.bars.slice(first,last+1)){
    const before=version.notes.filter(n=>within(n,bar,hand));
    if(!before.length)continue;
    const chosen=reduce?(hand==="left"?[before[0]]:before.filter(n=>!n.generated)):before;
    const change={revision:version.revision,bar:bar.i+1,keep:[],add:[],review:[]};
    for(const n of chosen) {
      if(!soften||n.startBeat+n.durationBeats>bar.b)change.keep.push(n.id);
      else change.add.push({pitch:n.pitch,hand,velocity:Math.max(1,Math.round((n.velocity??70)*.72)),
        tick:tick(n.startBeat-bar.a),length:tick(n.durationBeats),role:"melody"});
    }
    if(change.add.length||change.keep.length!==before.length)edits.push(change);
  }
  if(!edits.length)throw Error("В этих тактах нечего менять. Выберите другую руку или задачу.");
  return edits;
}
