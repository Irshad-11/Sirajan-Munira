// Compatibility check of the local backend with the real supabase-js client (the library the site uses).
// Run from the project folder while `python run.py` is running:
//     node backend/tests/compat_check.mjs you@example.com 'your-password'
// It adds and then deletes a test book "local-backend-test" and a test file tests/pixel.png, and opens two
// short logins (they appear in Login security; the second one is ended remotely as part of the test).
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const env = Object.fromEntries(readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const API = env.PUBLIC_URL || `http://${env.API_HOST || '127.0.0.1'}:${env.API_PORT || 8000}`, ANON = env.ANON_KEY, SERVICE = env.SERVICE_ROLE_KEY;
const [EMAIL, PASSWORD] = process.argv.slice(2);
if (!EMAIL || !PASSWORD) { console.error("usage: node backend/tests/compat_check.mjs <admin email> '<password>'"); process.exit(2); }
const BUCKET = (env.PUBLIC_BUCKETS || 'sirajan-munira-media').split(',')[0].trim();
const mem = {}; const storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
const sb = createClient(API, ANON, { auth: { storage, persistSession: true, autoRefreshToken: false } });
const out = []; const t = (name, cond, extra = '') => { out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };

let r = await sb.from('books').select('slug,title').order('title');
t('anon read books', !r.error && r.data.length > 0, r.error?.message || `${r.data.length} books`);
r = await sb.from('books').select('*', { count: 'exact', head: true });
t('count exact (Content-Range)', r.count > 0, `count=${r.count}`);
r = await sb.from('books').insert({ slug: 'x-anon', title: 'should fail' });
t('anon cannot insert books (RLS)', !!r.error, r.error?.message);
r = await sb.from('sm_admin_sessions').select('*');
t('anon cannot read sm_admin_sessions', !!r.error, r.error?.message);
r = await sb.rpc('sm_login_gate', { p_device_id: 'dev-test-1' });
t('rpc sm_login_gate as anon', !r.error, JSON.stringify(r.data ?? r.error?.message).slice(0, 120));

r = await sb.auth.signInWithPassword({ email: EMAIL, password: 'wrong-pass' });
t('wrong password rejected', !!r.error && r.error.message === 'Invalid login credentials', r.error?.message);
r = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
t('login', !r.error && !!r.data.session?.access_token, r.error?.message || r.data.user.email);
const s1 = r.data.session;
r = await sb.rpc('sm_login_succeeded', { p_device_id: 'dev-test-1', p_device: { browser: 'Node test', os: 'Linux' } });
t('rpc sm_login_succeeded', !r.error && r.data?.ok, JSON.stringify(r.data ?? r.error?.message).slice(0, 160));
r = await sb.from('books').insert({ slug: 'local-backend-test', title: 'Local backend test book' }).select().single();
t('admin insert book', !r.error, r.error?.message || r.data.slug);
const bookId = r.data?.id;
r = await sb.from('books').update({ title: 'Local backend test book (edited)' }).eq('id', bookId).select('title').single();
t('admin update book', !r.error && r.data.title.endsWith('(edited)'), r.error?.message);
r = await sb.rpc('sm_security_overview');
t('rpc sm_security_overview (reads auth.sessions)', !r.error && r.data?.current_session_id === s1.user && false || (!r.error && !!r.data?.current_session_id), r.error?.message || `current=${r.data?.current_session_id} sessions=${r.data?.sessions?.length}`);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
r = await sb.storage.from(BUCKET).upload('tests/pixel.png', new Blob([png], { type: 'image/png' }), { upsert: true });
t('storage upload (admin)', !r.error, r.error?.message || r.data.path);
const pub = sb.storage.from(BUCKET).getPublicUrl('tests/pixel.png').data.publicUrl;
const g = await fetch(pub); const gb = Buffer.from(await g.arrayBuffer());
t('public URL serves the file', g.status === 200 && gb.equals(png) && g.headers.get('content-type') === 'image/png', `${pub} ${g.status} ${g.headers.get('content-type')}`);
r = await sb.storage.from(BUCKET).list('tests');
t('storage list', !r.error && r.data.some((x) => x.name === 'pixel.png'), r.error?.message || r.data.map((x) => x.name).join(','));
r = await sb.auth.refreshSession();
t('refresh token', !r.error && r.data.session.access_token !== s1.access_token, r.error?.message);
const s2 = r.data.session;
r = await sb.auth.getUser();
t('getUser', !r.error && r.data.user.email.toLowerCase() === EMAIL.toLowerCase(), r.error?.message);
r = await sb.rpc('sm_session_heartbeat', { p_device_id: 'dev-test-1', p_device: {} });
t('rpc sm_session_heartbeat', !r.error && r.data?.ok, JSON.stringify(r.data ?? r.error?.message));

// second login (another device), then remote logout of it from the first
const mem2 = {}; const st2 = { getItem: (k) => mem2[k] ?? null, setItem: (k, v) => { mem2[k] = v; }, removeItem: (k) => { delete mem2[k]; } };
const sb2 = createClient(API, ANON, { auth: { storage: st2, persistSession: true, autoRefreshToken: false } });
r = await sb2.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
const other = r.data.session; const otherSid = JSON.parse(Buffer.from(other.access_token.split('.')[1], 'base64url')).session_id;
await sb2.rpc('sm_login_succeeded', { p_device_id: 'dev-test-2', p_device: { browser: 'Second', os: 'Linux' } });
r = await sb.rpc('sm_revoke_session', { p_session_id: otherSid });
t('remote logout of another device', !r.error && r.data === true, r.error?.message);
r = await sb2.from('books').insert({ slug: 'after-revoke', title: 'must fail' });
t('revoked device can no longer write', !!r.error, r.error?.message);
r = await sb2.auth.refreshSession();
t('revoked device cannot refresh', !!r.error, r.error?.message);
r = await sb2.storage.from(BUCKET).upload('tests/after.png', new Blob([png]), { upsert: true });
t('revoked device cannot upload', !!r.error, r.error?.message);

r = await sb.from('books').delete().eq('id', bookId);
t('admin delete book', !r.error, r.error?.message);
r = await sb.storage.from(BUCKET).remove(['tests/pixel.png']);
t('storage remove', !r.error && r.data.length === 1, r.error?.message);
r = await sb.auth.signOut();
t('signOut', !r.error, r.error?.message);
r = await sb.from('books').insert({ slug: 'after-logout', title: 'must fail' });
t('after logout: back to anon', !!r.error, r.error?.message);
const svc = createClient(API, SERVICE, { auth: { persistSession: false } });
r = await svc.from('sm_admin_sessions').select('session_id,logout_reason');
t('service key reads sm_admin_sessions', !r.error && r.data.length >= 2, r.error?.message || JSON.stringify(r.data.map((x) => x.logout_reason)));
r = await svc.storage.listBuckets();
t('service listBuckets', !r.error && r.data.some((b) => b.id === BUCKET && b.public), r.error?.message);
const bad = createClient(API, 'not-a-key', { auth: { persistSession: false } });
r = await bad.from('books').select('id');
t('wrong apikey rejected', !!r.error, r.error?.message);
r = await sb.functions.invoke('semantic-search', { body: { query: 'গাদীর' } });
const sem = r.error ? (await r.error?.context?.json?.())?.message || r.error.message : `${r.data?.results?.length ?? 0} results`;
t('functions/semantic-search answers (results with GEMINI_API_KEY + pgvector, a clear message without)', !!r.data?.results || /GEMINI_API_KEY|sm_semantic_search|search_query_cache/.test(sem), sem);
console.log(out.join('\n')); const n = out.filter((x) => x.startsWith('PASS')).length; console.log(`\n${n}/${out.length} passed`); process.exit(n === out.length ? 0 : 1);
