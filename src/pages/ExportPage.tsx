import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Loader2, Check, ExternalLink, Package } from 'lucide-react';
import { Book, listBooks } from '../lib/supabase';
import { makeZip } from '../lib/zip';
import { CopyBtn, Crumbs } from './qna/parts';
import '../styles/qna.css';

const FORMATS: { id: string; ext: string; label: string; hint: string }[] = [
  { id: 'txt', ext: 'txt', label: 'Raw text (.txt)', hint: 'পুরো বই এক ফাইলে, প্রতিটি finding-এর ID, পৃষ্ঠা, link সহ' },
  { id: 'md', ext: 'md', label: 'Markdown (.md)', hint: 'পড়া ও নোটের জন্য, ID সহ' },
  { id: 'json', ext: 'json', label: 'Structured JSON', hint: 'প্রতিটি finding আলাদা object, citation সহ' },
  { id: 'meta', ext: 'meta.json', label: 'শুধু meta info (.json)', hint: 'ID, শিরোনাম, পৃষ্ঠা, link; মূল লেখা ছাড়া, ছোট ফাইল' },
];

export default function ExportPage() {
  const origin = window.location.origin;
  const [books, setBooks] = useState<Book[]>([]);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState('');
  const [fmt, setFmt] = useState<Set<string>>(new Set(['txt', 'meta']));
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [done, setDone] = useState('');
  useEffect(() => { listBooks({ includeHidden: false }).then(setBooks).catch(() => setBooks([])); }, []);

  const keys = useMemo(() => {
    const t = typed.split(/[\n,\s]+/).map((x) => x.trim()).filter(Boolean);
    return [...new Set([...pick, ...t])];
  }, [pick, typed]);
  const toggle = (s: string) => setPick((p) => { const n = new Set(p); n.has(s) ? n.delete(s) : n.add(s); return n; });
  const toggleFmt = (s: string) => setFmt((p) => { const n = new Set(p); n.has(s) ? n.delete(s) : n.add(s); return n; });

  const serverUrl = `${origin}/bulk.zip?books=${encodeURIComponent(keys.join(','))}&formats=${[...fmt].join(',')}`;

  const run = async () => {
    setBusy(true); setDone(''); setLog([]);
    const files: { name: string; data: string }[] = []; const manifest: any[] = []; const bad: string[] = [];
    for (const k of keys) {
      const book = books.find((b) => b.slug === k || b.id === k);
      const slug = book?.slug || k;
      let alias = slug;
      for (const f of FORMATS.filter((x) => fmt.has(x.id))) {
        try {
          const r = await fetch(`${origin}/book/${encodeURIComponent(slug)}/${f.id === 'meta' ? 'meta.json' : 'full.' + f.ext}`);
          if (!r.ok) throw new Error(String(r.status));
          const text = await r.text();
          if (f.id === 'meta') { try { alias = JSON.parse(text).book.alias || alias; } catch { /* ignore */ } }
          files.push({ name: `${slug}/${slug}.${f.ext}`, data: text });
          setLog((l) => [...l, `✓ ${slug}.${f.ext}`]);
        } catch { bad.push(`${slug} (${f.ext})`); setLog((l) => [...l, `✗ ${slug}.${f.ext} পাওয়া যায়নি`]); }
      }
      manifest.push({ key: slug, id: book?.id || null, title: book?.title || null });
    }
    if (!files.length) { setBusy(false); setDone('কোনো ফাইল পাওয়া যায়নি। slug বা ID ঠিক আছে কিনা দেখুন।'); return; }
    files.unshift({ name: 'manifest.json', data: JSON.stringify({ schema: 'sirajan-munira/bulk@1', site: origin, generated_at: new Date().toISOString(), formats: [...fmt], books: manifest, failed: bad }, null, 1) });
    const url = URL.createObjectURL(makeZip(files));
    const a = document.createElement('a'); a.href = url; a.download = 'sirajan-munira-books.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    setBusy(false); setDone(`${files.length - 1}টি ফাইল zip হয়েছে${bad.length ? `, ${bad.length}টি পাওয়া যায়নি` : ''}।`);
  };

  const B = books[0]?.slug || 'book-slug';
  const EP: { group: string; rows: { path: string; what: string }[] }[] = [
    { group: 'একটি বই', rows: [
      { path: `/book/${B}/full.txt`, what: 'পুরো বই একটি raw text ফাইলে (শুরুতে meta, প্রতিটি finding-এ ID, শেষে END OF BOOK)' },
      { path: `/book/${B}/full.md`, what: 'পুরো বই Markdown-এ, ID সহ' },
      { path: `/book/${B}/full.json`, what: 'পুরো বই structured JSON, citation সহ' },
      { path: `/book/${B}/meta.json`, what: 'শুধু ID, শিরোনাম, পৃষ্ঠা, link (হালকা)' },
      { path: `/book/${B}/download`, what: 'full.txt ফাইল হিসেবে নামানো (?format=json দিলে JSON)' },
      { path: `/book/${B}/part-1.txt`, what: 'বই ছোট অংশে (AI-র জন্য), শেষে NEXT লিংক' },
      { path: `/book/${B}/index.tsv`, what: 'প্রতি finding এক লাইন: ID, শিরোনাম, পৃষ্ঠা' },
    ] },
    { group: 'একাধিক বই (bulk)', rows: [
      { path: `/bulk.zip?books=${B},other-slug&formats=txt,json,md,meta`, what: 'slug বা book ID দিয়ে zip। সব বইয়ের জন্য ?all=1 (সার্ভারের সীমা প্রায় ৪ MB, বড় হলে উপরের বোতামে browser-এ বানান)' },
    ] },
    { group: 'একটি finding', rows: [
      { path: '/f/<ID>', what: 'ব্রাউজারে ওই finding-এর হেডিংয়ে নিয়ে যায়' },
      { path: '/f/<ID>.txt', what: 'ওই finding শুধু text হিসেবে (AI-র জন্য)' },
    ] },
    { group: 'AI-কে এক লিংকে প্রশ্ন (ChatGPT, Gemini, Claude)', rows: [
      { path: `/ai/ask/${encodeURIComponent('গাদীরে খুম')}`, what: 'প্রশ্ন লিংকের ভেতরেই; অর্থ মিলিয়ে সেরা findings পুরো লেখা, বই, পৃষ্ঠা ও ID সহ plain text-এ। ?page=2 দিলে পরের অংশ' },
      { path: `/ai/ask/${encodeURIComponent('cloak hadith')}`, what: 'ইংরেজিতে প্রশ্ন করলেও বাংলা findings আসে' },
      { path: '/ai/catalog.txt', what: 'সব বইয়ের সব finding এক তালিকায়: ID | পৃষ্ঠা | শিরোনাম' },
      { path: '/ai.txt', what: 'AI-র জন্য ছোট নির্দেশিকা' },
    ] },
    { group: 'সার্চ ও যাচাই', rows: [
      { path: `/ai-integration/search?q=${encodeURIComponent('কারবালা')}`, what: 'সব বইয়ে খোঁজা (JSON), relevance অনুযায়ী সাজানো; &book=, &limit=, &offset= দেওয়া যায়' },
      { path: `/ai-integration/verify?text=${encodeURIComponent('আমি যার মাওলা')}`, what: 'কোনো উদ্ধৃতি বইয়ে আছে কিনা মেলানো (exact / partial / no match)' },
      { path: '/index.tsv', what: 'সব বইয়ের তালিকা ও লিংক' },
      { path: '/llms.txt', what: 'AI-র শুরুর নির্দেশিকা' },
      { path: '/openapi.json', what: 'Custom GPT বা agent-এর জন্য API বিবরণ' },
    ] },
    { group: 'কালেকশন', rows: [
      { path: '/collections/<id>.txt', what: 'কালেকশন text-এ' },
      { path: '/collections/<id>.json?full=1', what: 'কালেকশন JSON-এ, ?full=1 দিলে পুরো লেখা সহ' },
    ] },
    { group: 'প্রশ্নোত্তর (Q&A)', rows: [
      { path: '/qna.txt', what: 'সব প্রশ্ন ও উত্তর raw text-এ (উত্তরদাতা, ফেরকা, ID সহ)' },
      { path: '/qna.json', what: 'সব প্রশ্ন, উত্তর, উত্তরদাতার profile, importance structured JSON-এ' },
      { path: '/qna/index.tsv', what: 'প্রশ্নের তালিকা: ID, শিরোনাম, বিষয়, ট্যাগ' },
      { path: '/qna/q/<প্রশ্নের ID>.txt', what: 'একটি প্রশ্ন ও তার সব উত্তর (.json-ও হয়)' },
      { path: '/qna/q/<প্রশ্নের ID>/thread.txt', what: 'পুরো আলোচনা: প্রশ্ন, সব উত্তর, সব follow-up ও reply, attachment (.md ও .json-ও হয়)। AI দিয়ে বিশ্লেষণের জন্য সবচেয়ে ভালো' },
      { path: '/qna/ai.txt', what: 'AI দিয়ে প্রশ্নোত্তর বিশ্লেষণের নির্দেশিকা' },
    ] },
  ];

  return (
    <div className="qn-page">
      <Crumbs items={[{ to: '/', label: 'Home' }, { label: 'Export ও Endpoints' }]} />
      <h1 className="qn-h1">Export ও Endpoints</h1>
      <p className="qn-lead">পুরো বই বা অনেক বই একসাথে নামান, আর সব URL কীভাবে কাজে লাগাবেন তা এখানে দেখুন। প্রতিটি finding-এর একটি ID থাকে, তাই নামানো ফাইল থেকেও যেকোনো লেখা সাইটে খুঁজে পাওয়া যায়। AI Agent-এর জন্য নিয়ম <Link to="/ai-integration">AI Integration</Link> পাতায়।</p>

      <section className="qn-box ex-box" aria-labelledby="ex-bulk">
        <h2 id="ex-bulk" className="ex-h"><Package size={17} /> একসাথে অনেক বই নামান</h2>
        <div className="ex-grid">
          <div>
            <p className="qn-lbl">বই বাছুন</p>
            <div className="ex-books">
              {books.length === 0 && <small>বই লোড হচ্ছে…</small>}
              {books.map((b) => <label key={b.id} className="qn-check"><input type="checkbox" checked={pick.has(b.slug)} onChange={() => toggle(b.slug)} /> {b.title}</label>)}
            </div>
            <button className="qn-btn" onClick={() => setPick(pick.size === books.length ? new Set() : new Set(books.map((b) => b.slug)))}>{pick.size === books.length ? 'সব বাদ দিন' : 'সব বই'}</button>
            <label className="ex-lab">অথবা slug / book ID লিখুন (কমা বা নতুন লাইনে আলাদা করে)
              <textarea rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={'shawahid-al-tanzil-…\na0000000-0000-4000-…'} />
            </label>
          </div>
          <div>
            <p className="qn-lbl">কী কী ফাইল চান</p>
            {FORMATS.map((f) => <label key={f.id} className="qn-check ex-fmt"><input type="checkbox" checked={fmt.has(f.id)} onChange={() => toggleFmt(f.id)} /><span><b>{f.label}</b><small>{f.hint}</small></span></label>)}
          </div>
        </div>
        <div className="qn-actions">
          <button className="qn-btn qn-btn--primary" disabled={busy || !keys.length || !fmt.size} onClick={run}>{busy ? <Loader2 size={14} className="spin" /> : <Download size={14} />} Zip নামান ({keys.length}টি বই)</button>
          {keys.length > 0 && <CopyBtn text={serverUrl} label="সার্ভার zip link" />}
          {done && <span className="qn-msg"><Check size={13} /> {done}</span>}
        </div>
        {log.length > 0 && <pre className="ex-log">{log.slice(-8).join('\n')}</pre>}
      </section>

      <h2 className="qn-h2">সব endpoint</h2>
      <p className="qn-lead">সবগুলোই সাধারণ GET। ব্রাউজারে সরাসরি খোলা যায়, <code>curl</code> বা কোনো AI-র browsing দিয়েও চলে। <b>Copy</b> চাপলে পুরো URL কপি হবে।</p>
      {EP.map((g) => (
        <section key={g.group} className="ex-group">
          <h3>{g.group}</h3>
          {g.rows.map((r) => (
            <div key={r.path} className="ex-row">
              <code>{origin}{r.path}</code>
              <span>{r.what}</span>
              <span className="ex-act">
                <CopyBtn text={origin + r.path} label="Copy" />
                {!/[<>]/.test(r.path) && <a className="qn-btn" href={r.path} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> খুলুন</a>}
              </span>
            </div>
          ))}
        </section>
      ))}

      <h2 className="qn-h2">কয়েকটি উদাহরণ</h2>
      <pre className="ex-code">{`# একটি বই raw text-এ নামান
curl -O ${origin}/book/${B}/full.txt

# ২টি বই, text আর meta একসাথে zip-এ
curl -o books.zip "${origin}/bulk.zip?books=${B},other-slug&formats=txt,meta"

# সব প্রশ্নোত্তর JSON-এ
curl ${origin}/qna.json

# একটি finding-এর ID থেকে সরাসরি লেখা
curl ${origin}/f/<ID>.txt`}</pre>
    </div>
  );
}
