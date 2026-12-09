import { describe, expect, it } from "vitest";

import { computeCenteredSquareCrop } from "@/lib/image-process";

describe("computeCenteredSquareCrop", () => {
  it("center-crops a wide image to a centered square", () => {
    // 640x349 source, content spans almost the whole frame.
    expect(
      computeCenteredSquareCrop(640, 349, { minX: 14, minY: 14, maxX: 626, maxY: 334 }),
    ).toEqual({ sx: 160, sy: 14, side: 321 });
  });

  it("trims margins and centers on the content bounds", () => {
    // Content is a 200x100 block at (100, 50) inside a 400x200 frame.
    expect(
      computeCenteredSquareCrop(400, 200, { minX: 100, minY: 50, maxX: 299, maxY: 149 }),
    ).toEqual({ sx: 150, sy: 50, side: 100 });
  });

  it("center-crops a tall image horizontally", () => {
    expect(computeCenteredSquareCrop(200, 600, null)).toEqual({ sx: 0, sy: 200, side: 200 });
  });

  it("falls back to the full frame for invalid bounds", () => {
    expect(computeCenteredSquareCrop(300, 300, { minX: 10, minY: 10, maxX: 5, maxY: 5 })).toEqual({
      sx: 0,
      sy: 0,
      side: 300,
    });
  });
});
