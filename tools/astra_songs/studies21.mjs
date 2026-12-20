// Labels, scores and performed note times are independent of both algorithms.
/** @type {Array<[string,string,number,number]>} */
export const pieces21=[
  ["north","X1 A3 D4 A3 D4",101,4], ["tide","R4 S3 R4 S3*",75,3],
  ["arch","C3 D3 -1 C3 D3",97,4], ["opal","Q4 -2 T4 Q4*",118,4],
  ["echo","U6 V3 U6",124,3], ["hill","G4 C2 -1 G4 H2 G4",114,4],
  ["reed","X1 S5 P4 S5*",85,3], ["mist","M3 W2 J4 M3*",91,4],
  ["bird","A4 B4 -2 E4 F3",88,3], ["cloud","X1 J3 N2 V4 L2",126,4],
  ["willow","B6 C4 A5",128,3], ["dawn","R3 T4 -1 K4 O4",103,4],
];
export function takes21(){
  const rows=[];
  for(let k=0;k<6;k++)for(const kind of ["rolled","partial","fast","pickup","accelerate","slow","stop","ambiguous"]){
    const events=[],notes=[];
    const base=52+k,unit=[.36,.45,.52,.48,.62,.4][k];
    const length=12;
    let time=.08,at=0;
    for(let i=0;i<length;i++){
      const j=kind==="ambiguous"?i%6:i;
      const keys=[base+[0,4,7,2,6,8,5,9,10,1,11,3][j]];
      if(kind==="fast"&&i===4)keys[0]=base+2;
      if(["rolled","partial"].includes(kind)&&i===6)keys.push(base+4+5,base+12);
      notes.push({keys,at});
      if(i===6&&(kind==="ambiguous"||kind==="stop"))time+=3;
      events.push({time,pitch:keys[0],expected:i});
      if(i===6&&kind==="rolled"){
        events.push({time:time+[.06,.09,.12,.08,.11,.1][k],pitch:keys[1],expected:null});
        events.push({time:time+.14,pitch:keys[2],expected:null});
      }
      const beat=kind==="fast"&&i===3?.064+k*.004:kind==="pickup"&&!i?.14:unit;
      const speed=kind==="accelerate"?1+i*.018:kind==="slow"?1-i*.016:1;
      time+=beat/speed;at+=beat;
    }
    rows.push({name:kind+"-"+k,kind,events,notes});
  }
  return rows;
}
