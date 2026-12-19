let blindOrder = null;
const names = {
  guide:"Только мелодия", sheet:"Piano Trainer", arrange:"Astra Arranger",
  engine:"Локально", local_arrange:"Локально → Astra",
  vision_engine:"Vision → Piano Trainer", chart_engine:"Графики → Piano Trainer", vision_arrange:"Vision → Astra", ear_arrange:"Multi-pass → Astra",
  audio:"Исходный звук", reference:"Эталон", local:"Piano Trainer 1.5", vision:"Astra Vision",
  chart:"Только графики", solo:"Astra Solo", plain:"Краткий запрос",
  multi:"Astra Multi-pass", stems:"Astra Stems", isolated:"Чистые партии", independent:"Stems по одной"
};
const detail = {
  guide:"Партия, которую нужно сохранить. Обратите внимание на паузы и повторения.",
  sheet:"Аранжировщик приложения получил точную мелодию, аккорды, темп и размер.",
  arrange:"Astra получила точную мелодию, аккорды, темп и размер. Она вернула обе партии и силу нажатия каждой клавиши.",
  engine:"Распознавание и аранжировка выполнены локально по исходной записи.",
  local_arrange:"Piano Trainer распознал ноты, темп и аккорды. Astra выбрала мелодию и сочинила сопровождение.",
  chart_engine:"Astra видела только графики. Piano Trainer на устройстве определил темп и аккорды по записи и аранжировал ноты.",
  vision_engine:"Astra прочитала ноты по звуку и графикам. Piano Trainer оценил темп, аккорды и создал аранжировку.",
  vision_arrange:"Astra получила звук и графики. Во втором запросе она получила свои ноты, локальную оценку темпа и аккордов и написала обе партии.",
  ear_arrange:"Astra оценила темп и тональность, аккорды, мелодию, бас и фон по звуку. Затем написала обе партии по своим оценкам.",
  audio:"Звучит именно тестовая запись. На экране показаны исходные ноты без ударных.",
  reference:"Все исходные ноты сыграны на виртуальном рояле. Ударные исключены из оценки.",
  local:"Оба локальных распознавателя Piano Trainer работали на исходной записи.",
  vision:"Один запрос с исходным звуком и двумя графиками, рассчитанными из того же звука.",
  chart:"Та же спектрограмма и хромаграмма. Звукового файла в запросе нет.",
  solo:"Только звук и подробные инструкции по высоте, ритму, паузам и партиям.",
  plain:"Только звук и короткая просьба снять ноты.",
  multi:"Четыре запроса со звуком. В каждом следующем шаге Astra видит собственные предыдущие оценки.",
  stems:"Три дорожки после HTDemucs идут подряд. Astra должна совместить их по времени.",
  isolated:"Идеально разделённые партии синтезатора идут подряд. Это контроль для сравнения со Stems.",
  independent:"После HTDemucs каждая из трёх дорожек отправлена отдельно. Программа объединила полученные ноты."
};
const percent = n => (n*100).toFixed(1).replace(".",",")+"%";
const pressed = (el,on) => el.setAttribute("aria-pressed",String(on));
function option(key) {
  const btn=document.createElement("button");
  btn.textContent=blindOrder?.includes(key) ? (blindOrder.indexOf(key)===0 ? "Вариант А" : "Вариант Б") : names[key];
  btn.dataset.key=key;
  btn.onclick=()=>selectEdition(key);
  return btn;
}
function rankings() {
  const rows = Object.keys(data.scores).sort((a,b)=>data.scores[b]["100"].f1-data.scores[a]["100"].f1);
  for(const key of rows) {
    const btn=option(key);
    const f1=data.scores[key]["100"].f1;
    const label=document.createElement("span"),track=document.createElement("div");
    label.textContent=btn.textContent;
    track.className="track";
    const fill=track.appendChild(document.createElement("span"));
    fill.style.width=percent(f1).replace(",",".");
    const value=document.createElement("b");
    value.textContent=percent(f1);
    btn.replaceChildren(label,track,value);
    $("bars").append(btn);
  }
}
function showChoices() {
  const list = listening ? ["audio","reference","vision","local","solo","multi","stems","independent","chart","isolated","plain"]
    : ["guide","sheet","arrange","audio","engine","local_arrange","vision_engine","vision_arrange","chart_engine","ear_arrange"]
      .filter(key=>key==="guide" || (key==="audio" && piece.reference) || piece.arrangements[key]);
  $("byAudio").hidden=listening || !piece.reference || !!blindOrder;
  $("choices").replaceChildren(...(listening?list:["guide",...(blindOrder || ["sheet","arrange"])]).map(option));
  if(!listening) {
    const blind=document.createElement("button");
    blind.id="blind";
    blind.textContent=blindOrder?"Показать имена":"Сравнить вслепую";
    pressed(blind,!!blindOrder);
    blind.onclick=()=>{
      blindOrder=blindOrder?null:(Math.random()<.5?["sheet","arrange"]:["arrange","sheet"]);
      showChoices();
      selectEdition(blindOrder?blindOrder[0]:edition);
      $("blind").focus({preventScroll:true});
    };
    $("choices").append(blind);
  }
  $("byAudio").replaceChildren(...(listening?[]:list.slice(3)).map(option));
  return list;
}
function selectEdition(key, omitOctaves=false) {
  const resume=active;
  pause();
  edition=key;
  original=key==="audio";
  const version=piece.arrangements[key];
  const review=piece.review?.[key];
  const score=omitOctaves?review.preview:piece.score[key]?.["100"];
  const count=review?.indices.length || 0;
  $("octaves").hidden=!count;
  if(count) {
    $("octaveHint").textContent="Спорных нот — "+count+". Они звучат на октаву выше баса. Это могут быть обертоны или отдельная партия.";
    $("muteOctaves").textContent=omitOctaves?"Вернуть все ноты":"Послушать без спорных нот";
    $("muteOctaves").onclick=()=>selectEdition(key,!omitOctaves);
    pressed($("muteOctaves"),omitOctaves);
  }
  $("mode").textContent=$("choices").querySelector('[data-key="'+key+'"]')?.textContent || names[key];
  $("explain").textContent=detail[key];
  document.querySelectorAll("[data-key]").forEach(el=>pressed(el,el.dataset.key===key));
  $("hands").hidden=!version;
  $("save").hidden=!version?.file;
  $("save").removeAttribute("href");
  $("warning").hidden=true;
  let warning="";
  if(version) {
    notes=version.notes;
    $("stats").textContent="Мелодия "+version.lead+" из "+version.expected+" · Слева "+version.lh+" · Справа "+version.rh;
    if(version.file) {
      $("save").href="data:audio/midi;base64,"+data.files[version.file];
      $("save").download=version.file;
    } else {
      warning="Этот вариант можно послушать. Экспорт отключён после проверки. "+version.errors.join(" · ");
    }
  } else if(listening || original) {
    const raw=piece.sources[key] || piece.reference;
    const source=omitOctaves ? raw.filter((_,i)=>!review.indices.includes(i)) : raw;
    if(omitOctaves) $("mode").textContent+=" · без спорных нот";
    notes=source.map(([p,t,d,r])=>[p,t,d,r==="bass"?0:1,r==="lead"?78:55]);
    $("stats").textContent=score?"F1 "+percent(score.f1)+" · Совпало "+score.hits+" из "+score.reference+" · Лишних "+(score.output-score.hits)
      :"Нот в эталоне · "+notes.length;
    if(!notes.length) warning="Нет пригодных нот для этого отрывка. В оценку он входит с нулём совпадений.";
  } else {
    const step=15000/piece.bpm;
    notes=piece.lead.map(([p,t,d])=>[p,200+t*step,d*step,1,78]);
    $("stats").textContent="Нот в мелодии · "+notes.length;
  }
  if(warning) { $("warning").hidden=false; $("warning").textContent=warning; }
  $("play").disabled=!notes.length;
  $("input").textContent=detail[key];
  if(!listening && !original) {
    $("explain").textContent=key==="guide"?"Сравните мелодию с версиями для двух рук. При переключении сохраняется позиция.":
      "Мятные ноты играет левая рука, сиреневые — правая. Отключите партию, чтобы послушать вторую отдельно. MIDI содержит обе руки.";
  }
  if(version && version.file && !["sheet","arrange"].includes(key)) {
    $("input").textContent+=" В MIDI использованы "+Number(version.bpm.toFixed(1))+" уд/мин и размер "+version.meter+"/4.";
  }
  if(blindOrder) {
    $("save").hidden=true;
    $("save").removeAttribute("href");
    $("stats").textContent="Сравнение вслепую";
    $("input").textContent="Обе версии сделаны по одной мелодии с аккордами и звучат на одном рояле. Порядок случайный. Переключайте А и Б на одном месте, затем откройте имена.";
    $("explain").textContent="Отключите правую руку, чтобы сравнить только сопровождение.";
  }
  refreshHands();
  paint();
  progress();
  if(resume && notes.length) play();
}
function showPiece(index, preferred) {
  pause();
  blindOrder=null;
  piece=data.cases[index];
  $("piece").value=String(index);
  parts[0]=parts[1]=true;
  position=0;
  duration=piece.duration/1000;
  $("scrub").max=String(duration);
  $("end").textContent=stamp(duration);
  $("tag").textContent=piece.key+"  ·  "+piece.meter+"/4  ·  "+piece.bpm+" уд/мин  ·  "+piece.chords.length+" такт"+(piece.chords.length===4?"а":"ов");
  $("brief").textContent=listening?
    "Сравните исходную запись и ноты, которые удалось распознать. Для сравнения все расшифровки звучат на одном рояле.":
    piece.reference?"Первые три варианта используют точные ноты. Дальше можно послушать исходное аудио и аранжировки, полученные из него.":"Сравните, как Piano Trainer и Astra развивают одну мелодию. Начните с левой руки и послушайте, как меняется сопровождение при возвращении темы.";
  $("chords").replaceChildren(...piece.chords.map(label=>{
    const item=document.createElement("span"); item.textContent=label; return item;
  }));
  $("info").textContent="Показаны исходные аккорды по тактам. Для вариантов по звуку эталон использован только при проверке. Совпадение мелодии учитывает высоту и начало в пределах 100 мс. Проверка MIDI оценивает ограничения для рук, но не музыкальную выразительность.";
  if(listening) $("plot").src="data:image/png;base64,"+data.images[index];
  const list=showChoices();
  selectEdition(list.includes(preferred)?preferred:(listening?"audio":"arrange"));
}
function switchView(toListen) {
  if(listening===toListen) return;
  listening=toListen;
  pressed($("listen"),listening);
  pressed($("arrange"),!listening);
  $("sheetInfo").hidden=listening;
  $("measures").hidden=!listening;
  const pieces=data.cases.filter(c=>!listening||c.reference);
  $("piece").replaceChildren(...pieces.map(c=>new Option(c.name,c.i)));
  const id = piece ? (listening&&!piece.reference?0:piece.i) : pieces.at(-1).i;
  showPiece(id,listening?"audio":"arrange");
}
$("piece").onchange=e=>showPiece(+e.target.value,edition);
$("listen").onclick=()=>switchView(true);
$("arrange").onclick=()=>switchView(false);
function showLonger() {
  if(!data.transfer) return;
  const {cases,aggregate,pairs}=data.transfer;
  const f1=method=>percent(aggregate[method]["100"].f1);
  $("longer").hidden=false;
  $("transfer").textContent="Другие 24 синтетические записи, по 10 тактов каждая. Темп меняется. F1 у Astra Vision — "+f1("vision")+", по одним графикам — "+f1("chart")+", у Piano Trainer — "+f1("local")+". Vision опередила локальную версию на "+pairs["100"].vision+" из 24 записей. Эти значения не входят в график выше.";
  const titles={solo:"Соло",voice:"Голос",band:"Группа",dense:"Микс"};
  for(const c of cases) {
    const row=document.createElement("tr");
    const group=c.name.split("-")[0];
    for(const value of [titles[group]+" "+(1+Math.floor((c.i-12)/4)),...["local","vision","chart"].map(k=>percent(c.score[k]["100"].f1))]) {
      const cell=document.createElement("td");
      cell.textContent=value;
      row.append(cell);
    }
    $("holdout").append(row);
  }
}
rankings();
showLonger();
switchView(false);
