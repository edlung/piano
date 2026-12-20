import {applyEdits} from "./piano-edits.js";
import {reach,heldIn} from "./arrangement-trial.js";
import {stageScore,perform} from "./stage-play.js";
import {action,node,rangeName} from "./elements.js";

const inRange=(notes,a,b,hand)=>notes.filter(n=>n.hand===hand&&n.startBeat>=a&&n.startBeat<b);
export function simplifyBars(score,version,selection,history=[]){
  const {first,last,hand}=selection;
  if(last-first>=8||first<0||last<first||last>=score.bars.length)throw Error("Выберите от 1 до 8 тактов.");
  const changes=[],protectedBars=new Set();
  for(const item of history){
    const edit=item.edit;
    if(edit?.selection?.hand===hand)for(const change of edit.changes)protectedBars.add(change.bar-1);
  }
  for(let i=first;i<=last;i++){
    if(protectedBars.has(i))continue;
    const {a,b}=score.bars[i];
    const group=inRange(version.notes,a,b,hand).sort((x,y)=>x.startBeat-y.startBeat||x.pitch-y.pitch);
    const keep=[];
    for(const note of group){
      const prev=keep.at(-1);
      const accent=note.startBeat-a<.035&&(!prev||note.velocity>prev.velocity);
      const optional=note.generated&&["arranged_chord","arranged_bass","harmony"].includes(note.role);
      const chord=group.some(n=>n!==note&&n.role==="melody"&&Math.abs(n.startBeat-note.startBeat)<.04);
      const skip=hand==="right"?chord:prev&&(note.role==="arranged_chord"||
        note.startBeat-prev.startBeat<1.2||Math.abs(prev.pitch-note.pitch)>7);
      if(!optional||accent||note.accent||note.startBeat+note.durationBeats>b+.0001||
        /^rev-/.test(note.id)||!skip)keep.push(note);
    }
    if(keep.length&&keep.length<group.length)changes.push({revision:version.revision,bar:i+1,
      keep:keep.map(n=>n.id),review:[],add:[]});
  }
  if(!changes.length)return null;
  const result=applyEdits(score,version,selection,changes);
  return {...result,edit:{selection,changes}};
}

function describe(notes){
  const r=reach(notes);
  return (r.max>1?"аккорд до "+r.max+" нот · размах "+r.widest+" полут.":"по одной ноте")+" · скачков "+r.jumps+" · нот "+notes.length;
}

export function hardestBar(score,notes,first,last){
  let worst=null;
  for(const hand of ["left","right"]){
    const side=notes.filter(n=>n.hand===hand).sort((a,b)=>a.startBeat-b.startBeat);
    let k=0,prior,held=[];
    for(let bar=first;bar<=last;bar++){
      const {a,b}=score.bars[bar];
      held=held.filter(n=>n.startBeat+n.durationBeats>a);
      const from=k;
      while(k<side.length&&side[k].startBeat<b){
        if(side[k].startBeat+side[k].durationBeats>a)held.push(side[k]);
        k++;
      }
      if(!held.length)continue;
      const row=reach(heldIn(held,a,b));
      if(prior&&side[from]&&side[from].startBeat<b&&Math.abs(prior.pitch-side[from].pitch)>7)row.jumps++;
      prior=side[k-1];
      const load=row.widest+Math.max(0,row.max-3)*4+row.jumps*3;
      if(!worst||load>worst.load)worst={bar,hand,load,...row};
    }
  }
  return worst;
}
export function lighterPhrase(parent,app,listen,read,preview,choose){
  const pane=node("details",parent,"","lightPhrase");
  node("summary",pane,"Облегчить выбранные такты");
  const body=node("div",pane,"","lightBody");
  const holder=node("div",pane);
  let side="left",cancel=null;
  const results=new Map();
  let stamp;
  function stop(){
    cancel?.();cancel=null;
    pane.classList.remove("trying");body.hidden=false;
  }
  function draw(){
    stop();body.replaceChildren();
    if(!pane.open)return;
    try{
      const {version,score,selection,history,blocked,tempo}=read();
      const {first,last}=selection;
      if(blocked)throw Error("Сначала завершите текущую правку.");
      const worst=hardestBar(score,version.notes,first,last);
      if(worst){
        const name=worst.hand==="left"?"левая":"правая";
        node("small",body,"Наибольшая нагрузка · такт "+(worst.bar+1)+" · "+name+
          " · размах "+worst.widest+" полут. · скачков "+worst.jumps+". Учитываем удержание пальцами, без педали.");
        if(first!==last||side!==worst.hand)action(body,"Выбрать такт "+(worst.bar+1)+" · "+name,()=>{
          side=worst.hand;choose(worst.bar,worst.bar);
        });
      }
      if(last-first>=8)throw Error("Выберите от 1 до 8 тактов на карте.");
      if(stamp?.version!==version||stamp?.first!==first||stamp?.last!==last||stamp?.tempo!==tempo){
        results.clear();stamp={version,first,last,tempo};
      }
      const a=score.bars[first].a,b=score.bars[last].b;
      const pick={first,last,hand:side};
      node("p",body,rangeName(first,last)+" · темп "+tempo+" %. Уберём часть добавленного сопровождения. Сохраним мелодию и ручные правки.");
      const choices=node("div",body,"","pianoButtons");
      for(const hand of ["left","right"]){
        const btn=action(choices,hand==="left"?"Облегчить левую":"Облегчить правую",()=>{
          listen.stop();side=hand;draw();
        });
        btn.setAttribute("aria-pressed",String(hand===side));
      }
      const next=simplifyBars(score,version,pick,history);
      if(next){
        const before=inRange(version.notes,a,b,side),after=inRange(next.notes,a,b,side);
        const stats=row=>reach(heldIn(row.notes,a,b).filter(n=>n.hand===side));
        const old=stats(version),fresh=stats(next);
        const effect=fresh.jumps<old.jumps?"Меньше скачков":fresh.max<old.max?"Меньше клавиш в аккорде":
          fresh.widest<old.widest?"Уже размах":"Реже нажатия";
        node("small",body,effect+" · "+before.length+" → "+after.length+" нот","entryMessage");
      }
      const info=next?[version,next]:[version];
      for(const [i,row] of info.entries()){
        const box=node("section",body,"","lightTrial");
        const name=i?"Облегчённый":"Исходный";
        node("strong",box,name+" вариант");
        for(const hand of ["left","right"]){
          const notes=heldIn(row.notes,a,b).filter(n=>n.hand===hand);
          node("small",box,(hand==="left"?"Левая":"Правая")+" · "+(notes.length?describe(notes):"пауза"));
        }
        const controls=node("div",box,"","pianoButtons");
        const button=action(controls,"Слушать",()=>listen.phrase(button,row.notes,first,last,tempo/100));
        button.setAttribute("aria-label","Слушать · "+name+" вариант");
        const key=(i?side:"source");
        const play=action(controls,"Попробовать",()=>{
          listen.stop();
          const trial=stageScore(app.doc,row.notes,tempo,true,[],first,last);
          body.hidden=true;pane.classList.add("trying");
          cancel=perform(holder,app,trial,name+" · темп "+tempo+" %",result=>{
            if(result.complete)results.set(key,result);
            draw();
          });
        });
        play.setAttribute("aria-label","Попробовать · "+name+" вариант");
        const r=results.get(key);
        if(r)node("small",box,"Проба · "+r.hits+" из "+r.expected+" · лишних "+r.extras+" · без зачёта");
      }
      if(!next)node("p",body,"В этой руке нет лишнего сопровождения, которое можно безопасно убрать. Попробуйте другую руку или правку на слух.");
      else action(body,"Сравнить перед применением",()=>{
        listen.stop();pane.open=false;preview(next,pick,"Облегчение · "+rangeName(first,last));
      },"primaryButton");
    }catch(e){node("p",body,e.message);}
  }
  pane.ontoggle=()=>{listen.stop();draw();};
  return draw;
}
