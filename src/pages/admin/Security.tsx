import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { ShieldCheck, Monitor, Smartphone, Tablet, LogOut, RefreshCw, Lock, Unlock, AlertTriangle, CheckCircle2, XCircle, Clock, Globe, KeyRound, Loader2 } from 'lucide-react';
import { useAdmin, fmtWait } from '../../lib/context';
import { SecOverview, SecSession, deviceId, deviceLabel, revokeOthers, revokeSession, securityOverview, unlockKey } from '../../lib/security';
import { usePageCrumbs } from '../../lib/crumbs';
import '../../styles/admin.css';

const fmt = (iso?: string | null) => {
  if (!iso) return '—';
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(iso)); } catch { return iso; }
};
const ago = (iso?: string | null) => {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; return `${Math.floor(s / 86400)} d ago`;
};
const left = (iso?: string | null) => { if (!iso) return ''; const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000); return s > 0 ? `ends in ${fmtWait(s)}` : 'ended'; };
const DevIcon = ({ type }: { type?: string }) => (type === 'mobile' ? <Smartphone size={18} /> : type === 'tablet' ? <Tablet size={18} /> : <Monitor size={18} />);
const REASON: Record<string, string> = { self: 'Logged out', remote: 'Logged out remotely', expired: 'Expired (3 days)', revoked: 'Ended' };

export default function SecurityPage() {
  const { isAdmin, loading, logout } = useAdmin();
  usePageCrumbs([{ to: '/', label: 'Home' }, { label: 'Admin' }, { label: 'Login security' }]);
  const [data, setData] = useState<SecOverview | null>(null);
  const [missing, setMissing] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const me = deviceId();

  const load = useCallback(async () => {
    const r = await securityOverview();
    setData(r.data); setMissing(r.missing); setErr(r.missing ? '' : r.error || '');
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const groups = useMemo(() => {
    if (!data) return [];
    const m = new Map<string, { device_id: string; label: string; ips: Set<string>; fails: number; ok: number; first: string; last: string; type?: string }>();
    for (const a of data.attempts) {
      const k = a.device_id || a.ip || 'unknown';
      const g = m.get(k) || { device_id: a.device_id || '', label: deviceLabel(a.device, a.user_agent), ips: new Set<string>(), fails: 0, ok: 0, first: a.at, last: a.at, type: a.device?.type };
      if (a.ip) g.ips.add(a.ip);
      if (a.success) g.ok++; else g.fails++;
      if (a.at < g.first) g.first = a.at; if (a.at > g.last) g.last = a.at;
      m.set(k, g);
    }
    return [...m.values()].filter((g) => g.fails > 0).sort((a, b) => (b.last > a.last ? 1 : -1));
  }, [data]);

  if (loading) return null;
  if (!isAdmin) return <Navigate to="/" replace />;

  const act = async (key: string, fn: () => Promise<any>) => { setBusy(key); try { await fn(); await load(); } catch (e: any) { alert(e?.message || 'Failed'); } finally { setBusy(null); } };
  const lockFor = (key: string) => data?.locks.find((l) => l.key === key);
  const isCurrent = (s: SecSession) => s.session_id === data?.current_session_id;
  const sessions = data?.sessions || [];
  const active = sessions.filter((s) => s.active);
  const past = sessions.filter((s) => !s.active);
  const failed24 = data ? (data.totals.failed_24h ?? data.attempts.filter((a) => !a.success && Date.now() - new Date(a.at).getTime() < 86400000).length) : 0;
  const lockedNow = (data?.locks || []).filter((l) => l.locked_until && new Date(l.locked_until) > new Date());

  return (
    <div className="page adm-page">
      <header className="adm-head">
        <p className="adm-kicker"><ShieldCheck size={14} /> Admin</p>
        <h1>Login security</h1>
        <p className="adm-lead">Where you are logged in, every login and failed attempt, and remote logout. Logins end automatically after <b>3 days</b>. After <b>3 failed tries</b> from one device or network, login is locked for <b>10 minutes</b>, and every further failure doubles the lock (20, 40, 80 … minutes).</p>
        <button className="adm-btn" onClick={load}><RefreshCw size={14} /> Refresh</button>
      </header>

      {missing && (
        <div className="adm-callout adm-callout--warn">
          <AlertTriangle size={18} />
          <div><b>Database part not installed yet.</b> Run <code>supabase/migrations/20261208_v11_security_backup.sql</code> once in the Supabase SQL Editor. Until then the lock and the 3-day limit only work inside each browser, and sessions and failed logins are not recorded.</div>
        </div>
      )}
      {err && <p className="adm-err">{err}</p>}
      {!data && !missing && !err && <p className="adm-muted"><Loader2 size={14} className="spin" /> Loading…</p>}

      {data && (
        <>
          <section className="adm-kpis" aria-label="Summary">
            <div className="adm-kpi"><span>{data.totals.active}</span><small>Active logins</small></div>
            <div className="adm-kpi"><span>{data.totals.logins}</span><small>Successful logins (all time)</small></div>
            <div className={`adm-kpi${failed24 > 0 ? ' adm-kpi--warn' : ''}`}><span>{failed24}</span><small>Failed attempts, last 24 h</small></div>
            <div className="adm-kpi"><span>{data.totals.failed}</span><small>Failed attempts (all time)</small></div>
            <div className={`adm-kpi${lockedNow.length ? ' adm-kpi--warn' : ''}`}><span>{lockedNow.length}</span><small>Devices / networks locked now</small></div>
          </section>

          <section className="adm-card">
            <div className="adm-card__head">
              <h2>Logged in now <small>{active.length}</small></h2>
              {active.length > 1 && <button className="adm-btn adm-btn--danger" disabled={busy === 'others'} onClick={() => { if (confirm('Log out every other device? This device stays logged in.')) act('others', revokeOthers); }}><LogOut size={14} /> Log out all other devices</button>}
            </div>
            {active.length === 0 && <p className="adm-muted">No active login recorded.</p>}
            <ul className="adm-sessions">
              {active.map((s) => (
                <li key={s.session_id} className={isCurrent(s) ? 'is-current' : ''}>
                  <span className="adm-dev-ic"><DevIcon type={s.device?.type} /></span>
                  <div className="adm-sess-main">
                    <p className="adm-sess-t">{deviceLabel(s.device, s.user_agent)} {isCurrent(s) && <em className="adm-badge adm-badge--ok">This device</em>}{s.device_id === me && !isCurrent(s) && <em className="adm-badge">this browser, older login</em>}</p>
                    <p className="adm-sess-m">
                      <span><Globe size={12} /> {s.ip || 'IP unknown'}</span>
                      <span><KeyRound size={12} /> Logged in {fmt(s.created_at)}</span>
                      <span><Clock size={12} /> Active {ago(s.last_seen_at)}</span>
                      <span className="adm-strong">{left(s.expires_at)}</span>
                    </p>
                    {s.device && (s.device.screen || s.device.tz) && <p className="adm-sess-x">{[s.device.type, s.device.screen, s.device.tz, s.device.lang].filter(Boolean).join(' · ')}{s.device_id ? ` · device ${s.device_id.slice(4, 12)}` : ''}</p>}
                  </div>
                  <button className="adm-btn adm-btn--danger" disabled={busy === s.session_id}
                    onClick={() => { if (isCurrent(s)) { if (confirm('Log out of this device?')) logout(); return; } if (confirm('Log this device out now? It loses admin access immediately.')) act(s.session_id, () => revokeSession(s.session_id)); }}>
                    <LogOut size={14} /> {isCurrent(s) ? 'Log out' : 'Log out remotely'}
                  </button>
                </li>
              ))}
            </ul>
            {(data.unlogged_auth_sessions?.length || 0) > 0 && (
              <p className="adm-muted adm-small">{data.unlogged_auth_sessions!.length} older login(s) from before this feature are still open in Supabase Auth. “Log out all other devices” ends them too.</p>
            )}
          </section>

          <section className="adm-card">
            <div className="adm-card__head"><h2>Failed login attempts <small>{groups.reduce((n, g) => n + g.fails, 0)}</small></h2>{lockedNow.length > 0 && <button className="adm-btn" onClick={() => act('unlock-all', () => unlockKey('*'))}><Unlock size={14} /> Unlock all</button>}</div>
            {groups.length === 0 && <p className="adm-muted"><CheckCircle2 size={14} /> No failed attempts recorded.</p>}
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead><tr><th>Device</th><th>Network (IP)</th><th>Failed tries</th><th>First / last</th><th>Lock</th><th /></tr></thead>
                <tbody>
                  {groups.map((g) => {
                    const lk = lockFor(`d:${g.device_id}`); const ipLocks = [...g.ips].map((ip) => lockFor(`ip:${ip}`)).filter(Boolean);
                    const until = [lk?.locked_until, ...ipLocks.map((x) => x!.locked_until)].filter(Boolean).sort().pop();
                    const locked = until && new Date(until) > new Date();
                    return (
                      <tr key={g.device_id || [...g.ips].join()}>
                        <td><span className="adm-cell-dev"><DevIcon type={g.type} /> <span>{g.label}<small>{g.device_id ? `device ${g.device_id.slice(4, 14)}` : 'no device id'}{g.device_id === me ? ' · this browser' : ''}</small></span></span></td>
                        <td>{[...g.ips].join(', ') || '—'}</td>
                        <td><b className={g.fails >= 3 ? 'adm-bad' : ''}>{g.fails}</b>{g.ok ? <small> · {g.ok} ok</small> : null}</td>
                        <td><small>{fmt(g.first)}<br />{fmt(g.last)}</small></td>
                        <td>{locked ? <span className="adm-badge adm-badge--bad"><Lock size={11} /> until {fmt(until)}</span> : (lk?.lock_count ? <span className="adm-badge">locked {lk.lock_count}× before</span> : <span className="adm-muted">—</span>)}</td>
                        <td>{(lk || ipLocks.length > 0) && <button className="adm-btn adm-btn--sm" disabled={!!busy} onClick={() => act('u' + g.device_id, async () => { if (lk) await unlockKey(lk.key); for (const x of ipLocks) await unlockKey(x!.key); })}><Unlock size={12} /> Reset</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="adm-card">
            <div className="adm-card__head"><h2>Login history</h2><button className="adm-btn adm-btn--ghost" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show less' : `Show all ${data.attempts.length}`}</button></div>
            <div className="adm-table-wrap">
              <table className="adm-table adm-table--log">
                <thead><tr><th>Time (Dhaka)</th><th>Result</th><th>Email typed</th><th>Device</th><th>IP</th></tr></thead>
                <tbody>
                  {data.attempts.slice(0, showAll ? 300 : 15).map((a) => (
                    <tr key={a.id}>
                      <td>{fmt(a.at)}</td>
                      <td>{a.success ? <span className="adm-ok"><CheckCircle2 size={13} /> Logged in</span> : <span className="adm-bad"><XCircle size={13} /> Failed</span>}</td>
                      <td>{a.email || '—'}</td>
                      <td>{deviceLabel(a.device, a.user_agent)}</td>
                      <td>{a.ip || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="adm-card">
            <h2>Ended logins <small>{past.length}</small></h2>
            <ul className="adm-sessions adm-sessions--past">
              {past.slice(0, 20).map((s) => (
                <li key={s.session_id}>
                  <span className="adm-dev-ic"><DevIcon type={s.device?.type} /></span>
                  <div className="adm-sess-main">
                    <p className="adm-sess-t">{deviceLabel(s.device, s.user_agent)} <em className="adm-badge">{REASON[s.logout_reason || ''] || 'Ended'}</em></p>
                    <p className="adm-sess-m"><span><Globe size={12} /> {s.ip || '—'}</span><span>{fmt(s.created_at)} → {fmt(s.logged_out_at || s.expires_at)}</span></p>
                  </div>
                </li>
              ))}
              {!past.length && <li className="adm-muted">None yet.</li>}
            </ul>
          </section>

          <details className="adm-card adm-how">
            <summary>How this works</summary>
            <ul>
              <li><b>Remote logout</b> marks the session as ended and deletes its Supabase refresh token. From that moment it can no longer change anything or read admin-only data (a database rule checks every request), and the page on that device logs itself out within a minute.</li>
              <li><b>3-day limit</b>: counted from the moment of login, checked by the database on every request and by the site every minute.</li>
              <li><b>Lock</b>: counted per device (a random id saved in that browser) <i>and</i> per network address, so clearing the browser does not reset it. The counter resets after a successful login or after 24 hours without failures.</li>
              <li>Optional, stronger: in Supabase → Authentication → Hooks, set <b>Customize Access Token</b> to <code>public.sm_access_token_hook</code>. Then an ended or expired session cannot even refresh its token.</li>
              <li>The login box applies the lock before it sends a password. For brute-force protection that also covers direct API calls, turn on <b>CAPTCHA</b> (Authentication → Attack Protection) in Supabase.</li>
              <li>Locked yourself out? Run <code>delete from sm_login_locks;</code> in the Supabase SQL Editor.</li>
            </ul>
            <p className="adm-small">See also: <Link to="/admin/backup">Backend Backup</Link></p>
          </details>
        </>
      )}
    </div>
  );
}
