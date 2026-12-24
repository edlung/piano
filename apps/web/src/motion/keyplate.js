// The keys at rest, drawn once.
//
// Eighty-eight buttons with soft shadows had to be composed anew on every
// frame of the falling notes, which took most of the frame in Safari and
// Firefox.  Now the faces are two still pictures — the white keys, and the
// black ones above whatever white key is lit — and the buttons on top draw
// themselves only while they glow.

/** Half of what CSS calls a blur, as on every canvas shadow, times the scale. */
function shadow(pen, scale, color, blur, dx, dy) {
  pen.shadowColor = color;
  pen.shadowBlur = blur * scale;
  pen.shadowOffsetX = dx * scale;
  pen.shadowOffsetY = dy * scale;
}

/** Colour stops as in a CSS gradient. */
function gradient(pen, line, stops) {
  const fill = pen.createLinearGradient(...line);
  for (const [at, color] of stops) fill.addColorStop(at, color);
  return fill;
}

/** The part of a key inside its border; what is drawn next stays within. */
function inside(pen, x, y, width, height, radius) {
  pen.beginPath();
  pen.roundRect(x, y, width, height, [0, 0, radius, radius]);
  pen.clip();
}

function whiteKey(pen, scale, { left, width, height, radius, border }) {
  pen.save();
  pen.beginPath();
  pen.roundRect(left, 0, width, height, [0, 0, radius, radius]);
  pen.fillStyle = "#171721";
  pen.fill();
  const x = left + border;
  const w = width - border * 2;
  const h = height - border;
  inside(pen, x, 0, w, h, Math.max(0, radius - border));
  pen.fillStyle = gradient(pen, [0, 0, 0, h], [
    [0, "#aaaab9"],
    [0.09, "#e8e8f2"],
    [0.69, "#f8f8ff"],
    [0.98, "#eeeefa"],
    [1, "#b7b8ca"],
  ]);
  pen.fillRect(x, 0, w, h);
  // Shade under the lid: a frame around the key, of which only the shadow shows.
  pen.save();
  shadow(pen, scale, "#19183733", 10, 0, 4);
  pen.fillStyle = "#000";
  pen.beginPath();
  pen.rect(x - 40, -40, w + 80, h + 80);
  pen.roundRect(x, 0, w, h, [0, 0, radius, radius]);
  pen.fill("evenodd");
  pen.restore();
  // The front edge follows the rounded corners, with a thread of light on it.
  for (const [color, edge] of /** @type {Array<[string, number]>} */ ([["#ffffffd9", 5.4], ["#b4b4c4", 4]])) {
    pen.fillStyle = color;
    pen.beginPath();
    pen.rect(x, 0, w, h);
    pen.roundRect(x, -1, w, h - edge + 1, [0, 0, radius, radius]);
    pen.fill("evenodd");
  }
  pen.restore();
}

function blackKey(pen, scale, { left, width, height, radius, border }) {
  const shape = () => {
    pen.beginPath();
    pen.roundRect(left, 0, width, height, [0, 0, radius, radius]);
  };
  pen.save();
  pen.fillStyle = "#040409";
  for (const [color, blur, dy] of /** @type {Array<[string, number, number]>} */ ([["#11112736", 10, 7], ["#11112355", 4, 4]])) {
    shadow(pen, scale, color, blur, 0, dy);
    shape();
    pen.fill();
  }
  pen.restore();
  pen.save();
  const x = left + border;
  const w = width - border * 2;
  const h = height - 3;
  inside(pen, x, 0, w, h, Math.max(0, radius - border));
  pen.fillStyle = gradient(pen, [x, 0, x + w, 0], [
    [0, "#090913"],
    [0.1, "#272733"],
    [0.22, "#12121d"],
    [0.84, "#0b0b14"],
    [0.97, "#242332"],
    [1, "#06060b"],
  ]);
  pen.fillRect(x, 0, w, h);
  pen.fillStyle = "#0b0b15";
  pen.fillRect(x, h - 6, w, 6);
  // The top of the key, a little narrower and shorter than its body.
  const inset = w * 0.07;
  const top = h * 0.94;
  inside(pen, x + inset, 0, w - inset * 2, top, 3);
  pen.fillStyle = gradient(pen, [0, 0, 0, top], [
    [0, "#0d0d17"],
    [0.05, "#0d0d17"],
    [0.85, "#1c1c28"],
    [1, "#272734"],
  ]);
  pen.fillRect(x, 0, w, top);
  pen.fillStyle = "#3d3c49";
  pen.fillRect(x, top - 2, w, 2);
  pen.restore();
}

/** @param {HTMLElement} keyboard the group of key buttons */
export function createKeyPlate(keyboard) {
  /** @type {HTMLCanvasElement[]} */
  let plates = [];

  function mount() {
    plates = ["white", "black"].map((name) => {
      const canvas = document.createElement("canvas");
      canvas.className = "keyPlate " + name;
      canvas.setAttribute("aria-hidden", "true");
      return canvas;
    });
    keyboard.before(plates[0]);
    keyboard.after(plates[1]);
  }

  /** Measured on real buttons, so every screen size keeps its own proportions. */
  function measure(selector) {
    const key = /** @type {HTMLElement|null} */ (keyboard.querySelector(selector));
    if (!key) return null;
    const style = getComputedStyle(key);
    return {
      height: key.offsetHeight,
      radius: parseFloat(style.borderBottomLeftRadius) || 0,
      border: parseFloat(style.borderLeftWidth) || 0,
    };
  }

  /**
   * @param {Map<number, {x: number, keyWidth: number, black: boolean}>} columns
   * @param {number} width
   */
  return function draw(columns, width) {
    const height = keyboard?.clientHeight;
    if (!height || !keyboard.parentElement) return;
    if (plates.length === 0) mount();
    const scale = globalThis.devicePixelRatio || 1;
    const sizes = [measure(".key.white"), measure(".key.black")];
    plates.forEach((canvas, index) => {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const pen = canvas.getContext("2d");
      const size = sizes[index];
      if (!pen || !size) return;
      pen.scale(canvas.width / width, canvas.height / height);
      for (const lane of columns.values()) {
        if (lane.black !== (index === 1)) continue;
        (lane.black ? blackKey : whiteKey)(pen, scale, { left: lane.x - lane.keyWidth / 2, width: lane.keyWidth, ...size });
      }
    });
    keyboard.parentElement.classList.add("plated");
  };
}
