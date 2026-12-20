import {node,action,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {groupPerformance,hardest} from "./phrase-data.js";
import {compatible,takeStats} from "./take-compare.js";
import {phrasePlayer} from "./phrase-audio.js";
import {openIntent} from "./study-agenda.js";

const errors={miss:"пропущена нота",extra:"лишняя нота",late:"поздний вход",early:"ранний вход"};
export function comparable(a,b){
  return compatible(a,b)&&a.first===b.first&&a.last===b.last&&a.kind===b.kind&&a.edition===b.edition;
}
export function finding(now,before){
  if(!now?.notes?.length)return {text:"Нет входных нот. Проверьте клавиатуру и повторите."};
  const bars=groupPerformance(now);
  const target=bars[hardest(bars)];
  const error=target?.events.find(e=>e.kind!=="hit");
  const old=before&&comparable(now,before)?groupPerformance(before):[];
  const fixed=bars.find(bar=>!bar.errors&&old.some(b=>b.index===bar.index&&b.errors));
  const intro=fixed?"Такт "+(fixed.index+1)+" теперь без ошибок. ":"";
  if(error)return {text:intro+"Такт "+(target.index+1)+" · "+errors[error.kind]+".",bar:target.index,kind:error.kind};
  return {text:intro||(now.mode==="wait"?"Все ноты найдены. В ожидании ритм не оценивается.":
    "Все ноты на месте, входы в пределах допуска.")};
}

// Keystroke previews are scoped to this tab and account, never added to the
// library snapshot or the server journal as recordings.
export function feedback(app){
  let owner,player,rows=[];
  function stop(){player?.stop();player=null;}
  function render(parent,buttons,review,task,drill){
    stop();
    if(owner!==scope()){owner=scope();rows=[];}
    const {first,last,kind,edition}=task;
    const row=review&&{...review,id:crypto.randomUUID(),owner,first,last,kind,edition};
    const old=rows.find(r=>comparable(r,row));
    const info=finding(row,old);
    const line=node("small",parent,info.text,"lessonFinding");
    buttons.before(line);
    if(!row?.notes.length||row.partial)return;
    if(Number.isInteger(info.bar)){
      const end=Math.max(first,Math.min(info.bar,last));
      const start=Math.max(first,end-1);
      if(drill&&last>first)action(buttons,"Разобрать · "+rangeName(start,end),()=>drill({first:start,last:end}));
      action(buttons,"Исправить такт "+(end+1),()=>{stop();openIntent(app,{repair:end,back:{first,last}});});
    }
    if(row.mode!=="practice")return;
    rows=[row,...rows].slice(0,8);
    if(!old){
      node("small",parent,"Для сравнения повторите эту партию в том же темпе и режиме.","compareHint");
      return;
    }
    const stats=takeStats(row);
    const statsText=stats.velocity==null?"Динамика доступна при игре по MIDI.":"Сила MIDI · "+stats.velocity;
    const region=node("div",parent,"","attemptPair");
    const cursor=node("span",region,"","pairCursor");
    cursor.hidden=true;
    const duration=[...row.notes,...old.notes].reduce((m,n)=>Math.max(m,n.time+n.length),.1)+.15;
    for(const [title,take] of [["Как было",old],["Как сейчас",row]]){
      const b=action(region,title,()=>{
        if(owner!==scope())return;
        player??=phrasePlayer(app);
        const music=take.notes.slice().sort((a,b)=>a.time-b.time);
        void player.play({music,start:0,duration},"music",b,cursor,1);
      });
      b.setAttribute("aria-pressed","false");
    }
    node("small",parent,statsText+(stats.pedal==null?" Педаль не записана.":" Педаль записана."),"compareHint");
  }
  return {render,stop};
}
