import {recentId} from "../recent-store.js";
import {scope} from "../studio/import-cache.js";

// The recent id is only an index. Compare every byte before offering to reuse
// an edited document, including when the same file now has a different name.
export function sameMidi(left,right) {
  if(!(left instanceof ArrayBuffer) || left.byteLength!==right.byteLength)return false;
  const b=new Uint8Array(right);
  return new Uint8Array(left).every((value,i)=>value===b[i]);
}
async function choose(title,edited) {
  const dlg=/** @type {HTMLDialogElement} */(document.getElementById("sameMidi"));
  if(dlg.open)return "";
  dlg.querySelector("p").textContent="«"+title+"» уже есть на устройстве. Продолжить с прежним результатом"+
    (edited?" и правками":"")+" или открыть исходные ноты с чистого листа?";
  return new Promise(resolve=>{
    dlg.returnValue="";
    dlg.addEventListener("close",()=>resolve(dlg.returnValue),{once:true});
    dlg.showModal();
  });
}
export async function importMidi(player,buffer,name) {
  const {doc,drafts,recent,studio}=player;
  const who=scope(),song=doc.song;
  const id=recentId("midi",buffer);
  const entries=await recent.list().catch(()=>[]);
  if(song!==doc.song || scope()!==who)return;
  // Prefer the first import. A deliberately created copy has an independent id.
  const matching=[];
  for(const row of entries)if(row.kind==="midi" && row.id.includes(id)) {
    const kept=await recent.read(row.id).catch(()=>null);
    if(kept && sameMidi(kept.payload,buffer))matching.push(kept);
  }
  const saved=matching.find(r=>r.id===drafts.scopedId(id))??matching[0];
  const draft=saved && await drafts.read(saved.id);
  if(song!==doc.song || scope()!==who)return;
  if(draft) {
    const action=await choose(saved.title,draft.dirty);
    if(scope()!==who || song!==doc.song || !["resume","copy"].includes(action))return;
    if(action==="resume"){
      if(player.state.currentRecentId===saved.id && draft.project.documentId===doc.documentId) {
        player.notify("Продолжайте с текущей позиции. Результаты сохранены.");
        return;
      }
      if(!await drafts.allowChange() || who!==scope())return;
      const previous=await drafts.read(saved.id);
      if(!previous || who!==scope())return player.notify("Версия изменилась. Откройте её из недавних пьес.");
      await drafts.restore(saved.id,previous,player.seekToBeat,player.selectBarRange);
      studio?.library.restore(saved.id);
      await recent.remember(saved);
      player.updateModeHelp();player.updateUi();
      return;
    }
  }
  if(!await drafts.allowChange() || scope()!==who || song!==doc.song)return;
  player.loadMidiBuffer(buffer,name);
  const separate=!!saved || entries.some(r=>r.id===drafts.scopedId(id));
  player.rememberRecent("midi",buffer,buffer.slice(0),doc.song.title,separate);
}
