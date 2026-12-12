// A single bar of grand staff follows the transport. Draw in logical units
// on a HiDPI canvas; the cursor and ink share one beat map with the roll.
const diatonic=[0,0,1,1,2,3,3,4,4,5,5,6];
const black=[1,3,6,8,10];
export function staffDisplay(app) {
  const {doc,elements}=app;
  const canvas=document.createElement("canvas");
  canvas.className="liveStaff";
  canvas.hidden=true;
  canvas.setAttribute("aria-label","Нотный стан текущего такта");
  canvas.width=1600;canvas.height=360;
  elements.rollArea.append(canvas);
  const c=canvas.getContext("2d");
  c.scale(2,2);
  function line(x,y,a,b,ink,width=1) {
    c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.strokeStyle=ink;c.lineWidth=width;c.stroke();
  }
  let prev="";
  function draw(beat) {
    if(canvas.hidden || !doc.song) return;
    const sig=[doc.version,Math.round(beat*28),elements.handModeSelect.value].join("/");
    if(sig===prev)return;
    prev=sig;
    const bar=Math.min(doc.barCount()-1,doc.barIndexAtBeat(beat));
    const start=doc.beatAtBarIndex(bar),end=doc.beatAtBarIndex(bar+1);
    if(end<=start)return;
    const x=b=>97+665*(b-start)/(end-start);
    c.clearRect(0,0,800,180);
    const meter=doc.timeMap.meterAtBeat(start);
    for(const [i,y] of [28,108].entries()){
      for(let s=0;s<5;s++)line(15,y+10*s,778,y+10*s,"#797c96",.9);
      c.fillStyle="#f5f0ff";
      c.font=i?"41px serif":"53px serif";
      c.fillText(i?"𝄢":"𝄞",22,y+(i?30:36));
      c.font="bold 19px Georgia";
      c.fillText(String(meter.numerator),64,y+18);
      c.fillText(String(meter.denominator),64,y+38);
    }
    line(15,28,15,148,"#aeacc8");line(778,28,778,148,"#aeacc8");
    c.font="12px system-ui";c.fillText("Такт "+(bar+1),16,15);
    line(x(beat),18,x(beat),164,"#ffca76",2);
    const notes=doc.notesIn(start,end,elements.handModeSelect.value);
    for(const note of notes.slice(0,180)){
      const left=note.hand==="left",p=note.pitch;
      const step=Math.floor(p/12)*7+diatonic[p%12];
      const bottom=left?148:68;
      const y=bottom-(step-(left?25:37))*5;
      const pos=x(Math.max(start,note.startBeat));
      const active=beat>=note.startBeat && beat<note.startBeat+note.durationBeats;
      const ink=active?"#ffcf78":left?"#6fe6d4":"#cfb4ff";
      if(y<6 || y>174) continue;
      for(let k=bottom+10;k<=y;k+=10)line(pos-10,k,pos+10,k,ink);
      for(let k=bottom-50;k>=y;k-=10)line(pos-10,k,pos+10,k,ink);
      c.fillStyle=ink;c.strokeStyle=ink;c.lineWidth=2;
      if(black.includes(p%12)) {c.font="19px serif";c.fillText("♯",pos-18,y+6);}
      c.beginPath();c.ellipse(pos,y,6.4,4.4,-.29,0,Math.PI*2);
      if(note.durationBeats>=2)c.stroke();else c.fill();
      const direction=y>bottom-20?-1:1;
      const stem=pos-direction*5.4;
      if(note.durationBeats<4) line(stem,y,stem,y+direction*27,ink,1.6);
      for(let j=0;j<(note.durationBeats<.4?2:note.durationBeats<.82?1:0);j++){
        const yy=y+direction*(27-j*6);
        line(stem,yy,stem+7,yy-direction*7,ink,2);
      }
      if(active) line(pos,169,Math.min(777,x(note.startBeat+note.durationBeats)),169,ink,3);
    }
  }
  return {draw,visible:()=>!canvas.hidden,toggle(){
    canvas.hidden=!canvas.hidden;
    document.body.classList.toggle("hasStaff",!canvas.hidden);
    prev="";draw(app.currentBeat());
  }};
}
