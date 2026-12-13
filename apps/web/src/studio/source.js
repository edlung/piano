// Source files live only as long as the open result or song. JSON snapshots,
// local drafts and library uploads never receive the File or an object URL.
const sources = new WeakMap();

export function attachSource(result,file,start=0,end=null) {
  if (file) sources.set(result,{file,start,end});
}

export const sourceFile=song=>sources.get(song);
export const hasSource=song=>sources.has(song);

export function adoptSource(song,result) {
  const source=sources.get(result);
  if (source) sources.set(song,source);
}

export function listenToSource(song,container,bar,map,indicate) {
  const source=sources.get(song);
  if (!source) return null;
  const {start,file,end}=source;
  const url=URL.createObjectURL(file);
  const audio=document.createElement("audio");
  audio.controls=true;
  audio.preload="metadata";
  audio.setAttribute("aria-label","Исходная запись");
  const limit=end ?? start+map.beatToSeconds(Number(bar.max));
  let until=limit;
  const seek=()=>{
    until=limit;
    if (audio.readyState) audio.currentTime=Math.min(audio.duration,limit,start+map.beatToSeconds(Number(bar.value)));
  };
  audio.onloadedmetadata=seek;
  audio.onplay=()=>{ if (audio.currentTime<start || audio.currentTime>=limit) audio.currentTime=start; };
  audio.ontimeupdate=()=>{
    if (audio.currentTime>=until) {audio.pause();until=limit;}
    bar.value=String(map.secondsToBeat(Math.max(0,audio.currentTime-start)));
    indicate();
  };
  audio.src=url;
  container.append(audio);
  return {
    seek,
    pause:()=>audio.pause(),
    async clip(from,to) {
      const at=start+map.beatToSeconds(from);
      until=Math.min(limit,start+map.beatToSeconds(to));
      audio.currentTime=at;
      await audio.play();
    },
    dispose() {
      audio.onloadedmetadata=audio.onplay=audio.ontimeupdate=null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    },
  };
}
