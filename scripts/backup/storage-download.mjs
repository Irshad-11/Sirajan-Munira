// Downloads every file of the Supabase Storage bucket(s) to a folder, byte for byte, and writes
// storage-manifest.json (bucket, path, size, type, sha256). Used by backup.sh.
// Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/backup/storage-download.mjs <out-folder>
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const out = process.argv[2];
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
if (!out || !url || !key) { console.error('usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node storage-download.mjs <out-folder>'); process.exit(1); }
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) console.warn('! no SUPABASE_SERVICE_ROLE_KEY: only public files that the anon key can list will be copied');
const sb = createClient(url, key, { auth: { persistSession: false } });

async function bucketsToCopy() {
  const wanted = (process.env.STORAGE_BUCKETS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const { data, error } = await sb.storage.listBuckets();
  if (error && !wanted.length) throw new Error(`cannot list buckets (${error.message}); set STORAGE_BUCKETS in backup.env`);
  const all = (data || []).map((b) => ({ id: b.id, public: !!b.public }));
  if (!wanted.length) return all;
  return wanted.map((id) => all.find((b) => b.id === id) || { id, public: true });
}

/** every file path in a bucket (folders are entries with id === null) */
async function listAll(bucket, prefix = '') {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`);
    for (const it of data || []) {
      const p = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id === null || (!it.metadata && !it.name.includes('.'))) files.push(...(await listAll(bucket, p)));
      else if (it.name !== '.emptyFolderPlaceholder') files.push({ path: p, size: it.metadata?.size ?? null, type: it.metadata?.mimetype ?? null, updated_at: it.updated_at ?? null });
    }
    if (!data || data.length < 1000) break;
  }
  return files;
}

const manifest = { created_at: new Date().toISOString(), source: url, buckets: [] };
let total = 0, bytes = 0, failed = 0;
for (const b of await bucketsToCopy()) {
  const files = await listAll(b.id);
  const entry = { id: b.id, public: b.public, files: [] };
  manifest.buckets.push(entry);
  console.log(`  ${b.id}: ${files.length} files`);
  let i = 0;
  for (const f of files) {
    i++;
    try {
      const { data, error } = await sb.storage.from(b.id).download(f.path);
      if (error) throw error;
      const buf = Buffer.from(await data.arrayBuffer());
      const dest = path.join(out, b.id, ...f.path.split('/'));
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, buf);
      entry.files.push({ ...f, size: buf.length, type: f.type || data.type || null, sha256: createHash('sha256').update(buf).digest('hex') });
      total++; bytes += buf.length;
      if (i % 25 === 0 || i === files.length) process.stdout.write(`\r    ${i}/${files.length}`);
    } catch (e) { failed++; console.warn(`\n  ! ${b.id}/${f.path}: ${e.message || e}`); }
  }
  if (files.length) process.stdout.write('\n');
}
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'storage-manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`✓ Storage: ${total} files, ${(bytes / 1048576).toFixed(1)} MB${failed ? `, ${failed} FAILED` : ''} → ${out}`);
if (failed) process.exitCode = 2;
