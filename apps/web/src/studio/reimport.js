import {layoutFor} from "./lesson-path.js";
import {setBook} from "./piano-book.js";
import {purpose} from "./import-goal.js";
import {alike} from "./book-merge.js";

// Keep the original draft as an independent version. Carry decisions only
// across the same file (or authorised link), slice and identical source score.
export function sameRecording(a,b,left,right){
  if(a?.digest&&b?.digest)return a.digest===b.digest&&a.start===b.start&&a.end===b.end;
  if(!left||!right)return false;
  return !!((left.file&&left.file===right.file)||(left.url&&left.url===right.url))&&
    left.clip?.start===right.clip?.start&&left.clip?.end===right.clip?.end;
}
function notation(doc){
  const {song}=doc;
  const result=song.analysis?.astra;
  return [doc.allNotes().map(n=>[n.pitch,n.startBeat,n.durationBeats,n.velocity,n.hand]),doc.harmony,
    result?.events,result?.left,result?.gaps,result?.melodyGaps];
}
export function beforeImport(doc){
  const prior=doc.song;
  const book=doc.provenance?.piano17;
  if(!prior||book?.format!==1)return ()=>false;
  const priorNotes=notation(doc);
  return ()=>{
    const song=doc.song;
    if(!sameRecording(prior.analysis?.sourceProof,song.analysis?.sourceProof,purpose(prior),purpose(song)))return false;
    if(book.source!==layoutFor(doc).score||!alike(priorNotes,notation(doc)))return false;
    setBook(doc,book);
    return true;
  };
}
