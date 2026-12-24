/** Covers are drawn, not stored: the same title must always give the same picture. */
import assert from "node:assert/strict";
import { coverFor } from "../apps/web/src/motion/covers.js";
import { EXAMPLES } from "../apps/web/src/examples.js";

const titles = [...EXAMPLES.map((example) => example.title), "my-lesson", "Другая песня"];
const covers = titles.map(coverFor);
assert.equal(new Set(covers).size, titles.length, "every piece has its own cover");
assert.deepEqual(titles.map(coverFor), covers, "and keeps it");
for (const [index, cover] of covers.entries()) {
  assert.match(cover, /^(data:image\/svg\+xml|file:|https?:|\/)/, titles[index]);
  assert.ok(!cover.includes('"'), "safe inside url(\"…\")");
  if (cover.startsWith("data:")) {
    const svg = decodeURIComponent(cover.slice(cover.indexOf(",") + 1));
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    assert.ok(!/NaN|undefined/.test(svg), `${titles[index]} has a broken number`);
  }
}
assert.ok(coverFor("").length > 0, "a piece without a title still has one");
console.log("Cover tests passed.");
