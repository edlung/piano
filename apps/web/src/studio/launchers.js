import {node,action} from "./elements.js";
import {icon} from "../motion/icons.js";

export function launchers(panel,app,home=false) {
  const strip=node("nav",panel,"","academyLinks");
  strip.setAttribute("aria-label","Разделы практики");
  for(const [page,label,symbol] of [
    home?["plan","План","chart"]:["home","Мой день","chart"],
    ["teacher","Преподаватель","learn"],["technique","Техника","piano"],
    ["ear","Слух","music"],["focus","Фокус","expand"],
  ]) {
    if(!app.doc.song && !["technique","ear"].includes(page)) continue;
    const b=action(strip,"",()=>{
      if(page!=="focus") return app.open(page);
      app.close();
      app.tools.display.focus();
    });
    b.dataset.academy=page;
    // Only locally defined vector paths, never song or profile data.
    node("i",b).innerHTML=icon(symbol);
    node("span",b,label);
  }
}
