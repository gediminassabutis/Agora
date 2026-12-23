/**
 * Minimal canvas charts with a hover layer. One y-axis per chart, always.
 * Colours come from CSS custom properties so light/dark themes swap cleanly.
 */

export interface Series {
  label: string;
  /** CSS variable name, e.g. "--series-1". */
  color: string;
  values: number[];
  dashed?: boolean;
}

export interface LineChartOptions {
  format: (v: number) => string;
  /** Format for hover values (defaults to `format`). */
  tipFormat?: (v: number) => string;
  /** Labels for the x positions (e.g. "Y3 M4"). */
  xLabel: (i: number) => string;
  /** Force zero into the y-range. */
  includeZero?: boolean;
  /** Draw the chart's legend under the title (for 2+ series). */
  legend?: HTMLElement | null;
  /** Name each line at its right-hand end as well, so colour isn't the only clue. */
  endLabels?: boolean;
}

function cssVar(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || "#888";
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let k = 0; start + k * step <= end + step * 1e-9; k++) ticks.push(Number((start + k * step).toPrecision(12)));
  return ticks;
}

function setupCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(10, rect.width);
  const h = Math.max(10, rect.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/**
 * Follow the mouse, or a finger: a tap or a sideways drag reads the chart, and
 * the values stay up after the finger lifts, until the next tap elsewhere or scroll.
 */
function trackPointer(canvas: HTMLCanvasElement, move: (e: PointerEvent) => void, clear: () => void): void {
  let shown = false;
  const show = (e: PointerEvent) => {
    shown = true;
    move(e);
  };
  const hide = () => {
    if (shown) clear();
    shown = false;
  };
  const elsewhere = (e: Event) => {
    // Charts in a closed panel are thrown away: stop listening for them.
    if (!canvas.isConnected) {
      document.removeEventListener("pointerdown", elsewhere);
      window.removeEventListener("scroll", elsewhere, true);
    } else if (e.type === "scroll" || e.target !== canvas) hide();
  };
  canvas.addEventListener("pointerdown", show);
  canvas.addEventListener("pointermove", show);
  canvas.addEventListener("pointercancel", hide);
  canvas.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") hide();
  });
  document.addEventListener("pointerdown", elsewhere);
  window.addEventListener("scroll", elsewhere, { passive: true, capture: true });
}

const PAD = { left: 52, right: 12, top: 10, bottom: 22 };
const END_LABEL_WIDTH = 58;

export class LineChart {
  private series: Series[] = [];
  private hoverIndex: number | null = null;
  private tooltip: HTMLDivElement;
  private readonly right: number;

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: LineChartOptions,
  ) {
    this.right = opts.endLabels ? END_LABEL_WIDTH : PAD.right;
    this.tooltip = document.createElement("div");
    this.tooltip.className = "tooltip";
    canvas.parentElement!.appendChild(this.tooltip);
    trackPointer(
      canvas,
      (e) => this.onMove(e),
      () => {
        this.hoverIndex = null;
        this.tooltip.style.display = "none";
        this.draw();
      },
    );
  }

  setData(series: Series[]): void {
    const labels = (list: Series[]) => list.map((s) => s.label).join("|");
    const changed = labels(this.series) !== labels(series);
    this.series = series;
    if (changed && this.opts.legend) {
      this.opts.legend.innerHTML = series
        .map(
          (s) =>
            `<span class="legend-item"><span class="swatch${s.dashed ? " dashed" : ""}" style="--c: var(${s.color})"></span>${s.label}</span>`,
        )
        .join("");
    }
    this.draw();
  }

  private bounds(): { min: number; max: number; n: number } {
    let min = Infinity;
    let max = -Infinity;
    let n = 0;
    for (const s of this.series) {
      n = Math.max(n, s.values.length);
      for (const v of s.values) {
        if (!Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (this.opts.includeZero) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    if (!Number.isFinite(min)) {
      min = 0;
      max = 1;
    }
    return { min, max, n };
  }

  draw(): void {
    if (this.canvas.clientWidth === 0) return; // on a tab that isn't showing
    const { ctx, w, h } = setupCanvas(this.canvas);
    const { min, max, n } = this.bounds();
    const ticks = niceTicks(min, max);
    const yMin = ticks[0];
    const yMax = ticks[ticks.length - 1];
    const plotW = w - PAD.left - this.right;
    const plotH = h - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
    const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

    const grid = cssVar(this.canvas, "--grid");
    const text2 = cssVar(this.canvas, "--text-secondary");
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.lineWidth = 1;
    for (const t of ticks) {
      const yy = Math.round(y(t)) + 0.5;
      ctx.strokeStyle = t === 0 ? text2 : grid;
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(w - this.right, yy);
      ctx.stroke();
      ctx.fillStyle = text2;
      ctx.fillText(this.opts.format(t), PAD.left - 6, yy);
    }
    // X labels: first, middle, last.
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (n > 1) {
      for (const i of [0, Math.floor((n - 1) / 2), n - 1]) {
        ctx.fillText(this.opts.xLabel(i), Math.min(Math.max(x(i), PAD.left + 20), w - this.right - 20), h - PAD.bottom + 6);
      }
    }

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const s of this.series) {
      ctx.strokeStyle = cssVar(this.canvas, s.color);
      ctx.lineWidth = 2;
      ctx.setLineDash(s.dashed ? [5, 4] : []);
      ctx.beginPath();
      let started = false;
      s.values.forEach((v, i) => {
        if (!Number.isFinite(v)) return;
        if (!started) ctx.moveTo(x(i), y(v));
        else ctx.lineTo(x(i), y(v));
        started = true;
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (this.opts.endLabels && n > 0) this.drawEndLabels(ctx, w - this.right + 6, y, PAD.top + plotH, text2);

    if (this.hoverIndex !== null && this.hoverIndex < n) {
      const i = this.hoverIndex;
      const xx = Math.round(x(i)) + 0.5;
      ctx.strokeStyle = text2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xx, PAD.top);
      ctx.lineTo(xx, PAD.top + plotH);
      ctx.stroke();
      const surface = cssVar(this.canvas, "--surface-1");
      for (const s of this.series) {
        const v = s.values[i];
        if (!Number.isFinite(v)) continue;
        ctx.beginPath();
        ctx.arc(x(i), y(v), 4, 0, Math.PI * 2);
        ctx.fillStyle = cssVar(this.canvas, s.color);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = surface;
        ctx.stroke();
      }
    }
  }

  /** Line names at the right-hand end, nudged apart where lines finish close together. */
  private drawEndLabels(ctx: CanvasRenderingContext2D, x: number, y: (v: number) => number, bottom: number, color: string): void {
    const gap = 13;
    const labels = this.series
      .map((s) => ({ text: s.label, y: y(s.values[s.values.length - 1]) }))
      .filter((l) => Number.isFinite(l.y))
      .sort((a, b) => a.y - b.y);
    for (let k = 1; k < labels.length; k++) labels[k].y = Math.max(labels[k].y, labels[k - 1].y + gap);
    let floor = bottom;
    for (let k = labels.length - 1; k >= 0; k--) {
      labels[k].y = Math.min(labels[k].y, floor);
      floor = labels[k].y - gap;
    }
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const l of labels) ctx.fillText(l.text, x, l.y);
  }

  private onMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const { n } = this.bounds();
    if (n === 0) return;
    const plotW = rect.width - PAD.left - this.right;
    const rel = (e.clientX - rect.left - PAD.left) / plotW;
    const i = Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1))));
    this.hoverIndex = i;
    const rows = this.series
      .map(
        (s) =>
          `<div class="tt-row"><span class="swatch${s.dashed ? " dashed" : ""}" style="--c: var(${s.color})"></span>${s.label}<b>${(this.opts.tipFormat ?? this.opts.format)(s.values[i])}</b></div>`,
      )
      .join("");
    this.tooltip.innerHTML = `<div class="tt-title">${this.opts.xLabel(i)}</div>${rows}`;
    this.tooltip.style.display = "block";
    const left = e.clientX - rect.left;
    const flip = left > rect.width / 2;
    this.tooltip.style.left = flip ? "" : `${left + 12}px`;
    this.tooltip.style.right = flip ? `${rect.width - left + 12}px` : "";
    this.tooltip.style.top = `8px`;
    this.draw();
  }
}

/** Vertical bars for a distribution (e.g. household wealth). */
export class Histogram {
  private bins: Array<{ from: number; to: number; count: number }> = [];
  private hover: number | null = null;
  private tooltip: HTMLDivElement;

  constructor(
    private canvas: HTMLCanvasElement,
    private format: (v: number) => string,
    private unit: string,
  ) {
    this.tooltip = document.createElement("div");
    this.tooltip.className = "tooltip";
    canvas.parentElement!.appendChild(this.tooltip);
    trackPointer(
      canvas,
      (e) => this.onMove(e),
      () => {
        this.hover = null;
        this.tooltip.style.display = "none";
        this.draw();
      },
    );
  }

  setValues(values: number[], binCount = 24): void {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (sorted.length === 0) return;
    // Cap the range at the 97th percentile so a few fortunes don't flatten the picture.
    const lo = Math.min(0, sorted[0]);
    const hi = sorted[Math.floor(sorted.length * 0.97)] || 1;
    const width = (hi - lo) / binCount || 1;
    this.bins = Array.from({ length: binCount }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width, count: 0 }));
    for (const v of sorted) {
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor((v - lo) / width)));
      this.bins[idx].count++;
    }
    this.draw();
  }

  draw(): void {
    if (this.canvas.clientWidth === 0) return; // on a tab that isn't showing
    const { ctx, w, h } = setupCanvas(this.canvas);
    if (this.bins.length === 0) return;
    const maxCount = Math.max(...this.bins.map((b) => b.count), 1);
    const ticks = niceTicks(0, maxCount, 3);
    const yMax = ticks[ticks.length - 1];
    const plotW = w - PAD.left - PAD.right;
    const plotH = h - PAD.top - PAD.bottom;
    const text2 = cssVar(this.canvas, "--text-secondary");
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of ticks) {
      const yy = Math.round(PAD.top + plotH - (t / yMax) * plotH) + 0.5;
      ctx.strokeStyle = t === 0 ? text2 : cssVar(this.canvas, "--grid");
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(w - PAD.right, yy);
      ctx.stroke();
      ctx.fillStyle = text2;
      ctx.fillText(String(t), PAD.left - 6, yy);
    }
    const bw = plotW / this.bins.length;
    const color = cssVar(this.canvas, "--series-1");
    this.bins.forEach((b, i) => {
      const bh = (b.count / yMax) * plotH;
      const x0 = PAD.left + i * bw + 1;
      const width = Math.max(1, bw - 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = this.hover === null || this.hover === i ? 1 : 0.55;
      ctx.beginPath();
      const r = Math.min(4, width / 2, bh);
      ctx.roundRect(x0, PAD.top + plotH - bh, width, bh, [r, r, 0, 0]);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = text2;
    const last = this.bins[this.bins.length - 1];
    ctx.fillText(this.format(this.bins[0].from), PAD.left + 10, h - PAD.bottom + 6);
    ctx.fillText(this.format(last.to) + "+", w - PAD.right - 18, h - PAD.bottom + 6);
  }

  private onMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const plotW = rect.width - PAD.left - PAD.right;
    const i = Math.floor(((e.clientX - rect.left - PAD.left) / plotW) * this.bins.length);
    if (i < 0 || i >= this.bins.length) return;
    this.hover = i;
    const b = this.bins[i];
    this.tooltip.innerHTML = `<div class="tt-title">${this.format(b.from)} – ${this.format(b.to)}</div><div class="tt-row">${b.count} ${this.unit}</div>`;
    this.tooltip.style.display = "block";
    const left = e.clientX - rect.left;
    const flip = left > rect.width / 2;
    this.tooltip.style.left = flip ? "" : `${left + 12}px`;
    this.tooltip.style.right = flip ? `${rect.width - left + 12}px` : "";
    this.tooltip.style.top = "8px";
    this.draw();
  }
}

/** Scatter of points, one colour, with hover. */
export class Scatter {
  private points: Array<{ x: number; y: number; label: string }> = [];
  private hover: number | null = null;
  private tooltip: HTMLDivElement;
  /** Called with the index of a clicked point. Set it to make points clickable. */
  onSelect: ((index: number) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private fx: (v: number) => string,
    private fy: (v: number) => string,
    private xName: string,
    private yName: string,
  ) {
    this.tooltip = document.createElement("div");
    this.tooltip.className = "tooltip";
    canvas.parentElement!.appendChild(this.tooltip);
    trackPointer(
      canvas,
      (e) => this.onMove(e),
      () => {
        this.hover = null;
        this.tooltip.style.display = "none";
        this.draw();
      },
    );
    canvas.addEventListener("click", (e) => {
      const i = this.nearest(e);
      if (i !== null && this.onSelect) this.onSelect(i);
    });
  }

  private nearest(e: PointerEvent | MouseEvent): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const { x, y } = this.scales(rect.width, rect.height);
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: number | null = null;
    // Fingers are less exact than a mouse.
    let bestD = (e as PointerEvent).pointerType === "touch" ? 28 * 28 : 14 * 14;
    this.points.forEach((p, i) => {
      const d = (x(p.x) - mx) ** 2 + (y(p.y) - my) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  setPoints(points: Array<{ x: number; y: number; label: string }>): void {
    this.points = points;
    this.draw();
  }

  private scales(w: number, h: number) {
    const xs = this.points.map((p) => p.x);
    const ys = this.points.map((p) => p.y);
    const xt = niceTicks(0, Math.max(1, ...xs), 4);
    const yt = niceTicks(Math.min(...ys), Math.max(...ys), 4);
    const plotW = w - PAD.left - PAD.right;
    const plotH = h - PAD.top - PAD.bottom;
    const x = (v: number) => PAD.left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * plotW;
    const y = (v: number) => PAD.top + plotH - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * plotH;
    return { xt, yt, x, y };
  }

  draw(): void {
    if (this.canvas.clientWidth === 0) return; // on a tab that isn't showing
    const { ctx, w, h } = setupCanvas(this.canvas);
    if (this.points.length === 0) return;
    const { xt, yt, x, y } = this.scales(w, h);
    const text2 = cssVar(this.canvas, "--text-secondary");
    const grid = cssVar(this.canvas, "--grid");
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of yt) {
      const yy = Math.round(y(t)) + 0.5;
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(w - PAD.right, yy);
      ctx.stroke();
      ctx.fillStyle = text2;
      ctx.fillText(this.fy(t), PAD.left - 6, yy);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const t of xt) ctx.fillText(this.fx(t), x(t), h - PAD.bottom + 6);
    const color = cssVar(this.canvas, "--series-2");
    const surface = cssVar(this.canvas, "--surface-1");
    this.points.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(x(p.x), y(p.y), this.hover === i ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = this.hover === null || this.hover === i ? 0.9 : 0.4;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = surface;
      ctx.stroke();
    });
  }

  private onMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const best = this.nearest(e);
    this.canvas.style.cursor = best !== null && this.onSelect ? "pointer" : "";
    this.hover = best;
    if (best === null) {
      this.tooltip.style.display = "none";
    } else {
      const p = this.points[best];
      this.tooltip.innerHTML = `<div class="tt-title">${p.label}</div><div class="tt-row">${this.xName}<b>${this.fx(p.x)}</b></div><div class="tt-row">${this.yName}<b>${this.fy(p.y)}</b></div>`;
      this.tooltip.style.display = "block";
      const flip = mx > rect.width / 2;
      this.tooltip.style.left = flip ? "" : `${mx + 12}px`;
      this.tooltip.style.right = flip ? `${rect.width - mx + 12}px` : "";
      this.tooltip.style.top = "8px";
    }
    this.draw();
  }
}
