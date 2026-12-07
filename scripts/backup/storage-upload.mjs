// Uploads a backed-up Storage folder (from storage-download.mjs) into another Supabase — e.g. the local
// stack started by `supabase start`, or a new project. Creates missing buckets. Used by restore-local.sh.
// Usage: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=… node scripts/backup/storage-upload.mjs <backup>/storage
import { createClient } from '@supabase/supabase-js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const dir = process.argv[2];
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dir || !url || !key) { console.error('usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node storage-upload.mjs <storage-folder>'); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
const manifest = JSON.parse(await readFile(path.join(dir, 'storage-manifest.json'), 'utf8'));
let ok = 0, failed = 0;
for (const b of manifest.buckets) {
  const { error: be } = await sb.storage.createBucket(b.id, { public: b.public });
  if (be && !/exist/i.test(be.message)) console.warn(`  ! bucket ${b.id}: ${be.message}`);
  for (const f of b.files) {
    try {
      const buf = await readFile(path.join(dir, b.id, ...f.path.split('/')));
      const { error } = await sb.storage.from(b.id).upload(f.path, buf, { upsert: true, contentType: f.type || 'application/octet-stream' });
      if (error) throw error;
      ok++;
      if (ok % 25 === 0) process.stdout.write(`\r  ${ok} uploaded`);
    } catch (e) { failed++; console.warn(`\n  ! ${b.id}/${f.path}: ${e.message || e}`); }
  }
}
console.log(`\n✓ Storage restored: ${ok} files${failed ? `, ${failed} FAILED` : ''}`);
if (failed) process.exitCode = 2;
