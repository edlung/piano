import { EXAMPLES } from "../examples.js";

/**
 * Cover art drawn in code: one small landscape per piece, in the manner of
 * art/moon.svg.  The built-in pieces have a scene of their own; anything the
 * user opens gets one derived from its title, so a song keeps its cover in the
 * header, the library and the list of recent pieces.
 */

const moon = new URL("./art/moon.svg", import.meta.url).href;

/** Small repeatable random numbers from a title. */
export function seeded(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value) => Math.round(value * 10) / 10;

/** A ridge across the picture; `rough` 0 is a dune, 1 an alpine crest. */
function ridge(random, height, swing, rough, fill) {
  const steps = 5 + Math.round(rough * 5);
  const points = Array.from({ length: steps + 1 }, (_, i) => [
    round((120 * i) / steps),
    round(height + (random() - 0.5) * swing * 2),
  ]);
  let path = "M0 120V" + points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    const [px, py] = points[i - 1];
    if (rough > 0.5) path += "L" + x + " " + y;
    else path += "C" + round((px + x) / 2) + " " + py + " " + round((px + x) / 2) + " " + y + " " + x + " " + y;
  }
  return '<path fill="' + fill + '" d="' + path + 'V120Z"/>';
}

function stars(random, count, low = 62) {
  let out = '<g fill="#fff">';
  for (let i = 0; i < count; i++) {
    out +=
      '<circle cx="' + round(random() * 120) + '" cy="' + round(random() * low) + '" r="' +
      round(0.5 + random() * 0.7) + '" opacity="' + round(0.4 + random() * 0.6) + '"/>';
  }
  return out + "</g>";
}

const TREE = "M0 0-2 11-1 10-4 18-2 17-5 25-1 23-1 27 1 27 1 23 5 25 2 17 4 18 1 10 2 11Z";
function trees(fill, places) {
  return (
    '<g fill="' + fill + '">' +
    places
      .map(([x, y, size]) => '<path d="' + TREE + '" transform="translate(' + x + " " + y + ") scale(" + size + ')"/>')
      .join("") +
    "</g>"
  );
}

const glow = (x, y, r, color = "#fff") =>
  '<radialGradient id="g"><stop stop-color="' + color + '"/><stop offset="1" stop-color="' + color +
  '" stop-opacity="0"/></radialGradient><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="url(#g)" opacity=".8"/>';

function picture(sky, body) {
  const stops = sky.map((color, i) => '<stop offset="' + round(i / (sky.length - 1)) + '" stop-color="' + color + '"/>');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><linearGradient id="s" x2="0" y2="1">' +
    stops.join("") + '</linearGradient><path fill="url(#s)" d="M0 0H120V120H0Z"/>' + body + "</svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const scenes = {
  // Eight lanterns climbing like the eight notes of the scale.
  "scale-c"(random) {
    let lights = "";
    for (let i = 0; i < 8; i++) {
      const x = 14 + i * 13;
      const y = 76 - i * 7.4;
      lights +=
        '<circle cx="' + x + '" cy="' + round(y) + '" r="7.5" fill="#ffe9b8" opacity=".17"/><circle cx="' + x + '" cy="' +
        round(y) + '" r="3.3" fill="#fff3d2"/>';
    }
    return picture(
      ["#1b2550", "#4660ae", "#e9a992", "#ffd9a6"],
      stars(random, 14, 30) +
        ridge(random, 82, 7, 0.2, "#6d5b96") +
        ridge(random, 93, 6, 0.2, "#3d3a75") +
        lights +
        ridge(random, 106, 4, 0, "#1a1d47") +
        trees("#1a1d47", [[9, 76, 1.2], [109, 80, 1.1]]),
    );
  },
  // The star of "Twinkle, Twinkle".
  twinkle(random) {
    return picture(
      ["#0b1640", "#1e3f86", "#4f8dc4", "#a5dbe0"],
      stars(random, 34) +
        glow(60, 42, 42, "#d9f6ff") +
        '<path fill="#fffdf2" d="M60 12C62 34 68 40 90 42 68 44 62 50 60 72 58 50 52 44 30 42 52 40 58 34 60 12Z"/>' +
        ridge(random, 88, 8, 0.8, "#2d5f96") +
        ridge(random, 99, 6, 0.3, "#17396d") +
        ridge(random, 109, 4, 0, "#0b1b43") +
        trees("#0b1b43", [[14, 74, 1.5], [26, 84, 1.05], [105, 78, 1.35]]),
    );
  },
  // Morning bells for Brother John.
  jacques(random) {
    return picture(
      ["#12464f", "#2f8a86", "#b6d8a4", "#ffe6a3"],
      glow(86, 66, 48, "#fff3bf") +
        '<circle cx="86" cy="66" r="13" fill="#fff8dc"/>' +
        ridge(random, 80, 8, 0.7, "#4b9186") +
        ridge(random, 92, 6, 0.2, "#23645f") +
        '<g fill="#0c3339"><path d="M28 104V52H52V104ZM24 53 40 22 56 53ZM39 12H41V24H39ZM36 15H44V17H36Z"/></g>' +
        '<path fill="#ffe08a" d="M34 73C36 72 36 62 40 62S44 72 46 73ZM38.6 74H41.4A1.5 1.5 0 0 1 38.6 74Z"/>' +
        ridge(random, 107, 4, 0, "#0c3339") +
        trees("#0c3339", [[72, 84, 0.95], [108, 80, 1.2]]),
    );
  },
  // Sunrise with rays for the Ode to Joy.
  ode(random) {
    let rays = '<g stroke="#fff2c4" stroke-width="2.4" stroke-linecap="round" opacity=".5">';
    for (let i = 0; i < 13; i++) {
      const angle = Math.PI + (Math.PI * i) / 12;
      const far = i % 2 ? 44 : 54;
      const at = (r) => round(60 + Math.cos(angle) * r) + " " + round(76 + Math.sin(angle) * r);
      rays += '<path d="M' + at(30) + "L" + at(far) + '"/>';
    }
    return picture(
      ["#4a1f56", "#b7466a", "#ff9164", "#ffd58c"],
      glow(60, 76, 58, "#ffe9a8") +
        rays +
        '</g><circle cx="60" cy="76" r="21" fill="#fff6d8"/>' +
        ridge(random, 84, 5, 0.6, "#a4486c") +
        ridge(random, 94, 5, 0.2, "#6b2c5c") +
        ridge(random, 106, 4, 0, "#341743"),
    );
  },
  // A crescent and falling petals for Elise.
  elise(random) {
    let petals = "";
    for (let i = 0; i < 13; i++) {
      petals +=
        '<path d="M0-4C3-2 3 2 0 4-3 2-3-2 0-4Z" fill="' + (i % 3 ? "#ff9fc0" : "#ffe0ea") + '" opacity="' +
        round(0.6 + random() * 0.4) + '" transform="translate(' + round(8 + random() * 104) + " " +
        round(38 + random() * 60) + ") rotate(" + Math.round(random() * 180) + ") scale(" + round(0.6 + random() * 0.7) + ')"/>';
    }
    return picture(
      ["#241241", "#5c2a72", "#b9568a", "#f7a8a8"],
      stars(random, 18, 44) +
        glow(82, 32, 32, "#ffdff0") +
        '<path fill="#fff3ee" d="M88 14A19 19 0 1 0 100 43 16 16 0 0 1 88 14Z"/>' +
        ridge(random, 84, 8, 0.7, "#7a3a7c") +
        ridge(random, 95, 6, 0.2, "#47225f") +
        ridge(random, 107, 4, 0, "#1f0f3a") +
        petals +
        trees("#1f0f3a", [[12, 76, 1.35], [24, 86, 0.95]]),
    );
  },
};

const palettes = [
  { sky: ["#10163c", "#36418e", "#8b7fd0", "#f3c3d8"], hills: ["#5c5aa8", "#34357a", "#15173f"], light: "#fff4e4" },
  { sky: ["#0b2a3c", "#1b6378", "#66b5a8", "#e6e3b4"], hills: ["#3d8a8c", "#1f5868", "#0a2433"], light: "#fffbe0" },
  { sky: ["#2b1240", "#7a2f6c", "#e0686f", "#ffc68e"], hills: ["#943f70", "#5a2459", "#240f38"], light: "#fff0d0" },
  { sky: ["#111d33", "#2c4a74", "#7fa0c4", "#eadfe3"], hills: ["#54789f", "#2f4c74", "#111d35"], light: "#ffffff" },
  { sky: ["#1c1440", "#4a35a0", "#a970d8", "#ffb9d6"], hills: ["#6b4bb0", "#3e2b80", "#180f3c"], light: "#ffeefb" },
  { sky: ["#13281f", "#2f6650", "#94b878", "#f4e3a0"], hills: ["#4c8562", "#285642", "#0e2219"], light: "#fffbe0" },
];

/** A landscape for a title nobody drew a scene for. */
function landscape(random) {
  const { sky, hills, light } = palettes[Math.floor(random() * palettes.length)];
  const x = Math.round(28 + random() * 64);
  const y = Math.round(28 + random() * 24);
  const r = Math.round(10 + random() * 9);
  const crescent = random() < 0.35;
  const body = crescent
    ? '<path fill="' + light + '" d="M' + x + " " + (y - r) + "A" + r + " " + r + " 0 1 0 " + (x + r) + " " + (y + 3) +
      "A" + round(r * 0.82) + " " + round(r * 0.82) + " 0 0 1 " + x + " " + (y - r) + 'Z"/>'
    : '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + light + '"/>';
  const rough = random();
  return picture(
    sky,
    stars(random, 20, 48) +
      glow(x, y, r * 2.6, light) +
      body +
      ridge(random, 74, 11, rough, hills[0]) +
      ridge(random, 89, 8, rough * 0.7, hills[1]) +
      ridge(random, 105, 5, 0, hills[2]) +
      trees(hills[2], [
        [Math.round(8 + random() * 10), 74, 1.4],
        [Math.round(24 + random() * 8), 84, 1],
        [Math.round(98 + random() * 14), 78, 1.25],
      ]),
  );
}

const drawn = new Map();

/** The cover of a piece, as an image URL. @param {string} title */
export function coverFor(title) {
  const id = EXAMPLES.find((piece) => piece.title === title)?.id;
  if (id === "clair") return moon;
  const known = drawn.get(title);
  if (known) return known;
  const random = seeded(title);
  const url = (scenes[id] ?? landscape)(random);
  drawn.set(title, url);
  return url;
}
