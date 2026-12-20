// 1.7 rewrites piano17 when the student changes the selection. It passes
// unknown provenance fields through, so keep the new plan beside that block.
export function withPlan(provenance,piano17){
  const {source,assignments,journeys,voicing}=piano17;
  const {proofs,program,drill}=piano17.practice20??{};
  return {...provenance,piano17,piano23:{source,sections:piano17.sections23??(provenance?.piano23?.source===source?provenance.piano23.sections:undefined)},piano22:{source,drills:piano17.practice20?.drills},piano21:{source,proofs,program,drill},piano20:{source,practice20:piano17.practice20},piano18:{source,assignments,journeys,voicing}};
}
export function restoredBook(provenance){
  const prior=provenance?.piano17,plan=provenance?.piano18;
  if(!prior)return prior;
  let book=prior;
  if(plan&&prior.source===plan.source&&prior.assignments===undefined)
    book={...book,assignments:plan.assignments,journeys:plan.journeys,voicing:plan.voicing};
  // A 1.9 client can rewrite piano17. Its sibling is left intact.
  const extra=provenance.piano20;
  if(!book.practice20&&extra?.source===book.source&&extra.practice20)
    book={...book,practice20:extra.practice20};
  const history=provenance.piano21;
  if(history?.source===book.source&&history&&book.practice20){
    const data={...book.practice20};
    for(const k of ["proofs","program","drill"])if(data[k]===undefined&&history[k]!==undefined)data[k]=history[k];
    book={...book,practice20:data};
  }
  const extra22=provenance.piano22;
  if(extra22?.source===book.source&&extra22?.drills&&book.practice20&&!book.practice20.drills)
    book={...book,practice20:{...book.practice20,drills:extra22.drills}};
  const manual=provenance.piano23;
  if(manual?.source===book.source&&manual?.sections&&!book.sections23)book={...book,sections23:manual.sections};
  return book;
}
