// Screen health, run by the publish worker every minute (each screen is
// checked about every 5 minutes):
//
//   1. Asks the player platform which players are online (VNNOX
//      /v2/player/current/online-status is a basic call, so this already works
//      on the live account). In mock mode every screen is online unless staff
//      flipped "simulate offline" on the panel page.
//   2. Keeps panels.status / last_seen_at / offline_since current.
//   3. Opens an alert once a screen has been offline for 10 minutes, and
//      closes it when the screen comes back.
//   4. Emails each church's owners and admins (and anyone who opted in) about
//      new outages and recoveries, one email per church per run.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlayerPlatform } from "../vnnox/adapter";
import type { PlayerStatus } from "../vnnox/types";
import { EMAIL_NOT_SET_UP, emailConfigured, escapeHtml, sendEmail, siteUrl, staffAlertEmails, type EmailMessage, type EmailResult } from "./email";

export const CHECK_EVERY_MS = 5 * 60_000;
export const OFFLINE_ALERT_AFTER_MS = 10 * 60_000;

export type PanelStatus = "online" | "offline" | "unknown";

export interface HealthState {
  status: PanelStatus;
  offline_since: string | null;
  last_seen_at: string | null;
}

/** null = we can't ask (no player linked yet). */
export type Observation = { online: boolean; lastSeenAt?: string } | null;

export function nextHealth(prev: HealthState, observed: Observation, now: Date): HealthState {
  if (!observed) return { status: "unknown", offline_since: null, last_seen_at: prev.last_seen_at };
  if (observed.online) return { status: "online", offline_since: null, last_seen_at: now.toISOString() };
  return {
    status: "offline",
    // Prefer the vendor's last-online time when it is older than our first sighting.
    offline_since:
      prev.offline_since ??
      (observed.lastSeenAt && !Number.isNaN(Date.parse(observed.lastSeenAt)) && Date.parse(observed.lastSeenAt) < now.getTime()
        ? new Date(observed.lastSeenAt).toISOString()
        : now.toISOString()),
    last_seen_at: observed.lastSeenAt && !Number.isNaN(Date.parse(observed.lastSeenAt)) ? new Date(observed.lastSeenAt).toISOString() : prev.last_seen_at,
  };
}

export function alertDecision(state: HealthState, hasOpenAlert: boolean, now: Date): "open" | "resolve" | null {
  if (state.status === "offline" && !hasOpenAlert && state.offline_since) {
    return now.getTime() - Date.parse(state.offline_since) >= OFFLINE_ALERT_AFTER_MS ? "open" : null;
  }
  if (state.status !== "offline" && hasOpenAlert) return "resolve";
  return null;
}

interface VnnoxLink {
  player_id: string | null;
  simulate_offline: boolean;
  /** Demo screen: simulated even in live mode (missing before the demo_screens migration). */
  simulated?: boolean;
}

interface PanelRow {
  id: string;
  org_id: string;
  status: PanelStatus;
  offline_since: string | null;
  last_seen_at: string | null;
  panel_vnnox: VnnoxLink | VnnoxLink[] | null;
}

export interface HealthResult {
  checked: number;
  opened: number;
  resolved: number;
  emailed: number;
  skipped?: string;
}

export interface HealthOptions {
  now?: Date;
  env?: Record<string, string | undefined>;
  send?: (m: EmailMessage) => Promise<EmailResult>;
}

function vnnoxOf(row: PanelRow) {
  return Array.isArray(row.panel_vnnox) ? (row.panel_vnnox[0] ?? null) : row.panel_vnnox;
}

export async function processHealthChecks(db: SupabaseClient, platform: PlayerPlatform, opts: HealthOptions = {}): Promise<HealthResult> {
  const now = opts.now ?? new Date();
  const result: HealthResult = { checked: 0, opened: 0, resolved: 0, emailed: 0 };
  const stale = new Date(now.getTime() - CHECK_EVERY_MS).toISOString();

  const query = (link: string) =>
    db
      .from("panels")
      .select(`id, org_id, status, offline_since, last_seen_at, panel_vnnox(${link})`)
      .not("org_id", "is", null)
      .eq("vendor", "novastar")
      .or(`health_checked_at.is.null,health_checked_at.lt."${stale}"`)
      .order("health_checked_at", { ascending: true, nullsFirst: true })
      .limit(300);
  let { data, error } = await query("player_id, simulate_offline, simulated");
  // Before the demo_screens migration there is no simulated column.
  if (error) ({ data, error } = await query("player_id, simulate_offline"));
  // Before the panel_health_and_power migration the columns don't exist.
  if (error) return { ...result, skipped: error.message };
  const rows = (data ?? []) as unknown as PanelRow[];
  if (rows.length === 0) return { ...result, ...(await processAlertEmails(db, now, opts)) };

  // 1. Observe.
  const observed = new Map<string, Observation>();
  const failedLookup = new Set<string>();
  const simulated = (r: PanelRow) => platform.name === "mock" || Boolean(vnnoxOf(r)?.simulated);
  for (const r of rows.filter(simulated)) {
    const online = !vnnoxOf(r)?.simulate_offline;
    observed.set(r.id, { online, lastSeenAt: online ? now.toISOString() : undefined });
  }
  {
    const real = rows.filter((r) => !simulated(r));
    const withPlayer = real.filter((r) => vnnoxOf(r)?.player_id);
    for (const r of real) if (!vnnoxOf(r)?.player_id) observed.set(r.id, null);
    for (let i = 0; i < withPlayer.length; i += 100) {
      const chunk = withPlayer.slice(i, i + 100);
      let statuses: PlayerStatus[] = [];
      try {
        statuses = await platform.getPlayerStatus(chunk.map((r) => vnnoxOf(r)!.player_id!));
      } catch (err) {
        console.warn("health: status lookup failed", (err as Error).message);
        chunk.forEach((r) => failedLookup.add(r.id));
        continue;
      }
      const byPlayer = new Map(statuses.map((s) => [s.playerId, s]));
      for (const r of chunk) {
        const s = byPlayer.get(vnnoxOf(r)!.player_id!);
        observed.set(r.id, s ? { online: s.online, lastSeenAt: s.lastSeenAt } : { online: false });
      }
    }
  }

  // 2. Record.
  const { data: openAlerts } = await db
    .from("panel_alerts")
    .select("id, panel_id")
    .eq("kind", "offline")
    .is("resolved_at", null)
    .in("panel_id", rows.map((r) => r.id));
  const openByPanel = new Map((openAlerts ?? []).map((a) => [a.panel_id as string, a.id as string]));

  for (const r of rows) {
    if (failedLookup.has(r.id)) {
      // VNNOX trouble isn't the screen's fault: keep its state, try again next round.
      await db.from("panels").update({ health_checked_at: now.toISOString() }).eq("id", r.id);
      continue;
    }
    const prev: HealthState = { status: r.status, offline_since: r.offline_since, last_seen_at: r.last_seen_at };
    const next = nextHealth(prev, observed.get(r.id) ?? null, now);
    await db
      .from("panels")
      .update({ ...next, health_checked_at: now.toISOString() })
      .eq("id", r.id);
    result.checked++;

    // 3. Alerts.
    const decision = alertDecision(next, openByPanel.has(r.id), now);
    if (decision === "open") {
      const { error: aErr } = await db
        .from("panel_alerts")
        .insert({ org_id: r.org_id, panel_id: r.id, kind: "offline", started_at: next.offline_since, opened_at: now.toISOString() });
      if (!aErr) result.opened++;
    } else if (decision === "resolve") {
      await db.from("panel_alerts").update({ resolved_at: now.toISOString() }).eq("id", openByPanel.get(r.id)!);
      result.resolved++;
    }
  }

  return { ...result, ...(await processAlertEmails(db, now, opts)) };
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

interface AlertRow {
  id: string;
  org_id: string;
  panel_id: string;
  started_at: string;
  resolved_at: string | null;
  panels: { friendly_name: string | null; serial_number: string } | null;
  organizations: { name: string; slug: string; time_zone: string } | null;
}

/** Owners and admins unless they opted out; anyone else who opted in. */
export function pickRecipients(
  members: { user_id: string; role: string; email: string | null }[],
  prefs: { user_id: string; email_offline: boolean }[],
  staff: string[] = [],
): string[] {
  const pref = new Map(prefs.map((p) => [p.user_id, p.email_offline]));
  const out = new Set<string>();
  for (const m of members) {
    if (!m.email) continue;
    const wants = pref.get(m.user_id) ?? (m.role === "owner" || m.role === "admin");
    if (wants) out.add(m.email.toLowerCase());
  }
  staff.forEach((s) => out.add(s));
  return [...out];
}

export async function recipientsFor(db: SupabaseClient, orgId: string, env: Record<string, string | undefined> = process.env) {
  const [{ data: members }, { data: prefs }] = await Promise.all([
    db.from("memberships").select("user_id, role, profiles(email)").eq("org_id", orgId),
    db.from("alert_preferences").select("user_id, email_offline").eq("org_id", orgId),
  ]);
  return pickRecipients(
    (members ?? []).map((m) => ({
      user_id: m.user_id as string,
      role: m.role as string,
      email: (m.profiles as unknown as { email: string } | null)?.email ?? null,
    })),
    (prefs ?? []) as { user_id: string; email_offline: boolean }[],
    staffAlertEmails(env),
  );
}

function clock(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" });
}

export function alertEmail(
  org: { name: string; slug: string; time_zone: string },
  down: AlertRow[],
  back: AlertRow[],
  base: string,
): Omit<EmailMessage, "to"> {
  const name = (a: AlertRow) => a.panels?.friendly_name || a.panels?.serial_number || "A screen";
  const lines: string[] = [];
  for (const a of down) lines.push(`${name(a)} has been offline since ${clock(a.started_at, org.time_zone)}.`);
  for (const a of back) lines.push(`${name(a)} is back online (${clock(a.resolved_at!, org.time_zone)}).`);
  const subject =
    down.length > 0
      ? down.length === 1
        ? `${name(down[0])} is offline at ${org.name}`
        : `${down.length} screens are offline at ${org.name}`
      : back.length === 1
        ? `${name(back[0])} is back online at ${org.name}`
        : `${back.length} screens are back online at ${org.name}`;
  const link = `${base}/o/${org.slug}/panels`;
  const tips =
    down.length > 0
      ? "Things to check: is the screen plugged in and switched on, and is its network cable or Wi-Fi working? Screens keep playing what they last received while offline, but changes and emergency messages can't reach them."
      : "";
  const text = [...lines, "", tips, "", `See your screens: ${link}`, "", "You get these because you help run screens at " + org.name + ". Change it in Settings."]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
  const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0b1020">
${lines.map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`).join("\n")}
${tips ? `<p style="margin:16px 0;color:#475069">${escapeHtml(tips)}</p>` : ""}
<p style="margin:16px 0"><a href="${escapeHtml(link)}" style="background:#2f6bff;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">See your screens</a></p>
<p style="margin:24px 0 0;font-size:12px;color:#7a8299">You get these because you help run screens at ${escapeHtml(org.name)}. Change it in Settings in Vistrel Cloud.</p>
</div>`;
  return { subject, text, html };
}

export async function processAlertEmails(db: SupabaseClient, now: Date, opts: HealthOptions = {}): Promise<{ emailed: number }> {
  const env = opts.env ?? process.env;
  const send = opts.send ?? ((m: EmailMessage) => sendEmail(m, env));
  const select = "id, org_id, panel_id, started_at, resolved_at, panels(friendly_name, serial_number), organizations(name, slug, time_zone)";

  const [{ data: fresh, error }, { data: recovered }] = await Promise.all([
    db.from("panel_alerts").select(select).is("emailed_at", null).is("email_error", null).is("resolved_at", null).limit(200),
    db.from("panel_alerts").select(select).not("emailed_at", "is", null).not("resolved_at", "is", null).is("resolved_emailed_at", null).limit(200),
  ]);
  if (error) return { emailed: 0 };
  const down = (fresh ?? []) as unknown as AlertRow[];
  const back = (recovered ?? []) as unknown as AlertRow[];
  if (down.length === 0 && back.length === 0) return { emailed: 0 };

  if (!emailConfigured(env)) {
    // In-app only until email is set up. Don't keep retrying the same alerts.
    if (down.length > 0) await db.from("panel_alerts").update({ email_error: EMAIL_NOT_SET_UP }).in("id", down.map((a) => a.id));
    return { emailed: 0 };
  }

  const orgIds = [...new Set([...down, ...back].map((a) => a.org_id))];
  const base = siteUrl(env);
  let emailed = 0;
  for (const orgId of orgIds) {
    const d = down.filter((a) => a.org_id === orgId);
    const b = back.filter((a) => a.org_id === orgId);
    const org = (d[0] ?? b[0]).organizations;
    if (!org) continue;
    const to = await recipientsFor(db, orgId, env);
    const message = alertEmail(org, d, b, base);
    const errors: string[] = [];
    for (const address of to) {
      const res = await send({ ...message, to: address });
      if (res.ok) emailed++;
      else errors.push(res.error ?? "failed");
    }
    const stamp = now.toISOString();
    const err = to.length === 0 ? "Nobody is set to get alert emails." : errors.length === to.length ? errors[0] : null;
    if (d.length > 0) {
      await db
        .from("panel_alerts")
        .update(err ? { email_error: err } : { emailed_at: stamp })
        .in("id", d.map((a) => a.id));
    }
    if (b.length > 0) await db.from("panel_alerts").update({ resolved_emailed_at: stamp }).in("id", b.map((a) => a.id));
  }
  return { emailed };
}
