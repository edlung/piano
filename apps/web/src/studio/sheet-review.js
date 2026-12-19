import {readStaff} from "./staff.js";
import {node,action} from "./elements.js";

export function photoCheck(panel,app,score,selection) {
  const box=node("details",panel,"","studioBlock pianoBox");
  node("summary",box,"Сверить снимок · 2–4 такта");
  node("p",box,"Укажите руку и такты выше. Снимите одну ровную строку с тактовыми чертами и закрашенными нотами. Для правой руки используйте скрипичный ключ, для левой — басовый. Фото остаётся на устройстве.");
  const source=/** @type {HTMLInputElement} */(node("input",box));
  source.type="file";source.accept="image/jpeg,image/png,image/webp";source.setAttribute("aria-label","Снимок нот");
  const preview=/** @type {HTMLCanvasElement} */(node("canvas",box));
  preview.hidden=true;
  const status=node("p",box);
  status.setAttribute("role","status");
  const detail=node("div",box,"","sheetResults");
  let request=0;
  function read(){
    const {first,last}=selection();
    if(last-first<1||last-first>3)throw Error("Укажите от двух до четырёх тактов.");
    return score.bars.slice(first,last+1);
  }
  source.onchange=async()=>{
    const file=source.files?.[0],id=++request;
    detail.replaceChildren();preview.hidden=true;status.textContent="";
    if(!file)return;
    try{
      const bars=read();
      if(file.size>8*1024*1024||!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error("Выберите фото JPEG, PNG или WebP до 8 МБ.");
      const img=await createImageBitmap(file);
      if(id!==request){img.close();return;}
      preview.width=Math.min(1400,img.width);preview.height=Math.round(img.height*preview.width/img.width);
      if(preview.width<300||preview.height<70||preview.height>2400){
        img.close();throw Error("Снимите такты крупнее, в один ряд.");
      }
      const ctx=preview.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(img,0,0,preview.width,preview.height);img.close();
      const pixels=ctx.getImageData(0,0,preview.width,preview.height).data;
      let sharp=0;
      for(let i=8;i<pixels.length;i+=8)if(Math.abs(pixels[i]-pixels[i-4])>65)sharp++;
      if(sharp<pixels.length/5000)throw Error("Снимок нечёткий. Повторите при хорошем освещении.");
      const hand=selection().hand;
      const seen=readStaff(pixels,preview.width,preview.height,bars.length,hand==="left");
      preview.hidden=false;
      status.textContent=seen?
        "Проверьте оценку высот. Знаки и длительности уточните вручную в полях. Круги отмечают возможные расхождения с исходным MIDI.":
        "Ручная сверка. Введите высоты MIDI через пробел, длительность в долях можно указать через /. Например 60/1 64/0.5.";
      for(const bar of bars){
        const row=node("section",detail);
        node("strong",row,"Такт "+(bar.i+1));
        const notes=bar.notes.filter(n=>n.hand===hand);
        const captured=seen?.[bar.i-bars[0].i];
        if(captured)for(const [j,n] of captured.entries()){
          if(n.pitch===notes[j]?.pitch)continue;
          ctx.strokeStyle="#c92d00";ctx.lineWidth=Math.max(2,n.r*.16);
          ctx.beginPath();ctx.arc(n.x,n.y,n.r,0,Math.PI*2);ctx.stroke();
        }
        node("p",row,notes.map(n=>app.pitchName(n.pitch)+" ("+n.pitch+") · "+Number(n.durationBeats.toFixed(2))).join("  "));
        const entry=/** @type {HTMLInputElement} */(node("input",row));
        entry.setAttribute("aria-label","Ноты на снимке, такт "+(bar.i+1));
        const result=node("p",row);
        function verify(){
          try{
            const mismatch=compareSheet(notes,entry.value);
            result.textContent=mismatch.length?mismatch.join(" · "):"Высоты и указанные длительности совпали.";
            result.classList.toggle("reviewBar",!!mismatch.length);
          }catch(e){result.textContent=e.message;}
        }
        action(row,"Сверить такт",verify);
        if(captured){entry.value=captured.map(n=>n.pitch).join(" ");verify();}
      }
    } catch(e){status.textContent=e.message;}
  };
  app.disposeWithPanel(()=>{request++;preview.width=0;source.value="";});
}
export function compareSheet(notes,text) {
  const given=text.trim().split(/\s+/);
  const errors=[];
  for(const [index,value] of given.entries()){
    if(!/^\d{2,3}(\/\d+(\.\d+)?)?$/.test(value))throw Error("Проверьте формат нот.");
    const [p,len]=value.split("/").map(Number);
    if(p<21||p>108||len<=0)throw Error("Проверьте высоту и длительность.");
    const note=notes[index];
    if(!note)continue;
    const d=Math.abs(note.pitch-p);
    const prefix="Нота "+(index+1)+" · ";
    if(d)errors.push(prefix+(d%12===0?"октава":d===1?"знак альтерации":"другая высота"));
    if(len&&Math.abs(note.durationBeats-len)>.07)errors.push(prefix+"ритм");
  }
  if(notes.length!==given.length)errors.push("Количество нот расходится");
  return errors;
}
