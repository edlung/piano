// Keep the access object alive and refresh bindings when a USB port returns.
export function createMidiInput({elements,state,refresh,play,pitchName,notify,view,onRelease,onPedal,onLost=()=>{},onCommand=(_n)=>{},onListen=()=>{},onPorts=(_ports)=>{}}) {
  const switches=new WeakMap();
  const held=new Map();
  const pedals=new Set();
  let access;
  function status(label,connected,title) {
    const button=elements.midiStatusButton;
    if(!button) return;
    view()?.midi(connected,label);
    elements.midiStatusText.textContent=label;
    button.classList.toggle("connected",connected);
    button.title=title;
    button.setAttribute("aria-label",label+". "+title);
  }
  function release(pitch) {
    for(const pitches of held.values()) if(pitches.has(pitch)) return;
    state.activePitches.delete(pitch);
    onRelease(pitch);
  }
  function pedal() {
    const down=!!pedals.size;
    document.body.classList.toggle("midiPedal",down);
    elements.inputStatus.textContent=down?"MIDI · педаль нажата":"MIDI · педаль отпущена";
    onPedal(down);
    window.dispatchEvent(new CustomEvent("piano:cc64",{detail:down}));
  }
  function message(input,{data}) {
    const [status,pitch,velocity]=data;
    const command=status&0xf0;
    const notes=held.get(input);
    if(!notes || data.length<3) return;
    if(command===0xb0 && pitch>=80 && pitch<=83){
      const down=switches.get(input);
      if(velocity>=64){if(!down.has(pitch))onCommand(pitch);down.add(pitch);}
      else down.delete(pitch);
    } else if(command===0xb0 && pitch===64) {
      if(velocity>=64) pedals.add(input); else pedals.delete(input);
      pedal();
    } else if(command===0x90 && velocity>0) {
      if(notes.has(pitch) && elements.modeSelect?.value==="wait")return;
      notes.add(pitch);
      elements.inputStatus.textContent="MIDI: "+pitchName(pitch);
      play(pitch,velocity);
    } else if(command===0x80 || (command===0x90 && velocity===0)) {
      notes.delete(pitch);
      release(pitch);
    } else if(command===0xb0 && [120,123].includes(pitch)) {
      const down=[...notes]; notes.clear(); down.forEach(release);
    }
    refresh();
  }
  function update() {
    const live=[...access.inputs.values()].filter(i=>i.state!=="disconnected");
    for(const [port,notes] of held) if(!live.includes(port)) {
      port.onmidimessage=null;
      held.delete(port);
      onLost();
      notes.forEach(release);
      if(pedals.delete(port)) pedal();
      refresh();
    }
    for(const port of live) if(!held.has(port)) {
      held.set(port,new Set());switches.set(port,new Set());
      port.onmidimessage=e=>message(port,e);
    }
    onPorts(live);
    const ok=!!live.length;
    elements.midiButton.textContent=ok?"Клавиатура подключена":"Искать клавиатуру снова";
    status(ok?"Клавиатура подключена":"Клавиатура не найдена",ok,ok?
      "Подключено: "+(live.map(i=>i.name).filter(Boolean).join(", ")||live.length):"Ждём подключения USB или Bluetooth");
  }
  async function connect() {
    if(!navigator.requestMIDIAccess) {
      elements.midiButton.textContent="MIDI не поддерживается";
      status("MIDI не поддерживается",false,"Подойдут Chrome или Edge.");
      notify("Этот браузер не умеет работать с MIDI-клавиатурами. Откройте приложение в Chrome или Edge. Обычное пианино можно слушать через микрофон.",
        {type:"error",timeout:9000,action:{label:"Слушать пианино",run:onListen}});
      return;
    }
    try {
      access??=await navigator.requestMIDIAccess();
      access.onstatechange=update;
      update();
      if(!held.size) notify("MIDI-клавиатура не найдена. Подключите её по USB или Bluetooth.");
    } catch(error) {
      status("Нет доступа к MIDI",false,"Доступ к MIDI не получен: "+error.message);
      notify("Браузер не дал доступ к MIDI. Разрешите его в настройках сайта и попробуйте снова.",{type:"error"});
    }
  }
  return {status,connect};
}
