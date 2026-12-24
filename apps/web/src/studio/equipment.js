import {createLatencyProfile,loadLatencyMs,selectLatencyRoute} from "../latency-calibration.js";
import {node} from "./elements.js";

// Keyboard bindings stay on this computer. The chosen output is a local
// calibration label in browsers that don't expose the active sink.
export function equipment(app){
  const {state}=app;
  let mic=false,port="",route="",binding="",cc=0,shortcuts=true,output="auto";
  const get=key=>{try{return JSON.parse(localStorage.getItem(key)??"null");}catch{return null;}};
  function put(key,value){
    try{localStorage.setItem(key,JSON.stringify(value));}
    catch{app.notify("Настройка доступна до закрытия вкладки.");}
  }
  const outputKey="piano:output:21";
  const choices={auto:"Текущий выход",speaker:"Динамики",headphones:"Наушники",line:"Аудиоинтерфейс"};
  if(Object.hasOwn(choices,get(outputKey)))output=get(outputKey);
  function refresh(){
    const sink=app.audio?.context?.sinkId;
    const device=output==="auto"?(typeof sink==="string"&&sink!=="default"?sink:""):output;
    const input=mic?"microphone":port;
    const key=input||device?JSON.stringify([input,device]):"";
    if(binding&&route===key)return;
    route=key;
    binding="piano:stand:21:"+port;
    const data=get(binding);
    cc=[80,81,82,83].includes(data?.cc)?data.cc:0;
    shortcuts=data?.shortcuts!==false;
    selectLatencyRoute(route);
    state.latency=createLatencyProfile({latencyMs:loadLatencyMs(localStorage)});
    for(const form of document.querySelectorAll(".standConfig")){
      const control=form.querySelector("select"),box=form.querySelector("input");
      if(control)control.value=String(cc);
      if(box)box.checked=shortcuts;
    }
  }
  refresh();
  function ports(inputs){
    port=inputs.map(i=>i.id||i.name||"MIDI").sort().join("|");
    refresh();
    window.dispatchEvent(new Event("piano:ports"));
    if(port&&!get(binding))app.notify("Проверьте звук, педаль и задержку новой клавиатуры.");
  }
  /** The microphone is an input with a delay of its own. */
  function listen(on){mic=on;refresh();}
  function set(command,allowed){cc=command;shortcuts=allowed;put(binding,{cc,shortcuts});}
  function controls(parent){
    refresh();
    const label=node("label",parent,"Профиль задержки · "+(mic?"микрофон":port?"MIDI":"экранные клавиши"));
    const select=/** @type {HTMLSelectElement} */(node("select",label));
    for(const [key,text] of Object.entries(choices))select.add(new Option(text,key));
    select.value=output;
    select.onchange=()=>{
      output=select.value;put(outputKey,output);refresh();app.open("device");
    };
    node("small",parent,"Выберите профиль вручную, если браузер не различает выходы. Громкость и вывод звука задаются на устройстве.");
    const status=node("small",parent,"","pedalCheck");
    status.setAttribute("role","status");
    const show=()=>{status.textContent=document.body.classList.contains("midiPedal")?
      "CC 64 · педаль нажата":"CC 64 · педаль отпущена. Нажмите для проверки.";};
    show();
    const observer=new MutationObserver(show);observer.observe(document.body,{attributes:true,attributeFilter:["class"]});
    app.disposeWithPanel(()=>observer.disconnect());
  }
  return {get connected(){return !!port;},get cc(){return cc;},get shortcuts(){return shortcuts;},controls,listen,ports,refresh,set};
}
