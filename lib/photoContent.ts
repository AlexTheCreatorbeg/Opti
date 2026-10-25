import "server-only";
import { pageImages } from "./notion";

type ImgType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
export type UserContent =
  | string
  | ({ type: "image"; source: { type: "base64"; media_type: ImgType; data: string } } | { type: "text"; text: string })[];

// Builds a Claude user message: photos attached in the browser, then photos on
// the given Notion pages, then the prompt.
export async function photoContent(prompt: string, images: unknown, pagePhotos: unknown): Promise<UserContent> {
  const pics = (Array.isArray(images) ? images : [])
    .filter((i): i is { data: string; mediaType: "image/jpeg" } => !!i && typeof i.data === "string" && i.mediaType === "image/jpeg")
    .slice(0, 6) as { data: string; mediaType: string }[];
  if (Array.isArray(pagePhotos) && process.env.NOTION_TOKEN) {
    for (const id of pagePhotos.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{32,36}$/i.test(x)).slice(0, 6)) {
      if (pics.length >= 8) break;
      pics.push(...(await pageImages(id, 8 - pics.length).catch(() => [])));
    }
  }
  if (!pics.length) return prompt;
  return [
    ...pics.map((p) => ({ type: "image" as const, source: { type: "base64" as const, media_type: p.mediaType as ImgType, data: p.data } })),
    { type: "text" as const, text: prompt },
  ];
}
