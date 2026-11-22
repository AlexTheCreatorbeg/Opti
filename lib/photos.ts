import type { Photo } from "./types";

const MAX_SIDE = 2000;

// Shrinks a phone photo to at most 2000 px on its longest side and re-encodes it
// as JPEG, so it stays well under Claude's 5 MB image limit.
export async function readPhoto(file: File): Promise<Photo> {
  if (!file.type.startsWith("image/")) throw new Error("not_image");
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("unreadable");
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { data: url.slice(url.indexOf(",") + 1), mediaType: "image/jpeg", preview: url };
}

// Cuts the exercise's own figure out of a photo (box as fractions of the photo, see
// BookFigure in lib/mathDiagram.ts), with a little margin so nothing at its edge is lost.
// A JPEG data URL at most 900 px wide or tall, or "" when it can't be read.
export async function cropPhoto(photo: { data: string; mediaType: string }, box: { x: number; y: number; w: number; h: number }): Promise<string> {
  try {
    const blob = await (await fetch(`data:${photo.mediaType};base64,${photo.data}`)).blob();
    const bmp = await createImageBitmap(blob);
    const m = 0.03;
    const x0 = Math.max(0, box.x - m), y0 = Math.max(0, box.y - m);
    const x1 = Math.min(1, box.x + box.w + m), y1 = Math.min(1, box.y + box.h + m);
    const sx = x0 * bmp.width, sy = y0 * bmp.height, sw = (x1 - x0) * bmp.width, sh = (y1 - y0) * bmp.height;
    const scale = Math.min(1, 900 / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return "";
  }
}

export const photoError = (e: unknown) =>
  (e as Error).message === "not_image" ? "That file isn't a photo." : "Couldn't open that photo. Try a JPG or PNG.";
