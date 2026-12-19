import {node,action} from "./elements.js";
import {sourceFile} from "./source.js";

export function fragmentRange(start,end,position,span=12) {
  if(![start,end,position,span].every(Number.isFinite) || start<0 || end-start<3 || span<3) return null;
  const lo=Math.ceil(start),hi=Math.floor(end);
  if(hi-lo<3) return null;
  const from=Math.max(lo,Math.min(hi-span,Math.floor(start+position-2)));
  return {from,to:Math.min(hi,from+span)};
}

const time=t=>Math.floor(t/60)+":"+String(t%60).padStart(2,"0");
export function repeatFragment(panel,app,slider) {
  const {doc,audioImport,elements}=app;
  const song=doc.song;
  const file=sourceFile(song);
  if(!file || !audioImport) return;
  const {start=0,end}=file;
  const length=Number(song.analysis?.duration)||doc.timeMap.beatToSeconds(Number(slider.max));
  const limit=Math.min(end??Infinity,(start??0)+length);
  const find=()=>fragmentRange(start??0,limit,doc.timeMap.beatToSeconds(Number(slider.value)));
  if(!find()) return;
  const wrap=node("section",panel,"","fragmentAgain");
  node("strong",wrap,"Распознать отрывок заново");
  const caption=node("p",wrap);
  function update() {
    const {from,to}=find();
    caption.textContent="В исходном файле "+time(from)+" – "+time(to)+". Изменить границы и модель можно до запуска. После подтверждения на Mac mini отправится исходный файл. Результат откроется отдельной пьесой.";
  }
  slider.addEventListener("input",update);
  panel.querySelector("audio")?.addEventListener("timeupdate",update);update();
  slider.addEventListener("fragmentposition",update);
  const button=action(wrap,"Подготовить отрывок",()=>{
    if(audioImport.isRunning()) return app.notify("Дождитесь завершения текущей обработки.");
    const {from,to}=find();
    if(!wrap.isConnected || doc.song!==song) return;
    app.close();
    audioImport.openAudioImportDialog();
    const purpose=elements.audioImportDialog.querySelector("#importGoal");
    if(purpose?.value==="piano"){
      purpose.value="score";purpose.dispatchEvent(new Event("change"));
    }
    audioImport.setAudioImportSource("file");
    audioImport.setAudioImportFile(file.file);
    elements.audioClipStart.value=time(from);
    elements.audioClipEnd.value=time(to);
    elements.audioClipStart.closest("details").open=true;
    app.state.previousAudioModel=elements.audioImportDialog.querySelector('input[name="audioModel"]:checked')?.id;
    elements.audioModelMerge.checked=true;
    app.state.repeatFragment=true;
    elements.audioClipStart.focus();
  });
  button.disabled=audioImport.isRunning();
}
