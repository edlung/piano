import {scope} from "./import-cache.js";
import {applyEdits} from "./piano-edits.js";

// Retain only validated deltas. A reload never needs the original photo,
// command, URL, job token or audio file to reproduce accepted edits.
const key=()=>"piano:versions:1:"+scope();
function rows(){
  try{
    const saved=JSON.parse(localStorage.getItem(key())||"[]");
    return Array.isArray(saved)?saved.filter(row=>row&&Array.isArray(row.edits)).slice(0,16):[];
  }catch{return [];}
}
export function restoreVersions(score,id,initial) {
  const history=[initial];
  const found=rows().find(row=>row.id===id);
  for(const edit of found?.edits?.slice(0,32)??[]){
    try{
      const {selection,changes}=edit;
      if(!Number.isInteger(selection.first)||selection.first<0||!Number.isInteger(selection.last)||
        selection.last>=score.bars.length)break;
      history.push({...applyEdits(score,history.at(-1),selection,changes),edit});
    }catch{break;}
  }
  return history;
}
export function saveVersions(id,history){
  const edits=history.slice(1).map(v=>v.edit);
  if(edits.length>32)return false;
  const keep=rows().filter(row=>row.id!==id);
  if(edits.length)keep.unshift({id,edits});
  try{
    localStorage.setItem(key(),JSON.stringify(keep.slice(0,16)));
    return true;
  }catch{return false;}
}
export function clearVersions(){
  localStorage.removeItem(key());
}
