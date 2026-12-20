import {comparisonSource,listeningStudy} from "./blind-study.js";
import {names} from "./astra-controls.js";
import {action,node} from "./elements.js";
import {shapeVersion,colors} from "./arranger-style.js";

// Approximate equal energy on the MIDI timeline. Apply a single gain per
// side to preserve dynamics, without changing either exported arrangement.
export function balancedPair(lists,map,a,b){
  const energy=lists.map(notes=>Math.sqrt(notes.reduce((sum,n)=>{
    const from=Math.max(a,n.startBeat),end=Math.min(b,n.startBeat+n.durationBeats);
    return sum+(n.velocity??75)**2*Math.max(0,map.beatToSeconds(end)-map.beatToSeconds(from));
  },0)));
  const floor=Math.min(...energy);
  return lists.map((notes,i)=>notes.map(n=>({...n,velocity:Math.max(1,Math.round((n.velocity??75)*(floor?floor/energy[i]:1)))})));
}
export function blindListen(parent,session,listen,read,scores,meta){
  const section=node("details",parent,"","handSettings blindListen");
  section.hidden=true; // Do not accept a vote before the edition has been built.
  node("summary",section,"Сравнить сопровождение вслепую");
  node("small",section,"Два рисунка в одном темпе. Громкость выровнена приблизительно по силе и длине нот.");
  let pair=null;
  function reset(){
    listen.stop();pair=null;status.textContent="";
  }
  const study=listeningStudy(section,session,scores,meta,reset,read);
  const row=node("div",section,"","pianoButtons");
  const status=node("small",section);
  function prepare(){
    if(pair)return pair;
    const {score,v,parts}=read();
    const {first,last,config}=session;
    const editions=study.cloud();
    const modes=editions?["local","studio"]:["bass","wave"];
    if(study.reversed())modes.reverse();
    const arrangements=modes.map(style=>editions?comparisonSource(scores[style],session.level,session.span):
      shapeVersion(score,v,{...config,style,density:1,styles:[]},parts).notes);
    const notes=balancedPair(arrangements,score.map,score.bars[first].a,score.bars[last].b);
    return pair={notes,modes,first,last};
  }
  for(const [i,title] of ["Вариант A","Вариант B"].entries()){
    const b=action(row,title,()=>{
      const {notes,first,last}=prepare();
      listen.phrase(b,notes[i],first,last,session.config.tempo/100);
    });
    b.setAttribute("aria-pressed","false");
  }
  action(row,"Раскрыть названия",()=>{
    if(!study.reveal())return;
    const {modes}=prepare();
    const labels=study.cloud()?names:colors;
    status.textContent="A · "+labels[modes[0]]+" / B · "+labels[modes[1]];
  });
  section.querySelector("summary").after(section.querySelector("small"),section.querySelector("label"),row);
  return {accepted:study.accepted,undone:study.undone,refresh:locked=>{
    pair=null;status.textContent="";study.visible();
    section.hidden=!!locked||session.level===0&&!scores.studio;
  }};
}
