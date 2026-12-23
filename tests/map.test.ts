import { describe, expect, it } from "vitest";
import { MAX_COUNTRIES } from "../src/sim/countries.ts";
import { mapLayout } from "../src/ui/worldView.ts";

describe("trade map on a phone", () => {
  // Largest circle, and the room a name, a note and a union take above or below it.
  const radius = 46;
  const label = 57;
  for (let n = 2; n <= MAX_COUNTRIES; n++) {
    it(`fits ${n} countries without overlap`, () => {
      const { width, height, spots } = mapLayout(n, true);
      expect(spots).toHaveLength(n);
      for (const { x, y } of spots) {
        expect(x - radius).toBeGreaterThanOrEqual(0);
        expect(x + radius).toBeLessThanOrEqual(width);
        expect(y - radius - label).toBeGreaterThanOrEqual(0);
        expect(y + radius + label).toBeLessThanOrEqual(height);
      }
      for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * radius);
    });
  }
});
