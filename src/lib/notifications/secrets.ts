import { createCipheriv, createDecipheriv, randomBytes, createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

/**
 * Credentials the Owner types into the admin screen are encrypted (AES-256-GCM) before they reach the database.
 * The key comes from SECRETS_KEY in the environment; if that is not set, a random key file is created once next
 * to the uploads (data/secrets.key). Keep that key in your backups, separately from database backups.
 */
function key(): Buffer {
  if (process.env.SECRETS_KEY) return createHash("sha256").update(process.env.SECRETS_KEY).digest();
  const file = path.resolve(/* turbopackIgnore: true */ process.env.SECRETS_KEY_FILE || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "secrets.key"));
  if (!existsSync(/* turbopackIgnore: true */ file)) {
    mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
    writeFileSync(/* turbopackIgnore: true */ file, randomBytes(32).toString("base64"), { mode: 0o600, flag: "wx" });
  }
  return createHash("sha256").update(readFileSync(/* turbopackIgnore: true */ file, "utf8").trim()).digest();
}

export type Sealed = { v: 1; iv: string; tag: string; data: string };

export function seal(obj: Record<string, string>): Sealed {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}

export function open(s: Sealed | null | undefined): Record<string, string> {
  if (!s) return {};
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(s.iv, "base64"));
    d.setAuthTag(Buffer.from(s.tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, "base64")), d.final()]).toString("utf8"));
  } catch {
    return {}; // wrong key or damaged data: treated as "not set" so the Owner can enter the values again
  }
}
