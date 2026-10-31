import assert from "node:assert/strict";
import { openMidiInNeothesia } from "../apps/web/src/neothesia.js";

const midi = new Uint8Array([0x4d, 0x54, 0x68, 0x64]);

{
  /** @type {any} */
  let request;
  const result = await openMidiInNeothesia(midi, "My Song.mid", async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ ok: true, opened: true, midiPath: "storage/visualizer/My-Song.mid" }),
    };
  });

  assert.equal(request.url, "/api/visualizers/neothesia/open?filename=My%20Song.mid");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers["Content-Type"], "audio/midi");
  assert.equal(request.options.body, midi);
  assert.equal(result.opened, true);
}

{
  await assert.rejects(
    () => openMidiInNeothesia(midi, "bad.mid", async () => ({
      ok: false,
      json: async () => ({ detail: "Neothesia.app was not found." }),
    })),
    /Neothesia\.app was not found/
  );
}

console.log("Neothesia integration tests passed.");
