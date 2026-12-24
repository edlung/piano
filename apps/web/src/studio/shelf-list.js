import { writeArrangementMidi } from "../midi-writer.js";
import { restoreProjectState } from "../project-store.js";
import { action,node } from "./elements.js";
import { dress } from "../motion/catalog.js";
import { readableTitle } from "../ux-format.js";

/** With more pieces than this a search field saves the scrolling. */
const SEARCH_FROM=6;

const plain=text=>String(text).toLocaleLowerCase("ru").replaceAll("ё","е");
/** Every word of the query, in any order, regardless of case and of ё. */
export function matches(title,query) {
  const name=plain(title);
  return plain(query).split(/\s+/).every(word=>name.includes(word));
}

/** The notes as they are played now: the player's edits, key and hands. */
export function pieceMidi(project) {
  const {song,arrangement}=restoreProjectState(project);
  if(!song || !arrangement) throw Error("В этой записи нет нот.");
  return writeArrangementMidi(song,arrangement);
}

const day=date=>date.toDateString();
/** "сегодня, 12:05" is easier to find than a full date with seconds. */
export function savedWhen(text,now=new Date()) {
  const date=new Date(text);
  if(Number.isNaN(date.getTime())) return "";
  const time=date.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});
  const yesterday=new Date(now);
  yesterday.setDate(now.getDate()-1);
  if(day(date)===day(now)) return "сегодня, "+time;
  if(day(date)===day(yesterday)) return "вчера, "+time;
  const year=date.getFullYear()===now.getFullYear()?undefined:"numeric";
  return date.toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:/** @type {any} */(year)});
}

/** The pieces on Mac mini: open, download, delete, find by name. */
export function shelfList(parent,{midi,remove}) {
  const search=/** @type {HTMLInputElement} */(node("input",parent,"","shelfSearch"));
  search.type="search";
  search.placeholder="Найти пьесу";
  search.setAttribute("aria-label","Найти пьесу в библиотеке");
  search.hidden=true;
  const list=node("div",parent,"","scoreRows shelfList");
  const none=node("p",parent,"");
  none.setAttribute("role","status");
  const rows=[];
  search.oninput=()=>{
    let found=0;
    for(const {line,title} of rows) {
      line.hidden=!matches(title,search.value);
      if(!line.hidden) found++;
    }
    none.textContent=found?"":"Такой пьесы в библиотеке нет.";
  };
  return {
    add(item,open) {
      const line=node("div",list,"","studioLine");
      const entry=action(line,readableTitle(item.title)+" ",open);
      node("small",entry,savedWhen(item.savedAt));
      entry.classList.add("withCover");
      dress(entry,item.title);
      const file=action(line,"MIDI",()=>midi(item),"quiet");
      file.title="Скачать MIDI";
      file.setAttribute("aria-label","Скачать MIDI: "+readableTitle(item.title));
      const gone=action(line,"×",()=>remove(item),"quiet");
      gone.title="Удалить из библиотеки";
      gone.setAttribute("aria-label","Удалить из библиотеки: "+readableTitle(item.title));
      rows.push({line,title:item.title});
      return entry;
    },
    done(empty) {
      search.hidden=rows.length<SEARCH_FROM;
      none.textContent=rows.length?"":empty;
    },
  };
}
