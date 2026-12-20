// Frozen test material. The repeated sections and the attacks come from the
// score, independent of the form detector and both transcription models.
import {pathToFileURL} from "node:url";
import {study} from "./studies18.mjs";
/** @type {Array<[string,string,number,number]>} */
export const pieces19=[
  ["lantern","X1 B3 -1 C4 B3*",103,3],
  ["oak","A5 C3 A5 D2",127,4],
  ["swing","X2 D3 B4 -1 D3",88,3],
  ["amber","A4 B2 A4 B2*",115,4],
  ["glass","C3 -2 A4 C3* E2",94,4],
  ["waltz","X1 A5 D2 A5",132,3],
];
export function scores19(){
  const scores=Object.fromEntries(pieces19.map(p=>[p[0],study(p).reference]));
  // Protect genuine simultaneous octaves, broken chords and repeated notes.
  scores.octaves=Array.from({length:12},(_,i)=>[48,60,69].map((p,j)=>
    [.2+i*1.1+(i%2)*j*.075,p+(i%2)*3,j===0?.8:.45])).flat();
  scores.ostinato=Array.from({length:32},(_,i)=>[.2+i*.32,[60,63,66,69][Math.floor(i/8)],.18]);
  return scores;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(scores19()));
