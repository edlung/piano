import {node,action,rangeName} from "./elements.js";

// Compare the same four bars. A temporary dynamic accent indicates the start
// of the second phrase only in the audition. No notes or velocities are saved.
export function alternativeLengths(first,cut,last){
  return last-first===6&&[3,4].includes(cut-first+1)?[3,4]:[];
}
export function phrasingOptions(panel,first,cut,last,copies,listen,apply){
  const lengths=alternativeLengths(first,cut,last);
  if(!lengths.length)return;
  const area=node("div",panel,"","phraseAlternatives");
  node("strong",area,"Где начинается вторая фраза?");
  node("small",area,"Одинаковые четыре такта. Начало второй фразы выделено громкостью только при прослушивании.");
  const status=node("small",area);
  status.setAttribute("role","status");
  let selected=cut-first+1;
  const label=n=>n+" + "+(7-n);
  const choices=node("div",area,"","pianoButtons");
  const original=action(choices,"Послушать без акцента",()=>listen(original,first+1,first+4));
  original.title="Те же четыре такта с исходной динамикой";
  for(const n of lengths){
    const b=action(choices,"Послушать "+label(n),()=>{
      selected=n;
      listen(b,first+1,first+4,first+n);explain();
    });
  }
  const repeat=node("div",area,"","pianoButtons");
  const confirm=action(area,"",()=>apply(first+selected-1));
  const explain=()=>{
    const copy=copies();
    const start=first+selected;
    status.textContent="Переход "+start+" → "+(start+1)+". Упражнения · "+rangeName(first,start-1)+" и "+rangeName(start,last).toLowerCase()+
      (copy?". Повтор · "+rangeName(copy.first,copy.first+selected-1)+" и "+
        rangeName(copy.first+selected,copy.last).toLowerCase():"")+". Правки нот сохранятся.";
    confirm.textContent=(selected===cut-first+1?"Оставить ":"Выбрать ")+label(selected);
    repeat.replaceChildren();
    if(copy){
      const raw=action(repeat,"Повтор без акцента",()=>listen(raw,copy.first+1,copy.first+4));
      const b=action(repeat,"Послушать повтор "+label(selected),()=>listen(b,copy.first+1,copy.first+4,copy.first+selected));
    }
  };
  explain();
  return explain;
}
