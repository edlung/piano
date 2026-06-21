/**
 * `<practice-stats>` — Live practice statistics display.
 *
 * @element practice-stats
 *
 * @attr {number} hits   — correct notes
 * @attr {number} misses — missed notes
 * @attr {number} extras — extra notes
 * @attr {number} accuracy — accuracy percentage (0–100)
 */
import { LitElement, html, css } from "lit";

export class PracticeStats extends LitElement {
  static get properties() {
    return {
      hits: { type: Number },
      misses: { type: Number },
      extras: { type: Number },
      accuracy: { type: Number },
    };
  }

  static get styles() {
    return css`
      :host { display: block; }
      dl { margin: 0; }
      .stats-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px 12px;
      }
      .stat-item { display: flex; justify-content: space-between; }
      dt { color: var(--text-muted, #888); font-size: 0.85em; }
      dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
      .accuracy-bar {
        margin-top: 6px;
        height: 6px;
        background: #333;
        border-radius: 3px;
        overflow: hidden;
      }
      .accuracy-fill {
        height: 100%;
        border-radius: 3px;
        transition: width 0.2s, background-color 0.2s;
      }
    `;
  }

  constructor() {
    super();
    this.hits = 0;
    this.misses = 0;
    this.extras = 0;
    this.accuracy = 0;
  }

  _accuracyColor(pct) {
    if (pct >= 90) return "#4caf50";
    if (pct >= 70) return "#ff9800";
    if (pct > 0) return "#f44336";
    return "#888";
  }

  render() {
    const pct = Math.round(Math.max(0, Math.min(100, this.accuracy)));
    return html`
      <div class="stats-grid">
        <div class="stat-item"><dt>Правильно</dt><dd>${this.hits}</dd></div>
        <div class="stat-item"><dt>Пропущено</dt><dd>${this.misses}</dd></div>
        <div class="stat-item"><dt>Лишние</dt><dd>${this.extras}</dd></div>
        <div class="stat-item"><dt>Точность</dt><dd>${pct}%</dd></div>
      </div>
      <div class="accuracy-bar">
        <div class="accuracy-fill" style="width:${pct}%;background-color:${this._accuracyColor(pct)}"></div>
      </div>
    `;
  }
}

customElements.define("practice-stats", PracticeStats);
