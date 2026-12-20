import {overlapPreview} from "./edition-merge.js";
import {action,node} from "./elements.js";
import {phrasePlayer} from "./phrase-audio.js";
import {loadProject} from "../project-store.js";

export function conflictListen(parent,app,project){
  const left=app.doc.provenance?.piano17;
  if(!left)return;
  const listen=phrasePlayer(app),cursor=node("span",parent,"","pianoCursor");
  let active=true;
  app.disposeWithPanel(()=>{active=false;});
  function add(book,label){
    const music=(Array.isArray(book?.preview)?book.preview:[]).slice(0,256).filter(row=>Array.isArray(row)&&
      row.length===4&&row.every(Number.isFinite)&&row[0]>=21&&row[0]<=108&&row[1]>=0&&row[1]<180&&row[2]>0&&row[2]<=180&&row[3]>=1&&row[3]<=127)
      .map(([pitch,time,length,velocity])=>({pitch,time,length,velocity}));
    if(!music.length)return;
    const duration=Math.max(...music.map(n=>n.time+n.length));
    const btn=action(parent,label,()=>listen.play({music,start:0,duration},"music",btn,cursor,1));
    btn.setAttribute("aria-pressed","false");
  }
  add(left,"Послушать свою версию");
  const open=action(parent,"Сравнить с Mac mini",async()=>{
    try{
      const other=await loadProject(project);
      if(!active||app.library.linked()?.id!==project)return;
      if(!other.provenance?.piano17?.preview?.length)throw Error();
      const describe=book=>{
        const goal=book.practice20?.goal;
        return [book.config?.tempo+" %",goal?.reading?"С нотами":"Наизусть",goal?.date,
          Array.isArray(goal?.entries)&&goal.entries.length?"Такты "+goal.entries.slice(0,32).map(i=>i+1).join(", "):"Общий контроль"].filter(Boolean).join(" · ");
      };
      const mine=describe(left),theirs=describe(other.provenance.piano17);
      if(mine!==theirs){
        node("p",parent,"Моя цель · "+mine);
        node("p",parent,"Цель на Mac mini · "+theirs);
        node("small",parent,"Сохраните отдельную копию, чтобы оставить обе цели.");
      }
      const conflict=overlapPreview(app.doc,left,other.provenance.piano17);
      if(conflict){
        node("strong",parent,"Пересечение правок · такт "+conflict.bar);
        add({preview:conflict.local},"Мой такт "+conflict.bar);
        add({preview:conflict.other},"Такт "+conflict.bar+" с Mac mini");
      }
      add(other.provenance.piano17,"Послушать версию с Mac mini");
      open.remove();
    }catch{open.textContent="Версия недоступна · повторить";}
  });
}
