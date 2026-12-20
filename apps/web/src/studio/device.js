import {clientVersion} from "./version.js";
import {action,node} from "./elements.js";
import {preview} from "./listen.js";
import {createTimeMap} from "../musical-time.js";
import {pulseSettings,setPulse} from "./pulse.js";

export function diskText(disk) {
  if(!Number.isFinite(disk?.freeMiB)) return "Нет данных";
  const low=!disk.available || disk.snapshotUnknown || disk.fullImportReady===false ||
    disk.freeMiB<Math.max(6144,disk.reserveMiB+1024,(disk.snapshotMiB||0)+1024);
  return (low?"Мало места · ":"")+(disk.freeMiB/1024).toFixed(1)+" ГиБ свободно · резерв "+
    (disk.reserveMiB/1024).toFixed(1)+" ГиБ"+(disk.snapshotUnknown?" · объём копии неизвестен":Number.isFinite(disk.snapshotMiB)?
      " · минимум для следующей копии "+disk.snapshotMiB+" МиБ · "+(disk.snapshotReady?"запас "+(disk.freeMiB-disk.snapshotMiB)+" МиБ":"места не хватает"):"")+
    (Number.isFinite(disk.afterFullImportMiB)?" · после полного импорта и резерва копии "+(disk.afterFullImportMiB<0?"не хватает ":"останется ")+Math.abs(disk.afterFullImportMiB)+" МиБ":"");
}
export function backupText(backup) {
  if(!backup) return "Не настроены в этой среде";
  const last=backup.last?new Date(backup.last*1000).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"";
  const state={ok:"Проверено · "+backup.retained+" из 7",failed:"Ошибка проверки","low-space":"Нужно освободить место",
    stale:"Копия старше 36 ч","queue-active":"Ожидаем завершения импорта"}[backup.state]??"Нет данных о копии";
  return state+(last?" · "+last:"");
}

function metronome(panel,app) {
  const settings=pulseSettings();
  const card=node("section",panel,"","studioBlock pulseSettings");
  node("h3",card,"Умный метроном");
  node("p",card,"Два ровных прохода ускоряют следующий на 5 п. п. При сбоях темп снижается. Работает с включённым метрономом в свободной игре с оценкой.");
  const controls=node("div",card,"","labButtons");
  const tick=app.elements.metronomeToggle;
  const status=node("small",card);status.setAttribute("role","status");
  function refresh() {
    enable.setAttribute("aria-pressed",String(settings.enabled));
    enable.textContent=settings.enabled?"Автотемп включён":"Включить автотемп";
    click.textContent=tick.checked?"Выключить метроном":"Включить метроном";
    status.textContent=settings.enabled?(tick.checked?"После двух проходов с точностью от 90 %, ритмом и плавностью от 85 % без лишних нот.":"Автотемп на паузе. Включите метроном."):"Обычный режим. Задания с фиксированным темпом сохраняют свою скорость.";
    for(const b of limits.children) b.setAttribute("aria-pressed",String(Number(b.getAttribute("data-limit"))===settings.limit));
    app.updateUi();
  }
  const enable=action(controls,"",()=>{
    settings.enabled=!settings.enabled;
    if(settings.enabled && !tick.checked) tick.click();
    setPulse(settings);refresh();
  });
  const click=action(controls,"",()=>{tick.click();refresh();});
  node("strong",card,"Предел ускорения");
  const limits=node("div",card,"","pulseLimits");
  for(const limit of [80,90,100,110,120]) action(limits,limit+" %",()=>{
    settings.limit=limit;setPulse(settings);refresh();
  }).dataset.limit=String(limit);
  refresh();
}

export function renderDevice(panel,app) {
  app.desk.controls(panel);
  const head=node("section",panel,"","studioBlock academyLead");
  node("small",head,"Piano Trainer "+clientVersion,"academyKicker");
  node("h3",head,"Проверка перед игрой");
  const status=node("p",head,"Связь с Mac mini…","connectionStatus");
  const storage=node("small",head);
  const backup=node("small",head);
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),5000);
  app.disposeWithPanel(()=>{abort.abort();clearTimeout(timeout);});
  fetch("/api/ready",{cache:"no-store",signal:abort.signal}).then(r=>r.json()).then(data=>{
    status.textContent=data.status==="ok"?"Mac mini на связи":"Обработка временно недоступна";
    if(data.version&&data.version!==clientVersion)node("small",head,"Сервер · "+data.version+". Обновите приложение после занятия.");
    storage.textContent=diskText(data.storage);
    backup.textContent="Резервные копии · "+backupText(data.backup);
  }).catch(()=>{status.textContent="Нет связи с Mac mini. Проверьте Tailscale. Курс доступен без сети.";}).finally(()=>clearTimeout(timeout));
  const test=node("section",panel,"","studioBlock deviceTest");
  node("h3",test,"Звук и MIDI");
  const heard=node("p",test,"Послушайте три ноты. Если звука нет, проверьте громкость и выбранный аудиовыход.");
  const group=node("div",test,"","labButtons");
  const timeMap=createTimeMap({tempoEvents:[{beat:0,bpm:110}]});
  const notes=[60,64,67].map((pitch,startBeat)=>({pitch,startBeat,durationBeats:.85,velocity:78}));
  preview({...app,doc:{timeMap}},group,"Проверить звук",()=>({notes,first:0,last:3}));
  const ok=action(group,"Слышу три ноты",()=>{
    heard.textContent="Звук подтверждён вами. Если попадания смещены, откалибруйте задержку.";
    ok.setAttribute("aria-pressed","true");
  });
  const play=group.querySelector(".clipPreview");
  ok.disabled=true;
  const watch=new MutationObserver(()=>{
    if(play.getAttribute("aria-pressed")==="true") ok.disabled=false;
  });
  watch.observe(play,{attributes:true,attributeFilter:["aria-pressed"]});
  const output=node("p",test,"","deviceMidi");output.setAttribute("aria-live","polite");
  function display() {
    const {midiStatusButton:b,midiStatusText:t}=app.elements;
    output.textContent=b.classList.contains("connected")?"MIDI подключён. Нажмите клавишу для проверки.":
      (navigator.requestMIDIAccess?(t.textContent||"Подключите инструмент"):"В этом браузере нет Web MIDI. Доступны экранные клавиши.");
  }
  const observer=new MutationObserver(display);
  observer.observe(app.elements.midiStatusButton,{attributes:true,childList:true,subtree:true});
  display();
  app.midiProbe=(pitch,velocity)=>{
    output.textContent="MIDI · "+app.pitchName(pitch)+" · Сила нажатия "+velocity+" / 127";
  };
  app.disposeWithPanel(()=>{app.midiProbe=null;observer.disconnect();watch.disconnect();});
  const row=node("div",test,"","labButtons");
  const find=action(row,"Найти MIDI-вход",()=>app.elements.midiStatusButton.click());
  find.disabled=!navigator.requestMIDIAccess;
  action(row,"Калибровка задержки",()=>{app.close();app.elements.latencyButton.click();});
  app.desk.kit.controls(test);
  const latency=app.audio.context?.outputLatency;
  node("small",test,"Задержка вывода · "+(Number.isFinite(latency)?Math.round(latency*1000)+" мс":"нет оценки браузера")+
    "   ·   Поправка "+Math.round(app.state.latency.latencyMs)+" мс");
  metronome(panel,app);
  const bottom=node("div",panel,"","labButtons");
  action(bottom,"Мой день",()=>app.open("home"));
  action(bottom,"Подробнее о сервере",()=>app.open("host"));
}
