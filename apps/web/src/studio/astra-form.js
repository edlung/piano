import {getToken} from "../auth-client.js";
import {withSource} from "./import-cache.js";
import {rememberPurpose} from "./import-goal.js";

export function bindAstra(elements, refresh, load, running=()=>false) {
  const dialog=elements.audioImportDialog;
  const get=id=>dialog?.querySelector?.("#"+id);
  const box=get("astraIntake");
  if(!box) return null;
  const goal=get("importGoal"), consent=get("astraConsent"), mode=get("astraMode");
  let demo=true,available=false,request=0,abort,loading=false;
  const localText=get("audioImportDialogDesc").textContent;
  const enabled=()=>goal.value==="astra";
  const offline=()=>enabled()&&demo;
  const clear=()=>{consent.checked=false;};
  const choose=value=>{goal.value=value;goal.dispatchEvent(new Event("change"));};
  const generator=elements.audioImportGenerate;
  function sync(){
    const active=enabled();
    box.hidden=!active;
    dialog.classList.toggle("astraDemo",offline());
    dialog.classList.toggle("astraActive",active);
    get("openAstra").hidden=goal.value!=="score";
    get("astraSettings").hidden=demo;
    get("astraCollection").hidden=!demo;
    get("astraOwn").setAttribute("aria-pressed",String(!demo));
    get("astraExamples").setAttribute("aria-pressed",String(demo));
    get("audioImportDialogDesc").textContent=!active?localText:demo?
      "Готовые примеры с результатами Astra. Прослушивание бесплатно.":
      "Аудио остаётся на Mac mini. Для Astra требуется разрешение на передачу музыкальных данных.";
    if(!running())generator.textContent=active?"Обработать в Astra":"Сделать ноты";
    if(!active)return;
    const studio=mode.value==="studio";
    get("astraStyleField").hidden=!studio;
    get("astraNotice").textContent=studio?
      "Astra читает ноты по графикам и пишет левую руку. Mac mini сохраняет мелодию и проверяет партии.":
      "Astra читает ноты по графикам. Сопровождение создаёт Piano Trainer на Mac mini.";
    get("astraConsentText").textContent="Разрешаю передать в OpenAI "+(studio?"графики звучания, ноты, ритм и гармонию":"графики звучания")+" этой записи в пределах выбранного лимита.";
    consent.disabled=!available||running();
  }
  async function availability(){
    const id=++request;
    available=false;
    sync();
    get("astraAccess").textContent="Проверяем доступ…";
    const token=getToken();
    try {
      const res=await fetch("/api/astra-studio/availability",{cache:"no-store",headers:token?{Authorization:"Bearer "+token}:{}});
      const result=res.ok?await res.json():{};
      if(id!==request)return;
      available=result.available===true;
    } catch {if(id!==request)return;}
    get("astraAccess").textContent=available?"Доступ разрешён для вашей учётной записи.":
      "Облачный импорт для этой учётной записи не подключён. Доступны готовые примеры и локальная обработка.";
    sync();refresh();
  }
  function reset(){
    clear();available=false;request++;abort?.abort();loading=false;
    demo=true;
    get("exampleStatus").textContent="Три оригинальные синтезированные пьесы";
    sync();
  }
  const select=d=>{
    demo=d;clear();abort?.abort();loading=false;request++;
    sync();refresh();
    if(!demo)availability();
  };
  get("openAstra").onclick=()=>{choose("astra");get("astraExamples").focus();};
  get("astraLocal").onclick=()=>{
    const parts=get("astraParts").checked;
    const full=get("importAll").getAttribute("aria-pressed")==="true";
    choose("piano");
    if(full)get("importAll").click();
    if(parts)get("audioKindBand").checked=true;
    refresh();
  };
  get("astraExamples").onclick=()=>select(true);
  get("astraOwn").onclick=()=>select(false);
  goal.addEventListener("change",()=>{reset();refresh();});
  for(const id of ["importTry","importAll"])get(id).addEventListener("click",()=>{
    if(enabled()){clear();refresh();}
  });
  dialog.addEventListener("close",()=>{abort?.abort();clear();request++;});
  dialog.addEventListener("input",event=>{
    if(!enabled()||event.target===goal||running())return;
    if(event.target!==consent && event.target.id!=="linkConsent")clear();
    sync();refresh();
  });
  for(const button of box.querySelectorAll("[data-song]"))button.onclick=async()=>{
    if(running()||loading||!offline())return;
    const id=++request;
    loading=true;
    abort=new AbortController();
    const path="/api/astra-studio/examples/"+button.dataset.song+"/";
    get("exampleStatus").textContent="Открываем пьесу…";
    try{
      const [score,sound]=await Promise.all(["score.json","mix.mp3"].map(file=>fetch(path+file,{signal:abort.signal})));
      if(!score.ok||!sound.ok)throw Error();
      const result=await score.json();
      const file=new File([await sound.blob()],result.timelineTrack.name+".mp3",{type:"audio/mpeg"});
      if(id!==request||!offline()||!dialog.open)return;
      rememberPurpose(result,{piano:{level:1,clip:{start:null,end:null},demo:true}});
      withSource(result,file);
      await load(result);
      dialog.close();
    }catch{
      if(id===request)get("exampleStatus").textContent="Пример недоступен. Проверьте соединение с Mac mini.";
    }finally{if(id===request)loading=false;}
  };
  function validate(clip){
    if(!enabled())return null;
    const duration=clip.end!=null?clip.end-(clip.start??0):600;
    const fragments=Math.ceil(Math.max(1,duration)/16);
    const max=Math.min(+get("astraLimit").value/100,fragments*(mode.value==="vision" ? .27 : .86));
    get("astraEstimate").textContent="Резерв до $"+max.toFixed(2).replace(".",",")+
      (clip.end==null?" при длине до 10 минут.":".")+" При исчерпании лимита оставим локальный вариант.";
    if(demo)return "Выберите один из примеров.";
    if(!available || !consent.checked)return "Проверьте доступ и подтвердите передачу данных.";
    return null;
  }
  function code(){
    if(!enabled()||demo)return null;
    return ["astra",mode.value,get("importLevel").value,get("astraStyle").value,get("astraSpan").value,get("astraLimit").value].join("-")+(get("astraParts").checked?"-parts":"");
  }
  function resume(code){
    if(!code?.startsWith("astra-"))return;
    const [,method,level,style,span,cap]=code.split("-");
    choose("astra");
    for(const [id,value] of Object.entries({astraMode:method,importLevel:level,astraStyle:style,astraSpan:span,astraLimit:cap}))get(id).value=value;
    get("astraParts").checked=code.endsWith("-parts");
    select(false);
  }
  return {clear,reset,sync,offline,validate,code,resume};
}
