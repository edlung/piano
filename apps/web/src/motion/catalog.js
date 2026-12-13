import {parseMidi} from "../midi.js";
import {node} from "../studio/elements.js";
import {icon} from "./icons.js";

// The miniatures are the first two measures of the bundled scores. Never
// read a user's files or request a score from the server to draw a cover.
const excerpts=new Map();
function excerpt(example) {
  if(excerpts.has(example.id)) return excerpts.get(example.id);
  const {notes,timeSignature:meter}=parseMidi(example.createMidi().buffer,example.title);
  const length=meter.numerator*8/meter.denominator;
  const opening=notes.filter(n=>n.startBeat<length);
  const bottom=Math.min(...opening.map(n=>n.pitch));
  const range=Math.max(8,Math.max(...opening.map(n=>n.pitch))-bottom);
  const marks=opening.map(n=>({
    x:n.startBeat*100/length,
    y:88-(n.pitch-bottom)*76/range,
    width:Math.max(3,Math.min(length-n.startBeat,n.durationBeats)*100/length-1.7),
  }));
  excerpts.set(example.id,marks);
  return marks;
}

function cover(button,example) {
  const roll=node("span",button,"","exampleRoll");
  roll.setAttribute("aria-hidden","true");
  for(const mark of excerpt(example)) {
    const bar=node("i",roll);
    bar.style.left=mark.x+"%";
    bar.style.top=mark.y+"%";
    bar.style.width=mark.width+"%";
  }
}

export function catalog(examples) {
  const list=document.getElementById("exampleList");
  const heading=list.previousElementSibling;
  const search=node("label",heading.parentElement,"","exampleSearch");
  heading.after(search);
  search.innerHTML=icon("search");
  const input=/** @type {HTMLInputElement} */(node("input",search));
  input.type="search";
  input.placeholder="Название или автор";
  input.setAttribute("aria-label","Поиск по примерам");
  const info=node("span",search);
  info.setAttribute("aria-hidden","true");
  const empty=node("p",list.parentElement,"","emptySearch");
  list.after(empty);
  empty.setAttribute("role","status");
  const normalize=text=>text.toLocaleLowerCase("ru").replaceAll("ё","е").trim();
  const update=()=>{
    const term=normalize(input.value);
    let count=0;
    for(const button of list.querySelectorAll("[data-example]")) {
      const piece=examples.find(e=>e.id===button.getAttribute("data-example"));
      if(!piece)continue;
      if(!button.querySelector(".exampleRoll"))cover(button,piece);
      const visible=normalize(piece.title+" "+piece.author).includes(term);
      button.parentElement.hidden=!visible;
      if(visible)count++;
    }
    info.textContent=count+" из "+examples.length;
    empty.hidden=count>0;
    empty.textContent=count?"":"Примеры не найдены. Проверьте название или имя автора.";
  };
  input.oninput=update;
  // Forgetting a recent project also rebuilds the example list.
  const watch=new MutationObserver(update);
  watch.observe(list,{childList:true});
  update();
  return ()=>{
    watch.disconnect();
    search.remove();
    empty.remove();
    for(const item of list.children) {
      item.removeAttribute("hidden");
      item.querySelector(".exampleRoll")?.remove();
    }
  };
}
