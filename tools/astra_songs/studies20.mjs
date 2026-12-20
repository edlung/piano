// Independent of the detector and performance follower. Freeze before tuning.
/** @type {Array<[string,string,number,number]>} */
export const pieces20=[
  ["azure","X1 J3 K4 J3*",108,4],["bay","H5 T2 H5*",94,3],
  ["coral","X2 P4 Q2 -2 P4 R1",122,4],["drift","K3 L5 K3 M1",82,3],
  ["estuary","F3 G4 F3 G4*",73,4],["fern","B4 C3 -1 B4 D2 B4*",110,3],
  ["grove","X2 F4 L3 -2 N3 P2",96,4],["harbor","Y4 R5 S3 C1",100,3],
  ["iris","K5 -1 L4 T3 A2",144,4],["june","X1 H3 P3 W4 V2",83,3],
  ["kelp","Q4 R2 -1 S4 T5",120,4],["lake","W5 P4 R5",78,3],
];

// Seconds at a nominal 120 BPM. A slipped beat, wrong key or interruption
// is followed by unambiguous chord groups. Repeated phrases need a choice.
export function performances(){
  return Array.from({length:36},(_,i)=>{
    const kind=["slower","faster","extra","omission","stop","ambiguous"][i%6];
    const unit=i%2?.5:.375,seed=Math.floor(i/6),offset=seed-3;
    const notes=Array.from({length:18},(_,n)=>{
      const k=kind==="ambiguous"?n%6:n;
      const pitch=offset+60+(k*7+k*k*3+Math.floor(k/3))%17;
      return {at:unit*n,keys:k%4?[pitch]:[pitch,pitch+4]};
    });
    const events=[];
    let time=.15;
    for(let n=0;n<notes.length;n++){
      const speed=n<6?1:kind==="slower"?.82+seed*.02:kind==="faster"?1.18-seed*.02:1;
      if(n===6&&["stop","ambiguous"].includes(kind))time+=2.7;
      if(n===6&&kind==="extra")events.push({time:time-.13,keys:[92],target:null});
      if(n!==6||kind!=="omission")events.push({time:time+(n%3-1)*.004,keys:notes[n].keys,target:n});
      time+=unit/speed;
    }
    return {id:i,kind,notes,events};
  });
}
