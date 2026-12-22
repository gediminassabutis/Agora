/** Gini coefficient of non-negative values (negatives are clamped to 0). */
export function gini(values: readonly number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = values.map((v) => Math.max(0, v)).sort((a, b) => a - b);
  let cum = 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    cum += sorted[i];
    weighted += (i + 1) * sorted[i];
  }
  if (cum === 0) return 0;
  return (2 * weighted) / (n * cum) - (n + 1) / n;
}

/** Lorenz curve points (population share, value share), `points` + 1 entries. */
export function lorenz(values: readonly number[], points = 50): Array<[number, number]> {
  const sorted = values.map((v) => Math.max(0, v)).sort((a, b) => a - b);
  const total = sorted.reduce((s, v) => s + v, 0) || 1;
  const out: Array<[number, number]> = [[0, 0]];
  let cum = 0;
  let idx = 0;
  for (let p = 1; p <= points; p++) {
    const upto = Math.round((p / points) * sorted.length);
    while (idx < upto) cum += sorted[idx++];
    out.push([p / points, cum / total]);
  }
  return out;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Share of the total held by the top `fraction` of values. */
export function topShare(values: readonly number[], fraction: number): number {
  const sorted = values.map((v) => Math.max(0, v)).sort((a, b) => b - a);
  const total = sorted.reduce((s, v) => s + v, 0);
  if (total === 0) return 0;
  const k = Math.max(1, Math.round(sorted.length * fraction));
  let s = 0;
  for (let i = 0; i < k; i++) s += sorted[i];
  return s / total;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
