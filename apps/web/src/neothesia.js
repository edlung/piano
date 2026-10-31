/**
 * @param {Uint8Array} bytes
 * @param {string} fileName
 * @param {(url: string, init?: object) => Promise<{ok: boolean, json: () => Promise<any>}>} [fetchImpl]
 *   Defaults to the global fetch; tests substitute a minimal fake — only
 *   `ok` and `json()` are ever read back from the result.
 */
export async function openMidiInNeothesia(bytes, fileName, fetchImpl = fetch) {
  const response = await fetchImpl(`/api/visualizers/neothesia/open?filename=${encodeURIComponent(fileName)}`, {
    method: "POST",
    headers: { "Content-Type": "audio/midi" },
    body: bytes,
  });
  const payload = await readJson(response);
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.detail || payload.error || "Neothesia API is unavailable.");
  }
  return payload;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}
