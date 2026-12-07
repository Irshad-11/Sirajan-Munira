// ---------------------------------------------------------------------------
// Login protection (client side). The rules live in the database
// (supabase/migrations/20261208_v11_security_backup.sql): 3 tries per device / IP, then a lock of
// 10 min that doubles with every further failure; a login lasts at most 3 days; the admin can end any
// session remotely. If that migration has not been run yet, the same rules are applied in this browser
// only (weaker, but the site keeps working).
// ---------------------------------------------------------------------------
import { supabase } from './supabase';

export const MAX_SESSION_MS = 3 * 24 * 3600 * 1000;
export const FREE_TRIES = 3;
export const lockMinutes = (failures: number) => (failures < FREE_TRIES ? 0 : 10 * 2 ** Math.min(10, failures - FREE_TRIES));

const DEVICE_KEY = 'sm_device_id';
const LOGIN_AT_KEY = 'sm_login_at';
const LOCAL_LOCK_KEY = 'sm_local_login_lock';

export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) { id = `dev-${crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)}`; localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return 'dev-no-storage'; }
}

/** Readable device description from the browser (no fingerprinting beyond what is shown on the Security page). */
export function deviceInfo() {
  const ua = navigator.userAgent || '';
  const m = (re: RegExp) => ua.match(re);
  const browser = m(/Edg\/(\d+)/) ? `Edge ${m(/Edg\/(\d+)/)![1]}` : m(/OPR\/(\d+)/) ? `Opera ${m(/OPR\/(\d+)/)![1]}` : m(/SamsungBrowser\/(\d+)/) ? `Samsung Internet ${m(/SamsungBrowser\/(\d+)/)![1]}`
    : m(/Firefox\/(\d+)/) ? `Firefox ${m(/Firefox\/(\d+)/)![1]}` : m(/CriOS\/(\d+)/) ? `Chrome ${m(/CriOS\/(\d+)/)![1]} (iOS)` : m(/Chrome\/(\d+)/) ? `Chrome ${m(/Chrome\/(\d+)/)![1]}`
    : m(/Version\/(\d+).*Safari/) ? `Safari ${m(/Version\/(\d+)/)![1]}` : 'Unknown browser';
  const os = /Windows NT 10/.test(ua) ? 'Windows 10/11' : /Windows/.test(ua) ? 'Windows' : /iPhone|iPad|iPod/.test(ua) ? `iOS ${(m(/OS (\d+)_/) || [])[1] || ''}`.trim()
    : /Android (\d+)/.test(ua) ? `Android ${m(/Android (\d+)/)![1]}` : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  const touch = (navigator as any).maxTouchPoints > 1;
  const type = /iPad|Tablet/.test(ua) || (touch && /Macintosh/.test(ua)) ? 'tablet' : /Mobi|iPhone|Android/.test(ua) ? 'mobile' : 'desktop';
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* ignore */ }
  return { browser, os, type, screen: `${screen.width}x${screen.height}`, tz, lang: navigator.language || '', platform: (navigator as any).userAgentData?.platform || navigator.platform || '' };
}

export interface Gate { allowed: boolean; locked_until: string | null; wait_seconds: number; failures: number; remaining: number; next_lock_minutes?: number; local?: boolean }

const missingFn = (e: any) => !!e && (e.code === 'PGRST202' || /Could not find the function|does not exist/i.test(e.message || ''));

// ---- local fallback (only when the migration is missing) ----
function readLocal(): { failures: number; until: number; last: number } {
  try { return { failures: 0, until: 0, last: 0, ...JSON.parse(localStorage.getItem(LOCAL_LOCK_KEY) || '{}') }; } catch { return { failures: 0, until: 0, last: 0 }; }
}
function localGate(): Gate {
  const s = readLocal();
  const failures = Date.now() - s.last > 24 * 3600e3 && s.until < Date.now() ? 0 : s.failures;
  const locked = s.until > Date.now();
  return { allowed: !locked, locked_until: locked ? new Date(s.until).toISOString() : null, wait_seconds: locked ? Math.ceil((s.until - Date.now()) / 1000) : 0, failures, remaining: Math.max(0, FREE_TRIES - failures), next_lock_minutes: lockMinutes(failures + 1), local: true };
}
function localFail(): Gate {
  const g = localGate();
  const failures = g.failures + 1;
  const m = lockMinutes(failures);
  try { localStorage.setItem(LOCAL_LOCK_KEY, JSON.stringify({ failures, last: Date.now(), until: m ? Date.now() + m * 60e3 : 0 })); } catch { /* ignore */ }
  return localGate();
}

export async function loginGate(): Promise<Gate> {
  const { data, error } = await supabase.rpc('sm_login_gate', { p_device_id: deviceId() });
  if (error) return localGate();
  return data as Gate;
}

export async function loginFailed(email: string): Promise<Gate> {
  const { data, error } = await supabase.rpc('sm_login_failed', { p_device_id: deviceId(), p_email: email, p_device: deviceInfo() });
  if (error) return localFail();
  return data as Gate;
}

export async function loginSucceeded(): Promise<void> {
  try { localStorage.setItem(LOGIN_AT_KEY, String(Date.now())); localStorage.removeItem(LOCAL_LOCK_KEY); } catch { /* ignore */ }
  await supabase.rpc('sm_login_succeeded', { p_device_id: deviceId(), p_device: deviceInfo() });
}

export type Beat = { ok: boolean; reason?: string; expires_at?: string; local?: boolean };

/** Still allowed to be logged in? Server check when available, else the 3-day limit counted from this browser's login time. */
export async function heartbeat(): Promise<Beat> {
  const { data, error } = await supabase.rpc('sm_session_heartbeat', { p_device_id: deviceId(), p_device: deviceInfo() });
  if (!error && data) return data as Beat;
  if (error && !missingFn(error)) {
    // network hiccup or a revoked token rejected by RLS — fall back to the local clock only
    if (/revoked|expired|42501/i.test(`${error.code} ${error.message}`)) return { ok: false, reason: 'revoked' };
  }
  let at = 0; try { at = Number(localStorage.getItem(LOGIN_AT_KEY)) || 0; } catch { /* ignore */ }
  if (!at) { try { localStorage.setItem(LOGIN_AT_KEY, String(Date.now())); } catch { /* ignore */ } return { ok: true, local: true, expires_at: new Date(Date.now() + MAX_SESSION_MS).toISOString() }; }
  return Date.now() - at > MAX_SESSION_MS ? { ok: false, reason: 'expired', local: true } : { ok: true, local: true, expires_at: new Date(at + MAX_SESSION_MS).toISOString() };
}

export async function markLogout(): Promise<void> {
  try { await supabase.rpc('sm_session_logout'); } catch { /* ignore */ }
  try { localStorage.removeItem(LOGIN_AT_KEY); } catch { /* ignore */ }
}

export const LOGOUT_REASON: Record<string, string> = {
  remote: 'You were logged out from another device (Login security page).',
  expired: 'Your login expired: logins last at most 3 days. Please log in again.',
  revoked: 'This login was ended. Please log in again.',
  self: 'You logged out.',
  signed_out: 'You are signed out.',
};

// ---- Security page ----
export interface SecSession { session_id: string; email: string | null; device_id: string | null; device: any; ip: string | null; user_agent: string | null; created_at: string; last_seen_at: string; refreshed_at?: string | null; expires_at: string; logged_out_at: string | null; logout_reason: string | null; active: boolean }
export interface SecAttempt { id: number; at: string; email: string | null; device_id: string | null; ip: string | null; user_agent: string | null; device: any; success: boolean }
export interface SecLock { key: string; failures: number; locked_until: string | null; last_failure_at: string | null; lock_count: number }
export interface SecOverview {
  current_session_id: string | null;
  policy?: { max_session_hours: number; free_tries: number; first_lock_minutes: number };
  sessions: SecSession[]; attempts: SecAttempt[]; locks: SecLock[];
  unlogged_auth_sessions?: { id: string; created_at: string; user_agent: string | null; ip: string | null }[];
  totals: { logins: number; failed: number; failed_24h?: number; active: number; sessions?: number };
}

export async function securityOverview(): Promise<{ data: SecOverview | null; missing: boolean; error?: string }> {
  const { data, error } = await supabase.rpc('sm_security_overview');
  if (error) return { data: null, missing: missingFn(error), error: error.message };
  return { data: data as SecOverview, missing: false };
}
export const revokeSession = async (id: string) => { const { error } = await supabase.rpc('sm_revoke_session', { p_session_id: id }); if (error) throw error; };
export const revokeOthers = async () => { const { data, error } = await supabase.rpc('sm_revoke_other_sessions'); if (error) throw error; return Number(data) || 0; };
export const unlockKey = async (key: string) => { const { error } = await supabase.rpc('sm_unlock_device', { p_key: key }); if (error) throw error; };

/** "Chrome 131 · Windows 10/11 · desktop" from a stored device object, or a short guess from a user-agent string. */
export function deviceLabel(device: any, ua?: string | null): string {
  const d = device && typeof device === 'object' ? device : {};
  const parts = [d.browser, d.os].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  if (!ua) return 'Unknown device';
  if (/python|curl|wget|httpie|postman|go-http|node-fetch|axios/i.test(ua)) return `Script / bot (${ua.split(/[\s/]/)[0]})`;
  return ua.length > 60 ? ua.slice(0, 60) + '…' : ua;
}
