// Supplemental validation after rejecting the initial boundary detector.
// Consecutive 3+4, 4+3 and 4+2 cycles, alternating meters, plus negative pieces.
/** @type {Array<[string,string,number,number]>} */
export const reserve22=Array.from({length:24},(_,i)=>{
  const first=String.fromCharCode(65+i%10),second=String.fromCharCode(75+i%9);
  const form=[first+"3 "+second+"4 "+first+"3 "+second+"4",
    first+"4 "+second+"3 "+first+"4 "+second+"3*",
    first+"4 "+second+"2 "+first+"4 "+second+"2*",
    first+"5 "+second+"3 Y4"][i%4];
  return [String.fromCharCode(97+i)+"-reserve",form,80+i*2,i%3===0?3:4];
});
