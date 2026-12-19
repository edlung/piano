import {isValidYouTubeUrl} from "../audio-import.js";

const clock=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
const price=c=>"$"+(c/100).toFixed(2).replace(".",",");
export function videoQuote(seconds,backend) {
  if(!backend?.startsWith("astra-"))return "Локально на Mac mini · $0";
  const [,mode,,,,cents]=backend.split("-");
  const windows=Math.ceil(seconds/16);
  const cap=Number(cents);
  const estimate=windows*(mode==="vision"?11:15);
  const max=windows*(mode==="vision"?27:86);
  return "Ориентир по испытаниям "+price(estimate)+" · резерв до "+price(Math.min(cap,max))+
    (cap<max?". Лимит может остановить Astra раньше конца, остальное обработаем локально.":".");
}

export function bindVideo(elements,refresh,options,running){
  const dialog=elements.audioImportDialog;
  const get=id=>dialog?.querySelector?.("#"+id);
  const root=get("videoJourney");
  if(!root)return null;
  const goal=get("importGoal"),input=elements.youtubeUrlInput,rights=get("linkConsent");
  const start=get("videoToPiano"),inspect=get("videoInspect"),details=get("videoDetails");
  let meta=null,pending,issue="";
  const reset=()=>{
    pending?.abort();pending=null;meta=null;issue="";
  };
  const url=()=>input.value.trim();
  function sync(){
    const active=!elements.youtubeImportPanel.hidden&&!dialog.classList.contains("astraDemo");
    root.hidden=!active;
    start.hidden=goal.value!=="score";
    inspect.hidden=!start.hidden;
    inspect.disabled=!rights.checked||!isValidYouTubeUrl(url())||!!pending||running();
    if(!active||!start.hidden){
      details.textContent="Выберите уровень, проверьте стоимость и откройте партию для занятия.";
      return;
    }
    if(issue||pending){details.textContent=issue||"Получаем длительность и название…";return;}
    const {backend,clip}=options();
    if(!meta||meta.url!==url()){
      details.textContent=rights.checked?"Проверка запросит у YouTube только сведения о видео.":
        "Для проверки подтвердите право на запись. Оценка доступна до загрузки звука.";
      return;
    }
    const duration=Math.min(meta.duration,clip.end??Infinity)-(clip.start??0);
    details.textContent=meta.title+" · "+clock(meta.duration)+" · "+
      (clip.error||duration<=0?"Проверьте границы отрывка.":duration>600?"Выберите отрывок до 10 минут.":
        "Выбрано "+clock(duration)+" · "+videoQuote(duration,backend));
  }
  start.onclick=()=>{
    goal.value="piano";goal.dispatchEvent(new Event("change"));
    get("importAll").click();
    get("clipDetails").open=false;
    get("importLevel").focus();
  };
  inspect.onclick=async()=>{
    if(inspect.disabled||!rights.checked||!isValidYouTubeUrl(url())||running())return;
    const source=url();
    const controller=new AbortController();
    pending=controller;issue="";sync();
    try{
      const res=await fetch("/api/astra-studio/video",{method:"POST",signal:controller.signal,
        headers:{"Content-Type":"application/json","X-Piano-Link-Rights":"confirmed"},body:JSON.stringify({url:source})});
      if(!res.ok)throw Error();
      const data=await res.json();
      if(source===url()&&controller===pending&&data.duration>0)meta={...data,url:source};
    }catch{
      if(controller===pending)issue="Не удалось проверить видео. Попробуйте ещё раз или выберите аудиофайл.";
    }finally{
      if(controller===pending){pending=null;sync();refresh();}
    }
  };
  for(const el of [input,rights])el.addEventListener("input",()=>{reset();sync();});
  dialog.addEventListener("input",()=>{if(!running())sync();});
  dialog.addEventListener("close",reset);
  return {sync,reset,title:()=>meta?.url===url()&&!elements.youtubeImportPanel.hidden?meta.title:null};
}
