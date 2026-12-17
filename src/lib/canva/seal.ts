// Small crypto helpers for the Canva connection. Pure Node crypto, no I/O, so
// they are unit-tested directly.
//
// * Tokens are stored encrypted (AES-256-GCM). The key is derived from the
//   Canva client secret, so there is no extra setting to manage. If the
//   secret is regenerated, old tokens simply stop decrypting and people
//   connect Canva again.
// * Import "tickets" carry the details of one export between the browser and
//   the server. They are signed (HMAC) so the browser can't change which
//   design, page or graphic an export is applied to.
// * PKCE verifier/challenge for the OAuth sign-in.

import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

function key(secret: string, purpose: "tokens" | "tickets"): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "vistrel-canva", purpose, 32));
}

export function encrypt(secret: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, "tokens"), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}

/** Returns null when the value was sealed with another secret or was tampered with. */
export function decrypt(secret: string, sealed: string): string | null {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(secret, "tokens"), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function sign<T extends object>(secret: string, payload: T): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", key(secret, "tickets")).update(body).digest("base64url");
  return `${body}.${mac}`;
}

/** Returns the payload if the signature is good and `exp` (ms) hasn't passed. */
export function verify<T extends { exp: number }>(secret: string, token: string, now = Date.now()): T | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", key(secret, "tickets")).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    return typeof payload.exp === "number" && payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(64).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function randomState(): string {
  return randomBytes(24).toString("base64url");
}

/** Short-lived cookie holding the OAuth state and PKCE verifier during "Connect Canva". */
export const OAUTH_COOKIE = "vistrel_canva_oauth";
