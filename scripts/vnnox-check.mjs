#!/usr/bin/env node
// Read-only check of VNNOX credentials: one signed GET /v2/player/list.
// Usage: VNNOX_APP_KEY=... VNNOX_APP_SECRET=... npm run vnnox:check
// Never changes anything on the account.
import { createHash, randomBytes } from "node:crypto";

const key = process.env.VNNOX_APP_KEY;
const secret = process.env.VNNOX_APP_SECRET;
const base = (process.env.VNNOX_BASE_URL || "https://open-us.vnnox.com").replace(/\/$/, "");
if (!key || !secret) {
  console.error("Set VNNOX_APP_KEY and VNNOX_APP_SECRET first.");
  process.exit(2);
}
const nonce = randomBytes(16).toString("hex");
const curTime = Math.floor(Date.now() / 1000).toString();
const checkSum = createHash("sha256").update(secret + nonce + curTime).digest("hex");
const res = await fetch(`${base}/v2/player/list?start=0&count=100`, {
  headers: { AppKey: key, Nonce: nonce, CurTime: curTime, CheckSum: checkSum },
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`HTTP ${res.status}`, body.error ?? body);
  process.exit(1);
}
console.log(`Credentials OK (${base}). Players on the account: ${body.total ?? 0}`);
for (const p of body.rows ?? []) {
  console.log(`  ${p.sn}  ${p.playerId}  ${p.name}  ${p.onlineStatus === 1 ? "online" : "offline"}  fw ${p.version}`);
}
