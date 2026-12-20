// Labels come from the scores and simulated pianist, independent of the follower.
// The last eight performances per family and last four scores are reserved.
/** @type {Array<[string,string,number,number]>} */
export const pieces22=[
  ["birch","X1 B4 G3 B4 G3",103,4],["pine","F3 P4 F3 P4*",87,3],
  ["candle","D4 E4 -1 D4 E4",112,4],["stone","X1 C5 T3 -1 C5*",148,3],
  ["islet","L3 M2 K4 L3",95,3],["tulip","H4 V2 H4 -1 H4",105,4],
  ["brook","A3 X1 D5 J3",108,4],["pebble","C5 -2 F3 B4",85,3],
  ["maple","G4 B3 G4 B3*",118,3],["iris2","X1 P4 -1 K2 P4",119,4],
  ["wheat","V3 R4 S4",85,3],["cloud2","X1 K5 -1 B3 G4",126,4],
];
export function studies22(){
  const rows=[];
  for(const kind of ["roll","repeat","navigation"])for(let seed=0;seed<24;seed++){
    const gap=[.16,.2,.25,.19,.18,.24,.17,.22][seed%8];
    const roll=[.12,.09,.06,.105,.07,.115][seed%6];
    const speed=[1,.97,1.04,.91][seed%4],pitch=53+seed%11;
    const ambiguous=kind==="navigation"&&seed%3===0;
    const notes=[],events=[];
    let beat=0,time=.1;
    for(let i=0;i<12;i++){
      const k=ambiguous?i%6:i;
      let keys=[pitch+[2,9,7,5,0,4,10,7,6,4,5,9][k]];
      if(i===4&&kind==="roll")keys=[pitch,pitch+4];
      if(i===4&&kind==="repeat")keys=[pitch+4];
      if(i===6&&kind==="navigation"&&seed%3!==1)time+=2.8;
      const interval=i===4&&kind!=="navigation"?(kind==="repeat"?gap/2:gap):.32+(seed%4)*.04;
      notes.push({at:beat,keys});
      events.push({pitch:keys[0],time,index:i,wait:ambiguous&&i===6});
      if(ambiguous&&i===6)break;
      if(i===4&&kind==="roll"){
        events.push({pitch:pitch+4,time:time+roll,index:null});
        events.push({pitch:pitch+4,time:time+(roll+gap/speed)/2,up:true});
      }
      if(kind==="repeat"&&i===4)events.push({pitch:pitch+4,time:time+interval*.45,up:true});
      beat+=interval;time+=interval/(kind==="navigation"&&seed%3===1?speed*(1+i*.014):speed);
    }
    if(ambiguous){
      for(let k=1;k<6;k++)notes.push({at:notes.at(-1).at+.32+(seed%4)*.04,keys:notes[k].keys});
    }
    rows.push({kind,seed,holdout:seed>=16,ambiguous,notes,events});
  }
  return rows;
}
