export function createAudioPipelineCommand(fileName, options = {}) {
  const safeName = safeBaseName(fileName);
  const outDir = options.outDir ?? "storage/generated";
  const input = options.inputPath ?? fileName;
  const output = `${outDir}/${safeName}.audio-job.json`;
  const workDir = `${outDir}/${safeName}.audio-work`;
  const args = [
    "python3",
    "-m",
    "workers.audio_analysis.audio_pipeline",
    shellQuote(input),
    "--out",
    shellQuote(output),
    "--work-dir",
    shellQuote(workDir),
  ];
  if (options.runDemucs) {
    args.push("--run-demucs");
  }
  if (options.realTranscription) {
    args.push("--real-transcription");
  }
  if (options.mockTranscription) {
    args.push("--mock-transcription");
  }
  return {
    safeName,
    output,
    workDir,
    command: args.join(" "),
  };
}

export function safeBaseName(fileName) {
  const withoutPath = String(fileName ?? "song").split(/[\\/]/).pop() || "song";
  const withoutExt = withoutPath.replace(/\.[^.]+$/, "");
  return withoutExt.replace(/[^a-z0-9а-яё_-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "song";
}

function shellQuote(value) {
  const text = String(value);
  if (/^[a-zA-Z0-9_./:@-]+$/.test(text)) {
    return text;
  }
  return `'${text.replace(/'/g, "'\\''")}'`;
}
