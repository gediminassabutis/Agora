import { describe, expect, it } from "vitest";
import { gini, lorenz, topShare } from "../src/sim/stats.ts";

describe("inequality statistics", () => {
  it("gini is 0 for perfect equality", () => {
    expect(gini([5, 5, 5, 5])).toBeCloseTo(0);
  });

  it("gini is (n-1)/n when one household owns everything", () => {
    expect(gini([0, 0, 0, 10])).toBeCloseTo(0.75);
  });

  it("lorenz curve runs from (0,0) to (1,1)", () => {
    const curve = lorenz([1, 2, 3, 4, 10], 10);
    expect(curve[0]).toEqual([0, 0]);
    expect(curve[curve.length - 1][0]).toBeCloseTo(1);
    expect(curve[curve.length - 1][1]).toBeCloseTo(1);
  });

  it("top share picks the richest", () => {
    expect(topShare([1, 1, 1, 1, 1, 1, 1, 1, 1, 91], 0.1)).toBeCloseTo(0.91);
  });
});
