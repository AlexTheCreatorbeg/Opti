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

export const photoError = (e: unknown) =>
  (e as Error).message === "not_image" ? "That file isn't a photo." : "Couldn't open that photo. Try a JPG or PNG.";
