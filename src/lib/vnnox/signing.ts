import { createHash, randomBytes } from "node:crypto";

/**
 * NovaCloud Open Platform request signing.
 * Every request carries AppKey, Nonce, CurTime (UTC seconds) and
 * CheckSum = lowercase hex SHA-256 of (AppSecret + Nonce + CurTime).
 */
export interface VnnoxAuthHeaders {
  AppKey: string;
  Nonce: string;
  CurTime: string;
  CheckSum: string;
}

export function checksum(appSecret: string, nonce: string, curTime: string): string {
  return createHash("sha256").update(appSecret + nonce + curTime).digest("hex");
}

export function buildAuthHeaders(
  appKey: string,
  appSecret: string,
  now: Date = new Date(),
  nonce: string = randomBytes(16).toString("hex"),
): VnnoxAuthHeaders {
  const curTime = Math.floor(now.getTime() / 1000).toString();
  return { AppKey: appKey, Nonce: nonce, CurTime: curTime, CheckSum: checksum(appSecret, nonce, curTime) };
}
