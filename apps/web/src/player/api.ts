// The page owns these controllers. Importing their types does not load the DOM.
type Session = ReturnType<typeof import("./session.js").createSession>;
type Clock = ReturnType<typeof import("./clock.js").createClock>;
type ScoreFiles = ReturnType<typeof import("./scoreFiles.js").createScoreFiles>;
type Viewport = ReturnType<typeof import("./viewport.js").createViewport>;
type Playback = ReturnType<typeof import("./playback.js").createPlayback>;
type Scheduler = ReturnType<typeof import("./scheduler.js").createScheduler>;
type Editing = ReturnType<typeof import("./editing.js").createEditing>;
type Graphics = ReturnType<typeof import("./graphics.js").createGraphics>;
type Keys = ReturnType<typeof import("./keys.js").createKeys>;
type Samples = ReturnType<typeof import("./samples.js").createSamples>;
type Library = ReturnType<typeof import("./library.js").createLibrary>;
type Panels = ReturnType<typeof import("./panels.js").createPanels>;
type Dialogs = ReturnType<typeof import("./dialogs.js").createDialogs>;
type Listening = ReturnType<typeof import("./listening.js").createListening>;

export interface Player {
  studio: ReturnType<typeof import("../studio/panel.js").createStudio>;
  view: ReturnType<typeof import("../motion/studio.js").installMotion>;

  // Session
  audio: Session["audio"];
  transport: Session["transport"];
  state: Session["state"];
  doc: Session["doc"];
  notify: Session["notify"];
  practice: Session["practice"];
  motion: Session["motion"];
  toasts: Session["toasts"];
  renderer: Session["renderer"];
  showRenderProfile: Session["showRenderProfile"];
  EMPTY_ROLL_TEXT: Session["EMPTY_ROLL_TEXT"];
  recent: Session["recent"];

  // Clock
  audioNow: Clock["audioNow"];
  releaseScheduledAudio: Clock["releaseScheduledAudio"];
  tempoScale: Clock["tempoScale"];
  syncTransport: Clock["syncTransport"];
  clearFlashTimers: Clock["clearFlashTimers"];
  clockTime: Clock["clockTime"];
  holdForSound: Clock["holdForSound"];
  clockHeld: Clock["clockHeld"];
  soundRuns: Clock["soundRuns"];

  // ScoreFiles
  afterArrangementChanged: ScoreFiles["afterArrangementChanged"];
  loadExample: ScoreFiles["loadExample"];
  loadMidiBuffer: ScoreFiles["loadMidiBuffer"];
  openJsonText: ScoreFiles["openJsonText"];
  loadAudioImportResultImpl: ScoreFiles["loadAudioImportResultImpl"];
  openAnyFile: ScoreFiles["openAnyFile"];
  rebuildArrangement: ScoreFiles["rebuildArrangement"];
  adoptSong: ScoreFiles["adoptSong"];
  finishLoadingArrangement: ScoreFiles["finishLoadingArrangement"];
  progressIdentity: ScoreFiles["progressIdentity"];
  handleFile: ScoreFiles["handleFile"];
  handleArrangementFile: ScoreFiles["handleArrangementFile"];
  refreshProgressKey: ScoreFiles["refreshProgressKey"];
  exportMidi: ScoreFiles["exportMidi"];
  exportJson: ScoreFiles["exportJson"];
  exportReport: ScoreFiles["exportReport"];
  loadDemoSong: ScoreFiles["loadDemoSong"];

  // Viewport
  visibleNotes: Viewport["visibleNotes"];
  updateUi: Viewport["updateUi"];
  resetBarSelection: Viewport["resetBarSelection"];
  setPitchWindow: Viewport["setPitchWindow"];
  updateTimelineUi: Viewport["updateTimelineUi"];
  selectedChunk: Viewport["selectedChunk"];
  targetNotes: Viewport["targetNotes"];
  songEndBeat: Viewport["songEndBeat"];
  resetActiveAttempt: Viewport["resetActiveAttempt"];
  barIndexFromTimelineX: Viewport["barIndexFromTimelineX"];
  selectBarRange: Viewport["selectBarRange"];
  visibleRollNotes: Viewport["visibleRollNotes"];
  songBarCount: Viewport["songBarCount"];
  barIndexAtBeat: Viewport["barIndexAtBeat"];
  beatAtBarIndex: Viewport["beatAtBarIndex"];
  updateZoomUi: Viewport["updateZoomUi"];
  zoomPitch: Viewport["zoomPitch"];
  fitPitchWindowToSong: Viewport["fitPitchWindowToSong"];

  // Playback
  setTempoPercent: Playback["setTempoPercent"];
  stopPlayback: Playback["stopPlayback"];
  playMetronome: Playback["playMetronome"];
  beginChunkAttempt: Playback["beginChunkAttempt"];
  updatePlaybackButtons: Playback["updatePlaybackButtons"];
  seekToBeat: Playback["seekToBeat"];
  togglePlayback: Playback["togglePlayback"];
  advanceWaitMode: Playback["advanceWaitMode"];
  toggleLoop: Playback["toggleLoop"];
  loopEnabled: Playback["loopEnabled"];
  setLoopEnabled: Playback["setLoopEnabled"];
  startPlayback: Playback["startPlayback"];
  handleTempoInput: Playback["handleTempoInput"];
  togglePause: Playback["togglePause"];

  // Scheduler
  currentBeat: Scheduler["currentBeat"];
  startPlaybackLoops: Scheduler["startPlaybackLoops"];
  stopPlaybackLoops: Scheduler["stopPlaybackLoops"];
  secondsPerBeat: Scheduler["secondsPerBeat"];

  // Editing
  selectedTransposeSemitones: Editing["selectedTransposeSemitones"];
  downloadBlob: Editing["downloadBlob"];
  positionNoteToolbar: Editing["positionNoteToolbar"];
  undoEdit: Editing["undoEdit"];
  clearNoteSelection: Editing["clearNoteSelection"];
  editSelected: Editing["editSelected"];
  deleteSelected: Editing["deleteSelected"];
  startAddingNote: Editing["startAddingNote"];
  stopAddingNote: Editing["stopAddingNote"];
  startReviewGuide: Editing["startReviewGuide"];
  listenToSelectedNote: Editing["listenToSelectedNote"];
  advanceReviewGuide: Editing["advanceReviewGuide"];
  endReviewGuide: Editing["endReviewGuide"];
  handleTimelinePointerDown: Editing["handleTimelinePointerDown"];
  handleTimelinePointerMove: Editing["handleTimelinePointerMove"];
  handleRangePointerUp: Editing["handleRangePointerUp"];
  selectNoteAtPointer: Editing["selectNoteAtPointer"];
  handleRollPointerDown: Editing["handleRollPointerDown"];
  handleRollPointerMove: Editing["handleRollPointerMove"];
  handleRollPointerUp: Editing["handleRollPointerUp"];
  handleRollWheel: Editing["handleRollWheel"];

  // Graphics
  updateAudioJobUi: Graphics["updateAudioJobUi"];
  draw: Graphics["draw"];
  scheduleDraw: Graphics["scheduleDraw"];
  updateHarmonyUi: Graphics["updateHarmonyUi"];
  updateStats: Graphics["updateStats"];
  updateEditor: Graphics["updateEditor"];
  updateProgressUi: Graphics["updateProgressUi"];
  fragments: Graphics["fragments"];
  updateModeHelp: Graphics["updateModeHelp"];
  handleFirstLoad: Graphics["handleFirstLoad"];
  updatePracticeOverlay: Graphics["updatePracticeOverlay"];
  clearExpectedKeys: Graphics["clearExpectedKeys"];
  updateKeyboard: Graphics["updateKeyboard"];
  updateExpectedKeys: Graphics["updateExpectedKeys"];
  flashHud: Graphics["flashHud"];
  flashKeyResult: Graphics["flashKeyResult"];
  updateSaveWarning: Graphics["updateSaveWarning"];
  toggleSidebar: Graphics["toggleSidebar"];
  resetProgress: Graphics["resetProgress"];
  fitWaitChord: Graphics["fitWaitChord"];

  // Keys
  togglePracticeSheet: Keys["togglePracticeSheet"];
  flashKeyAt: Keys["flashKeyAt"];
  flashKey: Keys["flashKey"];
  syncPracticeControls: Keys["syncPracticeControls"];
  triggerInputPitch: Keys["triggerInputPitch"];
  evaluatePitch: Keys["evaluatePitch"];
  judgedBeat: Keys["judgedBeat"];
  handleVirtualKeyDown: Keys["handleVirtualKeyDown"];
  handleVirtualKeyUp: Keys["handleVirtualKeyUp"];
  handleVirtualKeySlide: Keys["handleVirtualKeySlide"];
  NOTE_EDIT_KEYS: Keys["NOTE_EDIT_KEYS"];
  initKeyboardToggle: Keys["initKeyboardToggle"];
  setPracticeMode: Keys["setPracticeMode"];
  handleModeSegmentKeyDown: Keys["handleModeSegmentKeyDown"];
  setHandMode: Keys["setHandMode"];
  openShortcuts: Keys["openShortcuts"];
  handleComputerKeyDown: Keys["handleComputerKeyDown"];
  handleComputerKeyUp: Keys["handleComputerKeyUp"];

  // Samples
  updateAudioPreview: Samples["updateAudioPreview"];
  enablePerformanceSamples: Samples["enablePerformanceSamples"];
  samplesDeferred: Samples["samplesDeferred"];
  applyAudioPolicy: Samples["applyAudioPolicy"];
  schedulePreload: Samples["schedulePreload"];
  installGestureResume: Samples["installGestureResume"];

  // Library
  rememberRecent: Library["rememberRecent"];
  claimDocumentOwnership: Library["claimDocumentOwnership"];
  chunkDisplayName: Library["chunkDisplayName"];
  barRangeText: Library["barRangeText"];
  updateImportPill: Library["updateImportPill"];
  updateRecentProgress: Library["updateRecentProgress"];
  openRecent: Library["openRecent"];
  initDragAndDrop: Library["initDragAndDrop"];
  renderStartScreen: Library["renderStartScreen"];

  // Panels
  drafts: Panels["drafts"];
  openAudioImportDialog: Panels["openAudioImportDialog"];
  audioImport: Panels["audioImport"];
  projectPanel: Panels["projectPanel"];
  buildKeyboard: Panels["buildKeyboard"];
  printKeyLetters: Panels["printKeyLetters"];
  renameNotes: Panels["renameNotes"];
  updateReviewUi: Panels["updateReviewUi"];
  updateTutorUi: Panels["updateTutorUi"];
  renderClassicTimeline: Panels["renderClassicTimeline"];
  hideResultCard: Panels["hideResultCard"];
  partialAttemptSummary: Panels["partialAttemptSummary"];
  updateLatencyUi: Panels["updateLatencyUi"];
  showAttemptResult: Panels["showAttemptResult"];
  finishPractice: Panels["finishPractice"];
  aids: Panels["aids"];
  selectNextLowConfidence: Panels["selectNextLowConfidence"];
  handleLatencyTap: Panels["handleLatencyTap"];
  closeAudioImportDialog: Panels["closeAudioImportDialog"];
  cancelAudioImport: Panels["cancelAudioImport"];
  generateAudioImport: Panels["generateAudioImport"];
  setAudioImportSource: Panels["setAudioImportSource"];
  updateAudioImportForm: Panels["updateAudioImportForm"];
  handleAudioImportFile: Panels["handleAudioImportFile"];
  handleAudioDropOver: Panels["handleAudioDropOver"];
  handleAudioDrop: Panels["handleAudioDrop"];
  retryFromResult: Panels["retryFromResult"];
  playNextFragment: Panels["playNextFragment"];
  acceptSelectedNote: Panels["acceptSelectedNote"];
  handleKeyboardGroupKeyDown: Panels["handleKeyboardGroupKeyDown"];
  connectMidi: Panels["connectMidi"];
  toggleLatencyCalibration: Panels["toggleLatencyCalibration"];
  resetLatency: Panels["resetLatency"];
  selectNextLowChord: Panels["selectNextLowChord"];
  acceptSelectedChord: Panels["acceptSelectedChord"];
  acceptAllNotes: Panels["acceptAllNotes"];
  acceptAllChords: Panels["acceptAllChords"];
  muteSelectedChord: Panels["muteSelectedChord"];
  applySelectedChordEdit: Panels["applySelectedChordEdit"];
  selectTutorFocus: Panels["selectTutorFocus"];
  handleSaveProject: Panels["handleSaveProject"];
  handleOpenProjectDialog: Panels["handleOpenProjectDialog"];
  renderHistoryUi: Panels["renderHistoryUi"];
  setMidiStatus: Panels["setMidiStatus"];

  // Listening
  listening: Listening["listening"];

  // Dialogs
  announce: Dialogs["announce"];
  showConfirmDialog: Dialogs["showConfirmDialog"];
}
