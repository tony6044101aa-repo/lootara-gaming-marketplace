/**
 * Client-side logo processing: trim uniform/transparent borders and
 * center-crop to a square, so the store logo fills its (square) profile
 * box centered, instead of showing the whole uncropped image with margins.
 */

export type PixelBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type SquareCrop = {
  sx: number;
  sy: number;
  side: number;
};

/** Largest centered square inside the content bounds. */
export function computeCenteredSquareCrop(
  width: number,
  height: number,
  bounds: PixelBounds | null,
): SquareCrop {
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const box =
    bounds &&
    bounds.maxX >= bounds.minX &&
    bounds.maxY >= bounds.minY &&
    bounds.maxX < safeWidth &&
    bounds.maxY < safeHeight &&
    bounds.minX >= 0 &&
    bounds.minY >= 0
      ? bounds
      : { minX: 0, minY: 0, maxX: safeWidth - 1, maxY: safeHeight - 1 };

  const boxW = box.maxX - box.minX + 1;
  const boxH = box.maxY - box.minY + 1;
  const side = Math.max(1, Math.min(boxW, boxH));
  const centerX = box.minX + boxW / 2;
  const centerY = box.minY + boxH / 2;

  return {
    sx: Math.round(Math.max(0, Math.min(centerX - side / 2, safeWidth - side))),
    sy: Math.round(Math.max(0, Math.min(centerY - side / 2, safeHeight - side))),
    side,
  };
}

function findContentBounds(imageData: ImageData): PixelBounds | null {
  const { width, height, data } = imageData;
  const cornerAt = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 255] as const;
  };
  const corners = [
    cornerAt(0, 0),
    cornerAt(width - 1, 0),
    cornerAt(0, height - 1),
    cornerAt(width - 1, height - 1),
  ];
  const bg = [0, 1, 2].map(
    (c) => Math.round(corners.reduce((sum, px) => sum + (px[c] ?? 0), 0) / corners.length) || 0,
  );

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3] ?? 255;
      const isBackground =
        alpha < 8 ||
        (Math.abs((data[i] ?? 0) - (bg[0] ?? 0)) <= 24 &&
          Math.abs((data[i + 1] ?? 0) - (bg[1] ?? 0)) <= 24 &&
          Math.abs((data[i + 2] ?? 0) - (bg[2] ?? 0)) <= 24);
      if (!isBackground) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY };
}

const MAX_LOGO_SIDE = 1024;

/**
 * Returns a square, border-trimmed PNG version of the given logo image.
 * Falls back to the original file for GIFs or if anything goes wrong.
 */
export async function processLogoFile(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();

    const sourceW = img.naturalWidth || img.width;
    const sourceH = img.naturalHeight || img.height;
    if (!sourceW || !sourceH) return file;

    const scale = Math.min(1, MAX_LOGO_SIDE / Math.max(sourceW, sourceH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceW * scale));
    canvas.height = Math.max(1, Math.round(sourceH * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const bounds = findContentBounds(ctx.getImageData(0, 0, canvas.width, canvas.height));
    const crop = computeCenteredSquareCrop(canvas.width, canvas.height, bounds);

    const output = document.createElement("canvas");
    output.width = crop.side;
    output.height = crop.side;
    const outCtx = output.getContext("2d");
    if (!outCtx) return file;
    outCtx.drawImage(canvas, crop.sx, crop.sy, crop.side, crop.side, 0, 0, crop.side, crop.side);

    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, "image/png"));
    if (!blob) return file;
    return new File([blob], "logo.png", { type: "image/png" });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
