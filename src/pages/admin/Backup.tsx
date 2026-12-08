import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { DatabaseBackup, Database, HardDrive, KeyRound, Cloud, Server, Code2, Copy, Check, Download, Upload, FileCode2, FileText, RefreshCw, AlertTriangle, ShieldCheck, Loader2, Archive, Terminal, CheckCircle2, XCircle, LifeBuoy } from 'lucide-react';
import { supabase, STORAGE_BUCKET, getSiteSetting, setSiteSetting } from '../../lib/supabase';
import { useAdmin } from '../../lib/context';
import { usePageCrumbs } from '../../lib/crumbs';
import { copyToClipboard } from '../../lib/richtext';
import { makeZip } from '../../lib/zip';
import backupSh from '../../../scripts/backup/backup.sh?raw';
import restoreSh from '../../../scripts/backup/restore-local.sh?raw';
import verifySh from '../../../scripts/backup/verify-local.sh?raw';
import plainSh from '../../../scripts/backup/restore-plain-postgres.sh?raw';
import dlMjs from '../../../scripts/backup/storage-download.mjs?raw';
import upMjs from '../../../scripts/backup/storage-upload.mjs?raw';
import rewriteSql from '../../../scripts/backup/rewrite-storage-urls.sql?raw';
import countsSql from '../../../scripts/backup/row-counts.sql?raw';
import envExample from '../../../scripts/backup/backup.env.example?raw';
import readme from '../../../scripts/backup/README.md?raw';
import '../../styles/admin.css';

// Tables the app uses (used when the live schema function is not installed yet).
const KNOWN_TABLES: { name: string; what: string }[] = [
  { name: 'books', what: 'Books: title, author, cover, description, visibility' },
  { name: 'source_links', what: 'Links to the original book (Internet Archive, GDrive …)' },
  { name: 'headings', what: 'Findings: rich text, original-PDF page, order, importance' },
  { name: 'categories', what: 'Collections' },
  { name: 'category_headings', what: 'Which finding is in which collection' },
  { name: 'draft_folders', what: 'Admin drafts: folders' },
  { name: 'drafts', what: 'Admin drafts: notes' },
  { name: 'messages', what: 'Contact form messages' },
  { name: 'analytics_events', what: 'Anonymous page views' },
  { name: 'site_settings', what: 'Quotes, footer, events, banner settings' },
  { name: 'qna_people', what: 'QnA people (name, designation, ferka)' },
  { name: 'qna_topics', what: 'QnA topics' },
  { name: 'qna_tags', what: 'QnA tags' },
  { name: 'qna_questions', what: 'Questions and follow-ups' },
  { name: 'qna_answers', what: 'Answers and replies' },
  { name: 'qna_history', what: 'Edit history (previous versions)' },
  { name: 'qna_planned', what: 'Planned follow-ups (admin)' },
  { name: 'qna_notes', what: 'Quick notes (admin)' },
  { name: 'heading_chunks', what: 'Semantic search: passages + embeddings' },
  { name: 'search_query_cache', what: 'Semantic search: cached query embeddings' },
  { name: 'sm_admin_sessions', what: 'Login security: admin sessions' },
  { name: 'sm_login_attempts', what: 'Login security: attempts log' },
  { name: 'sm_login_locks', what: 'Login security: device / IP locks' },
];
// Order matters for import (parents before children).
const EXPORT_TABLES = ['books', 'source_links', 'headings', 'categories', 'category_headings', 'draft_folders', 'drafts', 'site_settings', 'qna_people', 'qna_topics', 'qna_tags', 'qna_questions', 'qna_answers', 'qna_history', 'qna_planned', 'qna_notes', 'messages', 'analytics_events'];

interface SchemaInfo { generated_at?: string; database_bytes?: number; postgres?: string; tables: { table_name: string; row_count: number | null; rls?: boolean; policies?: number; size_bytes?: number; columns?: { name: string; type: string; nullable?: boolean }[] }[]; buckets?: { id: string; public: boolean; objects: number; bytes: number }[]; functions?: string[]; extensions?: string[] }

const mb = (b?: number | null) => (b == null ? '—' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const save = (name: string, data: BlobPart, type = 'text/plain;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
};

function Code({ children, label }: { children: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="bk-code">
      <pre aria-label={label}>{children}</pre>
      <button type="button" onClick={async () => { setOk(await copyToClipboard(children)); setTimeout(() => setOk(false), 1600); }}>{ok ? <Check size={12} /> : <Copy size={12} />} {ok ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

async function fetchTable(t: string): Promise<any[] | null> {
  const out: any[] = [];
  for (let from = 0; from < 500000; from += 1000) {
    const { data, error } = await supabase.from(t).select('*').range(from, from + 999);
    if (error) return from === 0 ? null : out;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default function BackupPage() {
  const { isAdmin, loading, expiresAt } = useAdmin();
  usePageCrumbs([{ to: '/', label: 'Home' }, { label: 'Admin' }, { label: 'Backend Backup' }]);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);
  const [schemaLive, setSchemaLive] = useState(false);
  const [api, setApi] = useState<'checking' | 'ok' | 'down'>('checking');
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [withAnalytics, setWithAnalytics] = useState(false);
  const [last, setLast] = useState<{ at?: string; kind?: string } | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('sm_backup_checks') || '{}'); } catch { return {}; } });
  const supaUrl = String(import.meta.env.VITE_SUPABASE_URL || '');
  const ref = (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(supaUrl) || [])[1] || '<project-ref>';

  const loadSchema = async () => {
    setSchema(null);
    const { data, error } = await supabase.rpc('sm_schema_info');
    if (!error && data) { setSchema(Array.isArray(data) ? { tables: data as any } : (data as SchemaInfo)); setSchemaLive(true); return; }
    setSchemaLive(false);
    const rows = await Promise.all(KNOWN_TABLES.map(async (t) => { const r = await supabase.from(t.name).select('*', { count: 'exact', head: true }); return { table_name: t.name, row_count: r.error ? null : r.count ?? 0 }; }));
    setSchema({ tables: rows });
  };
  useEffect(() => {
    if (!isAdmin) return;
    loadSchema();
    supabase.from('books').select('id', { head: true, count: 'exact' }).then((r) => setApi(r.error ? 'down' : 'ok'), () => setApi('down'));
    getSiteSetting('last_backup').then((v) => setLast(v));
  }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem('sm_backup_checks', JSON.stringify(checks)); } catch { /* ignore */ } }, [checks]);

  const files = useMemo(() => [
    { name: 'backup.sh', body: backupSh, what: 'Makes the full backup (database, Auth users, Storage, functions, checksums).' },
    { name: 'restore-local.sh', body: restoreSh, what: 'Restores a backup into a local Supabase (Docker) and prepares the site to run on it.' },
    { name: 'verify-local.sh', body: verifySh, what: 'Compares row counts, files, API and admin user after a restore.' },
    { name: 'restore-plain-postgres.sh', body: plainSh, what: 'No Docker: restores full.dump into a normal PostgreSQL.' },
    { name: 'storage-download.mjs', body: dlMjs, what: 'Downloads every Storage file + SHA-256 manifest.' },
    { name: 'storage-upload.mjs', body: upMjs, what: 'Uploads backed-up files into another Supabase.' },
    { name: 'rewrite-storage-urls.sql', body: rewriteSql, what: 'Points stored file links at another server.' },
    { name: 'row-counts.sql', body: countsSql, what: 'Row count of every table (for verification).' },
    { name: 'backup.env.example', body: envExample, what: 'Template for your secrets (copy to backup.env).' },
    { name: 'README.md', body: readme, what: 'All steps in one file.' },
  ], []);

  if (loading) return null;
  if (!isAdmin) return <Navigate to="/" replace />;

  const markBackup = async (kind: string) => { const v = { at: new Date().toISOString(), kind }; try { await setSiteSetting('last_backup', v); } catch { /* ignore */ } setLast(v); };

  /** Quick backup in the browser: every table this admin can read, as one JSON file. */
  const exportJson = async () => {
    setBusy('json'); setMsg('');
    try {
      const tables: Record<string, any[]> = {}; const skipped: string[] = [];
      const list = EXPORT_TABLES.filter((t) => withAnalytics || t !== 'analytics_events');
      for (let i = 0; i < list.length; i++) {
        setProgress({ label: `Reading ${list[i]}`, done: i, total: list.length });
        const rows = await fetchTable(list[i]);
        if (rows) tables[list[i]] = rows; else skipped.push(list[i]);
      }
      const snapshot = { schema: 'sirajan-munira/backup@2', exported_at: new Date().toISOString(), source: supaUrl, storage_bucket: STORAGE_BUCKET, counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])), skipped, tables };
      save(`sirajan-munira-backup-${new Date().toLocaleDateString('sv-SE')}.json`, JSON.stringify(snapshot, null, 1), 'application/json');
      setMsg(`Saved ${Object.values(tables).reduce((n, v) => n + v.length, 0).toLocaleString()} rows from ${Object.keys(tables).length} tables${skipped.length ? ` (not available: ${skipped.join(', ')})` : ''}.`);
      await markBackup('browser-json');
    } catch (e: any) { setMsg(e?.message || 'Export failed'); } finally { setBusy(null); setProgress(null); }
  };

  /** Every Storage file linked anywhere in the data, downloaded into one ZIP (keeps the bucket's folder paths). */
  const exportFiles = async () => {
    setBusy('zip'); setMsg('');
    try {
      const urls = new Set<string>();
      const re = /https?:\/\/[^\s"'<>)]+\/storage\/v1\/object\/public\/[^\s"'<>)]+/g;
      for (const t of ['books', 'headings', 'categories', 'drafts', 'qna_people', 'qna_questions', 'qna_answers', 'site_settings']) {
        const rows = await fetchTable(t); if (!rows) continue;
        (JSON.stringify(rows).match(re) || []).forEach((u) => urls.add(u.replace(/\\+$/, '')));
      }
      const list = [...urls]; const out: { name: string; data: Uint8Array }[] = []; const bad: string[] = [];
      for (let i = 0; i < list.length; i++) {
        setProgress({ label: 'Downloading files', done: i, total: list.length });
        try { const r = await fetch(list[i]); if (!r.ok) throw new Error(String(r.status)); out.push({ name: decodeURIComponent(list[i].split('/storage/v1/object/public/')[1].split('?')[0]), data: new Uint8Array(await r.arrayBuffer()) }); } catch { bad.push(list[i]); }
      }
      out.push({ name: 'storage-files.txt', data: new TextEncoder().encode([`Files linked in the data, ${new Date().toISOString()}`, ...out.map((f) => f.name), '', bad.length ? 'NOT DOWNLOADED:' : '', ...bad].join('\n')) });
      save(`sirajan-munira-files-${new Date().toLocaleDateString('sv-SE')}.zip`, makeZip(out), 'application/zip');
      setMsg(`${out.length - 1} files in the ZIP${bad.length ? `, ${bad.length} could not be downloaded` : ''}. For files that are not linked anywhere (and a byte-exact copy) use backup.sh.`);
      await markBackup('browser-files');
    } catch (e: any) { setMsg(e?.message || 'Download failed'); } finally { setBusy(null); setProgress(null); }
  };

  const importJson = async (file: File) => {
    setMsg('');
    let json: any;
    try { json = JSON.parse(await file.text()); } catch { setMsg('That file is not valid JSON.'); return; }
    const t = json?.tables || {};
    const present = EXPORT_TABLES.filter((k) => Array.isArray(t[k]) && t[k].length);
    if (!present.length) { setMsg('No known tables in this file.'); return; }
    if (!confirm(`Import will ADD or UPDATE rows (never delete) in:\n\n${present.map((k) => `${k}: ${t[k].length}`).join('\n')}\n\nContinue?`)) return;
    setBusy('import');
    try {
      for (let i = 0; i < present.length; i++) {
        const k = present[i]; setProgress({ label: `Writing ${k}`, done: i, total: present.length });
        // findings: search_text / title_text are filled by the database itself, so they are not written back
        const rows = t[k].map((r: any) => { if (k !== 'headings') return r; const { search_text, title_text, ...rest } = r; return rest; });
        for (let j = 0; j < rows.length; j += 500) {
          const { error } = await supabase.from(k).upsert(rows.slice(j, j + 500));
          if (error) throw new Error(`${k}: ${error.message}`);
        }
      }
      setMsg(`Imported ${present.length} tables.`);
    } catch (e: any) { setMsg(e?.message || 'Import failed'); } finally { setBusy(null); setProgress(null); }
  };

  const tables = schema?.tables || [];
  const totalRows = tables.reduce((n, x) => n + (x.row_count || 0), 0);
  const tick = (k: string) => setChecks((c) => ({ ...c, [k]: !c[k] }));
  const stale = !last?.at || Date.now() - new Date(last.at).getTime() > 14 * 86400000;

  return (
    <div className="page adm-page">
      <header className="adm-head">
        <p className="adm-kicker"><DatabaseBackup size={14} /> Admin</p>
        <h1>Backend Backup</h1>
        <p className="adm-lead">Everything this site keeps on Supabase — database, admin login, uploaded files, server functions — and how to keep a <b>complete, standalone copy on your Ubuntu machine</b> that you can start and use without Supabase.</p>
        <button className="adm-btn" onClick={loadSchema}><RefreshCw size={14} /> Refresh</button>
      </header>
      <p className="adm-callout"><LifeBuoy size={18} /><span lang="bn">সংক্ষেপে: <b>১)</b> নিচের ধাপ ১–২ একবার করুন, <b>২)</b> <code>backup.sh</code> চালালে ডাটাবেস, অ্যাডমিন লগইন আর সব ছবি/ফাইল আপনার মেশিনে আসবে, <b>৩)</b> <code>restore-local.sh</code> দিয়ে সেটা নিজের মেশিনে চালু করে <code>verify-local.sh</code> দিয়ে মিলিয়ে দেখুন। জরুরি হলে নিচের “Quick backup in the browser” বোতামও আছে।</span></p>
      <nav className="bk-toc" aria-label="On this page"><a href="#bk-now">How it runs now</a><a href="#bk-schema">Current schema</a><a href="#bk-steps">Backup on Ubuntu</a><a href="#bk-files">Scripts</a><a href="#bk-quick">Quick backup in the browser</a><a href="#bk-dr">If Supabase stops</a><a href="#bk-check">Checklist</a></nav>

      <section className={`adm-callout${stale ? ' adm-callout--warn' : ''}`}>
        {stale ? <AlertTriangle size={18} /> : <ShieldCheck size={18} />}
        <div>{last?.at ? <>Last backup recorded <b>{new Date(last.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' })}</b> ({last.kind === 'cli' ? 'full backup with backup.sh' : last.kind === 'browser-files' ? 'files ZIP from this page' : 'JSON from this page'}).{stale && ' That is more than 2 weeks ago.'}</> : <>No backup recorded yet.</>}
          {' '}<button className="adm-btn adm-btn--sm" onClick={() => markBackup('cli')}><Check size={12} /> I ran backup.sh today</button></div>
      </section>

      <section className="adm-card" id="bk-now">
        <h2>How the backend runs now</h2>
        <div className="bk-arch">
          <div><b><Cloud size={15} /> Website (Vercel)</b>The React site is static files. <code>api/ai.js</code> (one serverless function) serves llms.txt, book text files and AI search; it reads Supabase with the public anon key. Env vars: <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>.</div>
          <div><b><Database size={15} /> Database (Supabase Postgres)</b>All content lives in Postgres tables. The browser talks to it through Supabase's REST API; <b>Row Level Security</b> decides what visitors see (visible books only) and what the admin can change.</div>
          <div><b><KeyRound size={15} /> Auth</b>Admin login is a Supabase Auth user (email + password, no sign-up). Sessions, devices and failed logins: <Link to="/admin/security">Login security</Link>.</div>
          <div><b><HardDrive size={15} /> Storage</b>Bucket <code>{STORAGE_BUCKET}</code> (public read) holds covers, detail images, draft and QnA attachments. Rows store the files' public URLs.</div>
          <div><b><Code2 size={15} /> Edge Functions</b><code>semantic-search</code> and <code>embed-index</code> (code in <code>supabase/functions</code>) use the secret <code>GEMINI_API_KEY</code> for meaning-based search.</div>
          <div><b><Server size={15} /> This project</b><span className="adm-small">URL: <code>{supaUrl || 'not set'}</code><br />Project ref: <code>{ref}</code><br />API: {api === 'checking' ? <Loader2 size={12} className="spin" /> : api === 'ok' ? <span className="adm-ok"><CheckCircle2 size={12} /> reachable</span> : <span className="adm-bad"><XCircle size={12} /> not reachable</span>}{expiresAt && <><br />Your login ends {new Date(expiresAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' })}</>}</span></div>
        </div>
      </section>

      <section className="adm-card" id="bk-schema">
        <div className="adm-card__head"><h2>Current database schema <small>{tables.length} tables · {totalRows.toLocaleString()} rows{schema?.database_bytes ? ` · ${mb(schema.database_bytes)}` : ''}{schema?.postgres ? ` · Postgres ${schema.postgres}` : ''}</small></h2>
          {schema && <button className="adm-btn adm-btn--sm" onClick={() => save(`schema-${new Date().toLocaleDateString('sv-SE')}.json`, JSON.stringify(schema, null, 1), 'application/json')}><Download size={12} /> Schema JSON</button>}</div>
        {!schemaLive && schema && <p className="adm-note-block">Showing row counts only. Run <code>supabase/migrations/20261208_v11_security_backup.sql</code> once to see columns, RLS, sizes, functions and Storage usage live here.</p>}
        {!schema ? <p className="adm-muted"><Loader2 size={14} className="spin" /> Reading…</p> : (
          <div className="adm-table-wrap">
            <table className="adm-table bk-tables">
              <thead><tr><th>Table</th><th className="num">Rows</th>{schemaLive && <><th className="num">Size</th><th>RLS</th></>}<th>Columns / purpose</th></tr></thead>
              <tbody>
                {tables.map((t) => (
                  <tr key={t.table_name}>
                    <td>{t.table_name}</td>
                    <td className="num">{t.row_count == null ? <span className="adm-muted">—</span> : t.row_count.toLocaleString()}</td>
                    {schemaLive && <><td className="num">{mb(t.size_bytes)}</td><td>{t.rls ? <span className="adm-ok">on · {t.policies}</span> : <span className="adm-bad">off</span>}</td></>}
                    <td>{t.columns?.length ? <span className="bk-cols">{t.columns.map((c) => <code key={c.name} title={`${c.type}${c.nullable ? ', nullable' : ''}`}>{c.name}</code>)}</span> : <span className="adm-muted adm-small">{KNOWN_TABLES.find((k) => k.name === t.table_name)?.what || ''}{t.row_count == null ? ' (not created / not readable)' : ''}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {schemaLive && schema?.buckets && (
          <p className="adm-small">Storage: {schema.buckets.map((b) => <span key={b.id}><code>{b.id}</code> — {b.objects.toLocaleString()} files, {mb(b.bytes)}{b.public ? ', public' : ', private'}. </span>)}
            {schema.functions?.length ? <>Database functions: {schema.functions.length}. </> : null}{schema.extensions?.length ? <>Extensions: {schema.extensions.join(', ')}.</> : null}</p>
        )}
      </section>

      <section className="adm-card" id="bk-steps">
        <h2>Full standalone backup on Ubuntu</h2>
        <p className="adm-small">You get: every table and row (also Auth users with their password hashes and all RLS policies), every Storage file byte for byte with checksums, the Edge Function code, your secrets, and a verification report. Run the commands in a terminal, from the project folder (where <code>package.json</code> is).</p>
        <ol className="bk-steps">
          <li>
            <h3>Install the tools (once)</h3>
            <p>Node.js, PostgreSQL 17 client (<code>pg_dump</code> must not be older than the server), Docker (used by the Supabase CLI and by the local Supabase), and the Supabase CLI inside the project.</p>
            <Code label="install">{`sudo apt update && sudo apt install -y curl git ca-certificates gnupg jq
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
sudo apt install -y postgresql-common && sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt install -y postgresql-client-17
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker "$USER" && newgrp docker
npm install --save-dev supabase && npx supabase --version`}</Code>
          </li>
          <li>
            <h3>Write your secrets into <code>backup.env</code> (once)</h3>
            <p>The template tells you where each value is in the Supabase dashboard. Use the <b>Session pooler</b> connection string (works on IPv4). Keep this file private — it is git-ignored and copied, with permission 600, into every backup.</p>
            <Code label="env">{`cp scripts/backup/backup.env.example scripts/backup/backup.env && chmod 600 scripts/backup/backup.env
nano scripts/backup/backup.env`}</Code>
            <Code label="where">{`SUPABASE_PROJECT_REF=${ref}
SUPABASE_URL=${supaUrl || 'https://<ref>.supabase.co'}
SUPABASE_SERVICE_ROLE_KEY=…   # Project Settings → API Keys → service_role (secret)
SUPABASE_DB_URL=postgresql://postgres.${ref}:<DB password>@aws-0-<region>.pooler.supabase.com:5432/postgres
GEMINI_API_KEY=…               # the Edge Function secret (Supabase never shows it again)`}</Code>
          </li>
          <li>
            <h3>Make the backup</h3>
            <p>Creates <code>~/sirajan-backups/&lt;date_time&gt;/</code> and a <code>.tar.gz</code> (encrypted with gpg if you set <code>BACKUP_GPG_PASSPHRASE</code>). Keeps the last 8.</p>
            <Code label="backup">{`bash scripts/backup/backup.sh`}</Code>
            <Code label="result">{`~/sirajan-backups/2026-12-08_0330/
├── db/roles.sql  db/schema.sql  db/data.sql     # Supabase CLI dumps (restore into Supabase)
├── db/full.dump  db/public-schema.sql            # pg_dump of the whole database
├── storage/${STORAGE_BUCKET}/…                       # every file, same paths as in the bucket
├── storage/storage-manifest.json                 # size, type, SHA-256 of each file
├── functions/  sql/                              # Edge Function code, schema, migrations
└── meta/row-counts.tsv  INFO.txt  SHA256SUMS  backup.env`}</Code>
          </li>
          <li>
            <h3>Restore it on your machine</h3>
            <p>Starts a local Supabase in Docker, restores roles → schema → data, uploads the files, rewrites file links to the local server and writes <code>.env.backup-local</code> for the site.</p>
            <Code label="restore">{`bash scripts/backup/restore-local.sh ~/sirajan-backups/<date_time>`}</Code>
          </li>
          <li>
            <h3>Check that the local copy really works</h3>
            <p>Compares the row count of every table with the backup, checks the files and their checksums, calls the local API with the anon key, fetches a file and finds your admin user. Then run the website on the local copy and log in with the same email and password.</p>
            <Code label="verify">{`bash scripts/backup/verify-local.sh ~/sirajan-backups/<date_time>
npx vite --mode backup-local          # site → http://localhost:5173 (data from your machine)
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "select count(*) from headings"
xdg-open http://127.0.0.1:54323       # Supabase Studio: browse tables, Storage, Auth users`}</Code>
          </li>
          <li>
            <h3>No Docker? Read the data with plain PostgreSQL</h3>
            <Code label="plain">{`sudo apt install -y postgresql-17 && sudo -u postgres createuser -s "$USER"
bash scripts/backup/restore-plain-postgres.sh ~/sirajan-backups/<date_time>
psql sirajan_backup -c "select title, author from books"`}</Code>
          </li>
          <li>
            <h3>Make it automatic</h3>
            <Code label="cron">{`crontab -e
# every Sunday 03:30 (Dhaka time on your machine)
30 3 * * 0  cd ${'<path to project>'} && bash scripts/backup/backup.sh >> ~/sirajan-backups/cron.log 2>&1`}</Code>
            <p>Keep one copy away from this computer too (external drive, or <code>rclone copy ~/sirajan-backups gdrive:sirajan-backups</code>).</p>
          </li>
        </ol>
      </section>

      <section className="adm-card" id="bk-files">
        <h2>The scripts <small>also in the project: scripts/backup/</small></h2>
        <div className="bk-files">
          {files.map((f) => (
            <div key={f.name} className="bk-file">{f.name.endsWith('.md') || f.name.endsWith('.example') ? <FileText size={18} /> : <FileCode2 size={18} />}
              <div><b>{f.name}</b><small>{f.what}</small><button className="adm-btn adm-btn--sm" onClick={() => save(f.name, f.body)}><Download size={12} /> Download</button></div>
            </div>
          ))}
        </div>
        <p><button className="adm-btn" onClick={() => save('sirajan-backup-scripts.zip', makeZip(files.map((f) => ({ name: `scripts/backup/${f.name}`, data: f.body }))), 'application/zip')}><Archive size={14} /> Download all as ZIP</button></p>
      </section>

      <section className="adm-card" id="bk-quick">
        <h2>Quick backup in the browser <small>no tools needed</small></h2>
        <p className="adm-small">Good as an extra copy or when you are away from your computer. It does not include Auth users, database functions or policies — use <code>backup.sh</code> for a complete backup.</p>
        <div className="adm-card__head" style={{ justifyContent: 'flex-start' }}>
          <button className="adm-btn adm-btn--main" disabled={!!busy} onClick={exportJson}><Download size={14} /> All data as JSON</button>
          <button className="adm-btn" disabled={!!busy} onClick={exportFiles}><Archive size={14} /> All linked files as ZIP</button>
          <label className="adm-btn" aria-disabled={!!busy}><Upload size={14} /> Import JSON<input type="file" accept="application/json" hidden disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importJson(f); }} /></label>
          <label className="adm-small"><input type="checkbox" checked={withAnalytics} onChange={(e) => setWithAnalytics(e.target.checked)} /> include analytics events</label>
        </div>
        {progress && <div><div className="bk-progress"><span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div><p className="adm-muted adm-small">{progress.label} · {progress.done}/{progress.total}</p></div>}
        {msg && <p className="adm-small" role="status">{msg}</p>}
        <p className="adm-note-block">Import only adds or updates rows, it never deletes. Files are not uploaded by import — use <code>storage-upload.mjs</code> for that.</p>
      </section>

      <section className="adm-card" id="bk-dr">
        <h2>If Supabase stops working for this site</h2>
        <ol className="bk-steps">
          <li><h3>Start a new home for the data</h3><p>A new Supabase project (free tier is enough), or self-hosted Supabase on any server with Docker (supabase.com/docs/guides/self-hosting/docker). Your laptop's local copy (step 4 above) works meanwhile.</p></li>
          <li><h3>Load the backup into it</h3>
            <Code label="dr-db">{`psql "<NEW_DB_URL>" --single-transaction -v ON_ERROR_STOP=1 \\
  -f db/roles.sql -f db/schema.sql -c 'SET session_replication_role = replica' -f db/data.sql
SUPABASE_URL=<NEW_URL> SUPABASE_SERVICE_ROLE_KEY=<NEW_SERVICE_KEY> node scripts/backup/storage-upload.mjs <backup>/storage
psql "<NEW_DB_URL>" -v old='${supaUrl || 'https://<ref>.supabase.co'}/storage/v1/object/public' -v new='<NEW_URL>/storage/v1/object/public' -f scripts/backup/rewrite-storage-urls.sql`}</Code></li>
          <li><h3>Functions and secrets</h3>
            <Code label="dr-fn">{`npx supabase link --project-ref <NEW_REF>
npx supabase functions deploy semantic-search --no-verify-jwt
npx supabase functions deploy embed-index --no-verify-jwt
npx supabase secrets set GEMINI_API_KEY=<from backup.env>`}</Code></li>
          <li><h3>Point the website at it</h3><p>On Vercel → Settings → Environment Variables, change <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then redeploy. Admin email and password stay the same; everyone else notices nothing.</p></li>
        </ol>
        <h3 className="bk-alt">Or: without Supabase and without Docker — the <code>backend/</code> folder</h3>
        <p>The project includes a Supabase-compatible backend (FastAPI + PostgREST, the program Supabase itself uses) for any Ubuntu machine with PostgreSQL 17. It imports a backup folder as it is — data, admin logins with their passwords, login-security history, files — and answers at the same addresses (<code>/rest/v1</code>, <code>/auth/v1</code>, <code>/storage/v1</code>, <code>/functions/v1</code>), so the site needs only a different URL and key. Full steps: <code>backend/README.md</code>.</p>
        <Code label="dr-local">{`cd backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
python manage.py setup
python manage.py init-db --from-backup ~/sirajan-backups/<date>
python run.py                         # API on http://127.0.0.1:8000
cd .. && npm run dev:local            # the site on the local backend ("Local backend" in the footer)`}</Code>
      </section>

      <section className="adm-card" id="bk-check">
        <h2>Checklist <small>saved in this browser</small></h2>
        <ul className="bk-check">
          {[
            ['tools', 'Tools installed on the Ubuntu machine (step 1)'],
            ['env', 'backup.env filled in, kept private, and also stored in a password manager'],
            ['first', 'First backup made with backup.sh'],
            ['restore', 'Restored once with restore-local.sh and verify-local.sh shows only PASS'],
            ['login', 'Logged in to the local copy (npx vite --mode backup-local) with the admin account'],
            ['cron', 'Weekly cron job set up'],
            ['offsite', 'A copy kept outside this computer (drive / cloud), encrypted'],
            ['migration', 'Migration 20261208_v11_security_backup.sql run in Supabase (live schema + login security)'],
          ].map(([k, label]) => <li key={k}><input id={`ck-${k}`} type="checkbox" checked={!!checks[k]} onChange={() => tick(k)} /><label htmlFor={`ck-${k}`}>{label}</label></li>)}
        </ul>
        <p className="adm-muted adm-small"><Terminal size={12} /> Every script prints what it does; nothing is deleted on Supabase by any of them.</p>
      </section>
    </div>
  );
}
