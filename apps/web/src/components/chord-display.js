/**
 * `<chord-display>` — Compact chord strip display.
 *
 * @element chord-display
 *
 * @attr {string} key-label — e.g. "C major"
 * @attr {string} chords    — JSON array of chord objects
 */
import { LitElement, html, css } from "lit";

export class ChordDisplay extends LitElement {
  static get properties() {
    return {
      keyLabel: { type: String, attribute: "key-label" },
      chordsJson: { type: String, attribute: "chords" },
      _chords: { state: true },
    };
  }

  static get styles() {
    return css`
      :host { display: block; }
      .chord-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
      }
      .chord-badge {
        padding: 2px 8px;
        border-radius: 4px;
        font-size: 0.8em;
        font-weight: 500;
        background: var(--chord-bg, #2a2a4a);
        color: var(--chord-color, #ccc);
        border: 1px solid #444;
      }
      .chord-badge.low-conf {
        border-color: #f44336;
        opacity: 0.7;
      }
      .key-label {
        font-weight: 600;
        color: var(--text-bright, #e0e0e0);
      }
    `;
  }

  constructor() {
    super();
    this.keyLabel = "-";
    this.chordsJson = "[]";
    this._chords = [];
  }

  willUpdate(changed) {
    if (changed.has("chordsJson")) {
      try {
        this._chords = JSON.parse(this.chordsJson || "[]");
      } catch {
        this._chords = [];
      }
    }
  }

  _chordBadge(c) {
    const conf = c.confidence ?? 1;
    const cls = conf < 0.5 ? "chord-badge low-conf" : "chord-badge";
    const label = `${c.root || "?"}${c.quality === "maj" ? "" : c.quality === "min" ? "m" : c.quality === "dim" ? "°" : ""}`;
    return html`<span class=${cls} title="conf: ${Math.round(conf * 100)}%">${label}</span>`;
  }

  render() {
    return html`
      <span class="key-label">Тональность: ${this.keyLabel}</span>
      <div class="chord-strip">${this._chords.map((c) => this._chordBadge(c))}</div>
    `;
  }
}

customElements.define("chord-display", ChordDisplay);
