import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Encrypts learners' own API keys before they are written to the database (AES-256-GCM).
 * The master secret comes from APP_SECRET (required on Vercel); without it, one is generated once and kept in
 * data/secret.key (outside the database and git). Losing the secret only means learners have to paste their keys again.
 */
let cached: Buffer | null = null;
function master(): Buffer {
  if (cached) return cached;
  let secret = process.env.APP_SECRET;
  // Serverless hosts have no lasting disk, so a generated key would change on every start and lock everyone out.
  if (!secret && process.env.VERCEL) throw new Error("APP_SECRET is not set. Add it in the Vercel project's environment variables.");
  if (!secret) {
    const file = path.join(process.cwd(), "data", "secret.key");
    if (existsSync(file)) secret = readFileSync(file, "utf8").trim();
    else {
      secret = randomBytes(32).toString("hex");
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, secret, { mode: 0o600 });
    }
  }
  cached = createHash("sha256").update(secret).digest();
  return cached;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

/** Returns null when the value cannot be decrypted (for example after the master secret changed). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  try {
    const [v, iv, tag, body] = stored.split(".");
    if (v !== "v1") return null;
    const decipher = createDecipheriv("aes-256-gcm", master(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
