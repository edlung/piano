import {node} from "../studio/elements.js";
import {coverFor} from "./covers.js";
import {icon} from "./icons.js";

/** The picture of a piece, for the styles: `background:var(--cover)`. */
export function dress(element,title) {
  element.style.setProperty("--cover",'url("'+coverFor(title)+'")');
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
      dress(/** @type {HTMLElement} */(button),piece.title);
      const visible=normalize(piece.title+" "+piece.author).includes(term);
      button.parentElement.hidden=!visible;
      if(visible)count++;
    }
    info.textContent=count+" из "+examples.length;
    empty.hidden=count>0;
    empty.textContent=count?"":"Примеры не найдены. Проверьте название или имя автора.";
  };
  input.oninput=update;
  const recent=document.getElementById("recentList");
  const continued=document.getElementById("continueCard");
  const pictures=()=>{
    for(const row of recent.querySelectorAll("[data-recent]"))
      dress(/** @type {HTMLElement} */(row),row.querySelector("strong").textContent);
    dress(continued,document.getElementById("continueTitle").textContent);
  };
  // The list of recent pieces arrives later; removing one rebuilds the examples too.
  const watch=new MutationObserver(()=>{update();pictures();});
  watch.observe(list,{childList:true});
  watch.observe(recent,{childList:true});
  update();pictures();
  return ()=>{
    watch.disconnect();
    search.remove();
    empty.remove();
    for(const item of list.children) {
      item.removeAttribute("hidden");
    }
  };
}
