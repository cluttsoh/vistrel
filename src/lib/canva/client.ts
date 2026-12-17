import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Mp4Format, PngFormat } from "./plan";
import { decrypt, encrypt } from "./seal";

// Canva Connect API (https://www.canva.dev/docs/connect/). Each person signs
// in to their own Canva account (OAuth with PKCE); we only ask to read design
// details and export designs. Tokens never reach the browser.

const AUTHORIZE_URL = "https://www.canva.com/api/oauth/authorize";
const API = "https://api.canva.com/rest/v1";
export const SCOPES = ["design:meta:read", "design:content:read", "profile:read"];

export interface CanvaConfig {
  clientId: string;
  clientSecret: string;
}

/** Null until CANVA_CLIENT_ID and CANVA_CLIENT_SECRET are set: the feature explains itself instead. */
export function canvaConfig(): CanvaConfig | null {
  const clientId = process.env.CANVA_CLIENT_ID?.trim();
  const clientSecret = process.env.CANVA_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** For staff only: which Canva settings this deployment can't see (names, never values). */
export function missingCanvaSettings(): string[] {
  return ["CANVA_CLIENT_ID", "CANVA_CLIENT_SECRET"].filter((k) => !process.env[k]?.trim());
}

/** Must match a Redirect URL saved in the Canva integration exactly. */
export function redirectUri(origin: string): string {
  const fixed = process.env.CANVA_REDIRECT_URL?.trim();
  if (fixed) return fixed;
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  return `${site || origin}/api/canva/callback`;
}

export function authorizeUrl(cfg: CanvaConfig, opts: { challenge: string; state: string; redirect: string }): string {
  const q = new URLSearchParams({
    code_challenge: opts.challenge,
    code_challenge_method: "s256",
    scope: SCOPES.join(" "),
    response_type: "code",
    client_id: cfg.clientId,
    state: opts.state,
    redirect_uri: opts.redirect,
  });
  return `${AUTHORIZE_URL}?${q}`;
}

export class CanvaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
  /** The person's Canva sign-in is gone or was revoked: they need to connect again. */
  get needsReconnect() {
    return this.status === 401 || this.code === "invalid_grant" || this.code === "reconnect";
  }
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string;
}

async function tokenRequest(cfg: CanvaConfig, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string; code?: string; message?: string };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    throw new CanvaError(json.message ?? "Canva didn't accept the sign-in.", res.status, json.error ?? json.code ?? "invalid_grant");
  }
  return json as TokenResponse;
}

async function api<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { code?: string; message?: string };
  if (!res.ok) {
    const message =
      res.status === 429
        ? "Canva is busy. Please wait a minute and try again."
        : res.status === 404
          ? "That design isn't in your Canva account anymore, or you no longer have access to it."
          : (json.message ?? "Canva didn't answer as expected.");
    throw new CanvaError(message, res.status, json.code);
  }
  return json;
}

// ---------------------------------------------------------------------------
// Stored connections (service role only; tokens encrypted)
// ---------------------------------------------------------------------------

export interface Connection {
  displayName: string | null;
  connectedAt: string;
}

async function save(cfg: CanvaConfig, userId: string, t: TokenResponse, profile?: { id: string | null; name: string | null }) {
  const row = {
    user_id: userId,
    access_token: encrypt(cfg.clientSecret, t.access_token),
    refresh_token: encrypt(cfg.clientSecret, t.refresh_token),
    expires_at: new Date(Date.now() + Math.max(60, t.expires_in - 120) * 1000).toISOString(),
    scopes: t.scope ?? SCOPES.join(" "),
    updated_at: new Date().toISOString(),
    ...(profile ? { canva_user_id: profile.id, display_name: profile.name } : {}),
  };
  const { error } = await createAdminClient().from("canva_connections").upsert(row, { onConflict: "user_id" });
  if (error) throw new Error("Couldn't save the Canva connection. Has the Canva database update been applied?");
}

/** Finishes the sign-in: trades the code for tokens and stores them. */
export async function connect(cfg: CanvaConfig, userId: string, code: string, verifier: string, redirect: string) {
  const t = await tokenRequest(cfg, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect });
  let profile = { id: null as string | null, name: null as string | null };
  try {
    const p = await api<{ profile?: { display_name?: string } }>(t.access_token, "/users/me/profile");
    const me = await api<{ team_user?: { user_id?: string } }>(t.access_token, "/users/me").catch(() => ({}) as { team_user?: { user_id?: string } });
    profile = { id: me.team_user?.user_id ?? null, name: p.profile?.display_name ?? null };
  } catch {
    // The name is only for display.
  }
  await save(cfg, userId, t, profile);
}

export async function getConnection(userId: string): Promise<Connection | null> {
  const { data, error } = await createAdminClient()
    .from("canva_connections")
    .select("display_name, created_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return { displayName: (data.display_name as string | null) ?? null, connectedAt: data.created_at as string };
}

/**
 * A working access token for this person, refreshing it when it is about to
 * expire. Canva refresh tokens are single-use, so the new pair is saved
 * straight away. Throws CanvaError (needsReconnect) when the sign-in is gone.
 */
export async function accessToken(cfg: CanvaConfig, userId: string): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin.from("canva_connections").select("access_token, refresh_token, expires_at").eq("user_id", userId).maybeSingle();
  if (!data) throw new CanvaError("Connect your Canva account first.", 401, "reconnect");
  if (new Date(data.expires_at as string).getTime() > Date.now()) {
    const token = decrypt(cfg.clientSecret, data.access_token as string);
    if (token) return token;
  }
  const refresh = decrypt(cfg.clientSecret, data.refresh_token as string);
  if (!refresh) {
    await admin.from("canva_connections").delete().eq("user_id", userId);
    throw new CanvaError("Please connect your Canva account again.", 401, "reconnect");
  }
  try {
    const t = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: refresh });
    await save(cfg, userId, t);
    return t.access_token;
  } catch (err) {
    if (err instanceof CanvaError && (err.status === 400 || err.status === 401)) {
      // Canva refresh tokens work once. If another request (the importer polls
      // while the page loads) refreshed at the same moment, its new token is
      // saved already: use it rather than forgetting the connection.
      const { data: now } = await admin.from("canva_connections").select("access_token, refresh_token, expires_at").eq("user_id", userId).maybeSingle();
      if (now && now.refresh_token !== data.refresh_token && new Date(now.expires_at as string).getTime() > Date.now()) {
        const token = decrypt(cfg.clientSecret, now.access_token as string);
        if (token) return token;
      }
      await admin.from("canva_connections").delete().eq("user_id", userId).eq("refresh_token", data.refresh_token as string);
      throw new CanvaError("Your Canva sign-in has expired. Please connect Canva again.", 401, "reconnect");
    }
    throw err;
  }
}

/** Forgets the connection here and asks Canva to revoke it. */
export async function disconnect(cfg: CanvaConfig, userId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("canva_connections").select("refresh_token").eq("user_id", userId).maybeSingle();
  await admin.from("canva_connections").delete().eq("user_id", userId);
  const refresh = data ? decrypt(cfg.clientSecret, data.refresh_token as string) : null;
  if (refresh) {
    await fetch(`${API}/oauth/revoke`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ token: refresh }),
      cache: "no-store",
    }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Designs and exports
// ---------------------------------------------------------------------------

export interface CanvaDesign {
  id: string;
  title: string | null;
  updatedAt: number;
  pageCount: number | null;
  thumbnail: { url: string; width: number; height: number } | null;
  editUrl: string | null;
}

interface RawDesign {
  id: string;
  title?: string;
  updated_at?: number;
  page_count?: number;
  thumbnail?: { url: string; width: number; height: number };
  urls?: { edit_url?: string };
}

const toDesign = (d: RawDesign): CanvaDesign => ({
  id: d.id,
  title: d.title ?? null,
  updatedAt: d.updated_at ?? 0,
  pageCount: d.page_count ?? null,
  thumbnail: d.thumbnail ?? null,
  editUrl: d.urls?.edit_url ?? null,
});

export async function listDesigns(token: string, opts: { query?: string; continuation?: string }) {
  const q = new URLSearchParams({ sort_by: opts.query ? "relevance" : "modified_descending", limit: "24" });
  if (opts.query) q.set("query", opts.query.slice(0, 255));
  if (opts.continuation) q.set("continuation", opts.continuation);
  const res = await api<{ items?: RawDesign[]; continuation?: string }>(token, `/designs?${q}`);
  return { designs: (res.items ?? []).map(toDesign), continuation: res.continuation ?? null };
}

export async function getDesign(token: string, id: string): Promise<CanvaDesign> {
  const res = await api<{ design: RawDesign }>(token, `/designs/${encodeURIComponent(id)}`);
  return toDesign(res.design);
}

export interface ExportJob {
  id: string;
  status: "in_progress" | "success" | "failed";
  urls: string[];
  error: string | null;
}

const EXPORT_ERRORS: Record<string, string> = {
  license_required: "This design uses Canva Pro or paid elements the Canva account isn't licensed to export.",
  approval_required: "This design needs approval in Canva before it can be exported.",
};

function toJob(j: { id: string; status: ExportJob["status"]; urls?: string[]; error?: { code?: string; message?: string } }): ExportJob {
  return {
    id: j.id,
    status: j.status,
    urls: j.urls ?? [],
    error: j.error ? (EXPORT_ERRORS[j.error.code ?? ""] ?? j.error.message ?? "Canva couldn't export this design.") : null,
  };
}

export async function startExport(token: string, designId: string, format: PngFormat | Mp4Format): Promise<ExportJob> {
  const res = await api<{ job: Parameters<typeof toJob>[0] }>(token, "/exports", {
    method: "POST",
    body: JSON.stringify({ design_id: designId, format }),
  });
  return toJob(res.job);
}

export async function getExport(token: string, jobId: string): Promise<ExportJob> {
  const res = await api<{ job: Parameters<typeof toJob>[0] }>(token, `/exports/${encodeURIComponent(jobId)}`);
  return toJob(res.job);
}
