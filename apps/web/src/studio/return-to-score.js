// Short exercises temporarily own mode, range, loop and speed. Keep a single
// return point even when the student switches parts within the exercise.
export function savePosition(app) {
  return {song:app.doc.song,position:app.drafts.position(),loop:app.loopEnabled()};
}

export function returnToScore(app,origin) {
  if(!origin || origin.song!==app.doc.song) return;
  const {state,elements}=app;
  const {position,loop}=origin;
  app.close();app.hideResultCard();
  if(state.paused || state.playing) app.stopPlayback();
  app.resetBarSelection();
  app.setHandMode(position.hand);
  app.setPracticeMode(position.mode);
  app.setTempoPercent(position.tempo);
  app.setLoopEnabled(loop);
  if(position.chunk==="__bars__" && position.range) {
    app.selectBarRange(position.range.startBar,position.range.endBar);
  } else {
    elements.chunkSelect.value=position.chunk;
    if(!elements.chunkSelect.value) elements.chunkSelect.value="__full__";
  }
  elements.chunkSelect.dispatchEvent(new Event("change"));
  app.seekToBeat(position.beat);
  app.drafts.snapshot();
  app.updateUi();app.draw();
  app.notify("Вернулись к пьесе. Темп и фрагмент восстановлены.");
}
