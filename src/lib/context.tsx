import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSession, onAuthChange, signInAdmin, signOutAdmin, trackEvent, supabase } from './supabase';
import { Gate, LOGOUT_REASON, heartbeat, loginFailed, loginGate, loginSucceeded, markLogout } from './security';

// ---------------------------------------------------------------------------
// Admin auth context (FR-27–29)
// ---------------------------------------------------------------------------

interface AdminCtx {
  isAdmin: boolean;
  loading: boolean;
  loginOpen: boolean;
  setLoginOpen: (v: boolean) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  error: string | null;
  /** login protection: lock state of this device (null until checked) */
  gate: Gate | null;
  refreshGate: () => Promise<Gate>;
  /** why the admin was logged out (shown once), e.g. remote logout or 3-day expiry */
  notice: string | null;
  clearNotice: () => void;
  /** when the current login ends at the latest (3 days after it started) */
  expiresAt: string | null;
}

const AdminContext = createContext<AdminCtx | null>(null);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [loginOpen, setLoginOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  useEffect(() => {
    getSession()
      .then(setSession)
      .finally(() => setLoading(false));
    return onAuthChange(setSession);
  }, []);

  const refreshGate = useCallback(async () => { const g = await loginGate(); setGate(g); return g; }, []);
  useEffect(() => { if (loginOpen) refreshGate(); }, [loginOpen, refreshGate]);

  /** End the session in this browser only (the server already ended it, or it expired). */
  const forceOut = useCallback(async (reason: string) => {
    try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* ignore */ }
    setSession(null); setExpiresAt(null);
    setNotice(LOGOUT_REASON[reason] || LOGOUT_REASON.revoked);
  }, []);

  // While logged in: check every minute, when the tab comes back, and exactly when the 3 days are over.
  const sid = session?.access_token ? (session as any).user?.id + ':' + session.expires_at : null;
  useEffect(() => {
    if (!session) return;
    let stop = false; let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const b = await heartbeat().catch(() => ({ ok: true } as any));
      if (stop) return;
      if (!b.ok) { forceOut(b.reason || 'revoked'); return; }
      if (b.expires_at) {
        setExpiresAt(b.expires_at);
        clearTimeout(expiryTimer);
        const ms = new Date(b.expires_at).getTime() - Date.now();
        if (ms > 0 && ms < 2 ** 31 - 1) expiryTimer = setTimeout(check, ms + 1000);
      }
    };
    check();
    const t = setInterval(check, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', vis);
    return () => { stop = true; clearInterval(t); clearTimeout(expiryTimer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback(async (email: string, password: string) => {
    setError(null);
    const g = await refreshGate();
    if (!g.allowed) {
      const msg = `Too many failed attempts from this device. Try again in ${fmtWait(g.wait_seconds)}.`;
      setError(msg);
      throw new Error(msg);
    }
    try {
      const s = await signInAdmin(email, password);
      setSession(s);
      setNotice(null);
      await loginSucceeded().catch(() => {});
      setGate(null);
      setLoginOpen(false);
    } catch (e: any) {
      const bad = /invalid|credentials|password|email/i.test(e?.message || '') || e?.status === 400;
      if (!bad) { setError(e?.message || 'Login failed'); throw e; }
      const after = await loginFailed(email);
      setGate(after);
      setError(!after.allowed
        ? `Wrong email or password. This device is now locked for ${fmtWait(after.wait_seconds)}.`
        : `Wrong email or password. ${after.remaining} ${after.remaining === 1 ? 'try' : 'tries'} left before a ${after.next_lock_minutes || 10}-minute lock.`);
      throw e;
    }
  }, [refreshGate]);

  const logout = useCallback(async () => {
    await markLogout();
    await signOutAdmin();
    setSession(null); setExpiresAt(null);
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo(
    () => ({ isAdmin: !!session, loading, loginOpen, setLoginOpen, login, logout, error, gate, refreshGate, notice, clearNotice, expiresAt }),
    [session, loading, loginOpen, login, logout, error, gate, refreshGate, notice, clearNotice, expiresAt]
  );

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function fmtWait(sec: number) {
  if (sec <= 0) return 'a moment';
  const m = Math.ceil(sec / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return `${h} h${r ? ` ${r} min` : ''}`;
  return `${Math.round(h / 24)} days`;
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used within AdminProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Reader preferences (FR-19–20, FR-23–25) — all client-side only
// ---------------------------------------------------------------------------

export const THEMES = [
  { id: 'paper-light', label: 'Paper Light', group: 'light', mode: 'light' },
  { id: 'ivory', label: 'Ivory', group: 'light', mode: 'light' },
  { id: 'sepia', label: 'Sepia', group: 'sepia', mode: 'light' },
  { id: 'old-manuscript', label: 'Old Manuscript', group: 'sepia', mode: 'light' },
  { id: 'slate-dark', label: 'Slate Dark', group: 'dark', mode: 'dark' },
  { id: 'midnight', label: 'Midnight', group: 'low-light', mode: 'dark' },
  { id: 'charcoal', label: 'Charcoal', group: 'dark', mode: 'dark' },
  { id: 'forest', label: 'Forest', group: 'dark', mode: 'dark' },
  { id: 'high-contrast-light', label: 'High Contrast (Light)', group: 'high-contrast', mode: 'light' },
  { id: 'high-contrast-dark', label: 'High Contrast (Dark)', group: 'high-contrast', mode: 'dark' },
  { id: 'rose-dusk', label: 'Rose Dusk', group: 'low-light', mode: 'dark' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export type EnglishFont = 'inter' | 'roboto' | 'lora';

export interface CopyFormatSettings {
  includeBookTitle: boolean;
  includePageNumber: boolean;
  includeSourceLink: boolean;
  order: ('content' | 'title' | 'page' | 'source')[];
}

const DEFAULT_COPY_SETTINGS: CopyFormatSettings = {
  includeBookTitle: true,
  includePageNumber: true,
  includeSourceLink: true,
  order: ['content', 'title', 'page', 'source'],
};

interface PrefsCtx {
  theme: ThemeId;
  setTheme: (t: ThemeId) => void;
  englishFont: EnglishFont;
  setEnglishFont: (f: EnglishFont) => void;
  bookmarks: string[];
  toggleBookmark: (headingId: string) => void;
  isBookmarked: (headingId: string) => boolean;
  copySettings: CopyFormatSettings;
  setCopySettings: (s: CopyFormatSettings) => void;
  clearLocalData: () => void;
}

const PrefsContext = createContext<PrefsCtx | null>(null);

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => readLS('sm_theme', 'paper-light' as ThemeId));
  const [englishFont, setFontState] = useState<EnglishFont>(() => readLS('sm_font', 'inter' as EnglishFont));
  const [bookmarks, setBookmarks] = useState<string[]>(() => readLS('sm_bookmarks', [] as string[]));
  const [copySettings, setCopySettingsState] = useState<CopyFormatSettings>(() =>
    readLS('sm_copy_settings', DEFAULT_COPY_SETTINGS)
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-theme-mode', THEMES.find((t) => t.id === theme)?.mode || 'light');
    localStorage.setItem('sm_theme', JSON.stringify(theme));
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font', englishFont);
    localStorage.setItem('sm_font', JSON.stringify(englishFont));
  }, [englishFont]);

  const toggleBookmark = useCallback((headingId: string) => {
    setBookmarks((prev) => {
      const next = prev.includes(headingId) ? prev.filter((id) => id !== headingId) : [...prev, headingId];
      localStorage.setItem('sm_bookmarks', JSON.stringify(next));
      return next;
    });
  }, []);

  const isBookmarked = useCallback((headingId: string) => bookmarks.includes(headingId), [bookmarks]);

  const setCopySettings = useCallback((s: CopyFormatSettings) => {
    setCopySettingsState(s);
    localStorage.setItem('sm_copy_settings', JSON.stringify(s));
  }, []);

  const clearLocalData = useCallback(() => {
    localStorage.removeItem('sm_bookmarks');
    localStorage.removeItem('sm_theme');
    localStorage.removeItem('sm_font');
    localStorage.removeItem('sm_copy_settings');
    setBookmarks([]);
    setThemeState('paper-light');
    setFontState('inter');
    setCopySettingsState(DEFAULT_COPY_SETTINGS);
  }, []);

  const value = useMemo(
    () => ({
      theme,
      setTheme: setThemeState,
      englishFont,
      setEnglishFont: setFontState,
      bookmarks,
      toggleBookmark,
      isBookmarked,
      copySettings,
      setCopySettings,
      clearLocalData,
    }),
    [theme, englishFont, bookmarks, toggleBookmark, isBookmarked, copySettings, setCopySettings, clearLocalData]
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs() {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs must be used within PrefsProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Analytics tracking hook (FR-32)
// ---------------------------------------------------------------------------

export function useTrackView(targetType: 'book' | 'heading' | 'category' | 'site', targetId: string | null) {
  useEffect(() => {
    trackEvent('view', targetType, targetId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, targetId]);
}