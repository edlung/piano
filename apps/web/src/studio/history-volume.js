// One file, independent ordered sections. Check dimensions before concatenating.
const groups=["history","steps","fragments"];
const size=2048;
export const fileLimit=96*1024*1024;
const invalid=()=>{throw Error("Часть истории отсутствует или повреждена.");};
export function capacity(rows){
  if(rows.length>131072||new Blob([JSON.stringify(rows)]).size>32*1024*1024)
    throw Error("История упражнений превышает 32 МиБ. Сохраните исходный файл.");
}
export function segment(data){
  capacity(data.fragments);
  const counts=groups.map(k=>data[k].length);
  if(Math.max(...counts)<=size)return data;
  const parts=[];
  for(const key of groups){
    for(let i=0;i<data[key].length;i+=size){
      const rows=data[key].slice(i,i+size);
      parts.push({key,index:parts.length,offset:i,rows,first:id(rows[0]),last:id(rows.at(-1))});
    }
  }
  return {format:"piano-history-26",counts,parts};
}
const id=e=>e?.uid??e?.attempt??e?.id;
export function assemble(file){
  if(file?.format!=="piano-history-26")return file;
  const {counts,parts}=file;
  if(!Array.isArray(parts)||!Array.isArray(counts)||counts.length!==groups.length||
    !counts.every(n=>Number.isInteger(n)&&n>=0&&n<=1000000))invalid();
  const data={format:"piano-history-25",history:[],steps:[],fragments:[]};
  let index=0;
  for(const [g,key] of groups.entries()){
    for(let i=0;i<counts[g];i+=size){
      const p=parts[index];
      if(!p||p.index!==index||p.key!==key||p.offset!==i||!Array.isArray(p.rows)||
        p.rows.length!==Math.min(size,counts[g]-i)||id(p.rows[0])!==p.first||id(p.rows.at(-1))!==p.last)invalid();
      data[key].push(...p.rows);
      index++;
    }
  }
  if(index!==parts.length)invalid();
  return data;
}
