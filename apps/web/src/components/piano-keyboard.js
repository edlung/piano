/**
 * `<piano-keyboard>` — Interactive virtual piano keyboard.
 *
 * Renders a two-octave keyboard (C4–B5) that emits "noteon" / "noteoff"
 * custom events.  Supports mouse, touch, and keyboard (A/W/S/E/D/F...)
 * input, matching the existing keyboard-input.js logic.
 *
 * @element piano-keyboard
 *
 * @fires noteon  — { pitch: number }
 * @fires noteoff — { pitch: number }
 *
 * @attr {number} start-pitch — MIDI pitch of the leftmost key (default 60 = C4)
 * @attr {number} num-keys   — number of keys to render (default 24 = two octaves)
 * @attr {boolean} show-labels — show computer-key labels (default false)
 */
import { LitElement, html, css } from "lit";

const DEFAULT_START = 60; // C4
const DEFAULT_KEYS = 24; // Two octaves
const BLACK_KEY_PATTERN = [true, false, true, true, false, true, true, false, true, false, true, false];
const COMPUTER_LABELS_BASE = [
  "A", "W", "S", "E", "D", "F", "T", "G", "Y", "H", "U", "J", "K", "O", "L", "P", ";", "'"
];

function isBlackKey(pitch) {
  const n = ((pitch % 12) + 12) % 12;
  return BLACK_KEY_PATTERN[n];
}

function keyLabel(pitch, index) {
  if (index < COMPUTER_LABELS_BASE.length) {
    return COMPUTER_LABELS_BASE[index];
  }
  const oct = Math.floor((index - COMPUTER_LABELS_BASE.length) / 7) + 1;
  return COMPUTER_LABELS_BASE[(index - COMPUTER_LABELS_BASE.length) % 7] + oct;
}

export class PianoKeyboard extends LitElement {
  static get properties() {
    return {
      startPitch: { type: Number, attribute: "start-pitch" },
      numKeys: { type: Number, attribute: "num-keys" },
      showLabels: { type: Boolean, attribute: "show-labels" },
      _activeKeys: { state: true },
    };
  }

  static get styles() {
    return css`
      :host {
        display: flex;
        position: relative;
        height: 120px;
        user-select: none;
        touch-action: manipulation;
      }
      .white-key, .black-key {
        position: absolute;
        border-radius: 0 0 4px 4px;
        cursor: pointer;
        box-sizing: border-box;
        transition: background-color 0.05s;
      }
      .white-key {
        background: #f8f8f8;
        border: 1px solid #999;
        border-top: none;
        z-index: 1;
      }
      .white-key.active {
        background: #a0d2f0;
      }
      .black-key {
        background: #333;
        z-index: 2;
      }
      .black-key.active {
        background: #4a90d9;
      }
      .key-label {
        position: absolute;
        bottom: 4px;
        left: 50%;
        transform: translateX(-50%);
        font-size: 9px;
        color: #999;
        pointer-events: none;
      }
    `;
  }

  constructor() {
    super();
    this.startPitch = DEFAULT_START;
    this.numKeys = DEFAULT_KEYS;
    this.showLabels = false;
    this._activeKeys = new Set();
    this._keyElements = new Map();
  }

  _pitchFromEvent(e) {
    const key = e.target.closest("[data-pitch]");
    return key ? Number(key.dataset.pitch) : null;
  }

  _onPointerDown(e) {
    const pitch = this._pitchFromEvent(e);
    if (pitch == null) return;
    e.preventDefault();
    this._activateKey(pitch);
    this.dispatchEvent(new CustomEvent("noteon", { detail: { pitch }, bubbles: true, composed: true }));
  }

  _onPointerUp(e) {
    const pitch = this._pitchFromEvent(e);
    if (pitch == null) return;
    this._deactivateKey(pitch);
    this.dispatchEvent(new CustomEvent("noteoff", { detail: { pitch }, bubbles: true, composed: true }));
  }

  _onPointerLeave() {
    for (const pitch of this._activeKeys) {
      this._deactivateKey(pitch);
      this.dispatchEvent(new CustomEvent("noteoff", { detail: { pitch }, bubbles: true, composed: true }));
    }
  }

  _activateKey(pitch) {
    this._activeKeys.add(pitch);
    const el = this._keyElements.get(pitch);
    if (el) el.classList.add("active");
  }

  _deactivateKey(pitch) {
    this._activeKeys.delete(pitch);
    const el = this._keyElements.get(pitch);
    if (el) el.classList.remove("active");
  }

  /** Activate a key externally (e.g., from computer-keyboard input). */
  pressKey(pitch) {
    this._activateKey(pitch);
  }

  /** Deactivate a key externally. */
  releaseKey(pitch) {
    this._deactivateKey(pitch);
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("pointerdown", this._onPointerDown);
    this.addEventListener("pointerup", this._onPointerUp);
    this.addEventListener("pointerleave", this._onPointerLeave);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerdown", this._onPointerDown);
    this.removeEventListener("pointerup", this._onPointerUp);
    this.removeEventListener("pointerleave", this._onPointerLeave);
  }

  render() {
    const keys = [];
    const whiteWidth = 100 / this._whiteCount();
    const blackWidth = whiteWidth * 0.6;

    let whiteIndex = 0;
    for (let i = 0; i < this.numKeys; i++) {
      const pitch = this.startPitch + i;
      const isBlack = isBlackKey(pitch);
      if (isBlack) {
        const x = (whiteIndex - 0.5) * whiteWidth + whiteWidth * 0.2;
        keys.push(html`
          <div
            class="black-key"
            data-pitch=${pitch}
            style="left:${x}%;width:${blackWidth}%;height:65%"
          >${this.showLabels ? html`<span class="key-label">${keyLabel(pitch, i)}</span>` : ""}</div>
        `);
      } else {
        keys.push(html`
          <div
            class="white-key"
            data-pitch=${pitch}
            style="left:${whiteIndex * whiteWidth}%;width:${whiteWidth}%;height:100%"
          >${this.showLabels ? html`<span class="key-label">${keyLabel(pitch, i)}</span>` : ""}</div>
        `);
        whiteIndex++;
      }
    }

    return html`${keys}`;
  }

  _whiteCount() {
    let count = 0;
    for (let i = 0; i < this.numKeys; i++) {
      if (!isBlackKey(this.startPitch + i)) count++;
    }
    return count;
  }
}

customElements.define("piano-keyboard", PianoKeyboard);
