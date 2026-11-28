import { randomBytes } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { ServiceError } from "@/lib/errors";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const uploadDir = () => path.resolve(/* turbopackIgnore: true */ process.env.UPLOAD_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "uploads"));

const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
export type ImageExt = keyof typeof TYPES;
export const NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

/** Decides the type from the file's own bytes, never from its name or the browser's claim. */
export function sniffImage(b: Buffer): ImageExt | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

/** Stores an image under a random name and returns its public path. SVG and everything else is refused. */
export async function saveImage(data: Buffer, sub = ""): Promise<string> {
  if (data.length === 0) throw new ServiceError(400, "The file is empty");
  if (data.length > MAX_UPLOAD_BYTES) throw new ServiceError(413, "The image is larger than 5 MB");
  const ext = sniffImage(data);
  if (!ext) throw new ServiceError(415, "Only JPG, PNG or WebP images are allowed");
  const name = `${randomBytes(16).toString("hex")}.${ext}`;
  const dir = sub ? path.join(/* turbopackIgnore: true */ uploadDir(), sub) : uploadDir();
  await mkdir(/* turbopackIgnore: true */ dir, { recursive: true });
  await writeFile(/* turbopackIgnore: true */ path.join(dir, name), data, { flag: "wx" });
  return sub ? name : `/uploads/${name}`;
}

export async function readImage(name: string, sub = ""): Promise<{ data: Buffer; type: string } | null> {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  try {
    const file = path.join(/* turbopackIgnore: true */ uploadDir(), sub, name);
    return { data: await readFile(/* turbopackIgnore: true */ file), type: TYPES[m[1] as ImageExt] };
  } catch {
    return null;
  }
}
