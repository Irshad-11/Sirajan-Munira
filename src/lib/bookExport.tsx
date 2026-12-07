import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Printer, Download, Copy, Check, Link2, Loader2, Braces } from 'lucide-react';
import { Book, Heading, listHeadings } from './supabase';
import { docToMarkdown, docToPlainText, copyToClipboard, firstLineOf } from './richtext';

// ===========================================================================
// Book export: Print / PDF, Markdown download, Markdown copy, copy link.
// Shared by the Bookshelf cards (three-dot menu) and the Book page toolbar.
// ===========================================================================

function sanitizeFilename(s: string) {
  return s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80) || 'book';
}

function downloadBlob(text: string, filename: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Structured export: every finding with its ID, page, permalink and content in 3 forms. */
export function buildBookJson(book: Book, headings: Heading[]): string {
  const origin = window.location.origin;
  return JSON.stringify({
    schema: 'sirajan-munira/book-export@1',
    exported_at: new Date().toISOString(),
    book: {
      id: book.id, slug: book.slug, title: book.title, author: book.author, publisher: book.publisher, language: book.base_language,
      website_url: `${origin}/book/${encodeURIComponent(book.slug)}`,
      source_links: (book.source_links || []).map((l) => ({ label: l.label, url: l.url })),
    },
    findings_count: headings.length,
    findings: headings.map((h, i) => ({
      id: h.id, order: i + 1, level: h.level, pdf_page_number: h.page_number || null,
      permalink: `${origin}/book/${encodeURIComponent(book.slug)}#${h.id}`, find_url: `${origin}/f/${h.id}`,
      title: firstLineOf(h.content, 200), text: docToPlainText(h.content), markdown: docToMarkdown(h.content), content: h.content,
      updated_at: h.updated_at,
    })),
  }, null, 1);
}

export function buildBookMarkdown(book: Book, headings: Heading[]): string {
  const lines: string[] = [];
  lines.push(`# ${book.title}`);
  if (book.author) lines.push(`**Author:** ${book.author}`);
  if (book.publisher) lines.push(`**Publisher:** ${book.publisher}`);
  if (book.base_language) lines.push(`**Language:** ${book.base_language}`);
  lines.push('');
  if (book.source_links?.length) {
    lines.push('## Sources');
    book.source_links.forEach((l) => lines.push(`- [${l.label}](${l.url})`));
    lines.push('');
  }
  lines.push(`**Book ID:** \`${book.id}\``, `**Total findings:** ${headings.length}`, '');
  lines.push('> Every finding has a unique **ID**. Paste it in the site search (or open `/f/<ID>`) to land on the exact heading.', '');
  lines.push('---', '');
  headings.forEach((h, i) => {
    lines.push(`<!-- finding ${i + 1}/${headings.length} -->`, `**ID:** \`${h.id}\``);
    lines.push(`**PDF page:** ${h.page_number || 'not recorded'}`, `**Link:** ${window.location.origin}/book/${encodeURIComponent(book.slug)}#${h.id}`, '');
    lines.push(docToMarkdown(h.content), '', '---', '');
  });
  return lines.join('\n');
}

function escHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inlineToHtml(nodes: any[] = []): string {
  return nodes.map((n: any) => {
    if (n.type === 'hardBreak') return '<br>';
    if (n.type !== 'text') return '';
    let t = escHtml(n.text || '');
    const m = n.marks || [];
    if (m.some((x: any) => x.type === 'bold')) t = `<strong>${t}</strong>`;
    if (m.some((x: any) => x.type === 'italic')) t = `<em>${t}</em>`;
    if (m.some((x: any) => x.type === 'underline')) t = `<u>${t}</u>`;
    if (m.some((x: any) => x.type === 'code')) t = `<code>${t}</code>`;
    const hl = m.find((x: any) => x.type === 'highlight');
    if (hl) t = `<mark style="background:${escHtml(hl.attrs?.color || '#fff3a3')}">${t}</mark>`;
    const lnk = m.find((x: any) => x.type === 'link');
    if (lnk?.attrs?.href) t = `<a href="${escHtml(lnk.attrs.href)}">${t}</a>`;
    return t;
  }).join('');
}

function nodeToHtml(n: any): string {
  if (!n) return '';
  const kids = () => (n.content || []).map(nodeToHtml).join('');
  switch (n.type) {
    case 'doc': return kids();
    case 'paragraph': return `<p>${inlineToHtml(n.content) || '&#8203;'}</p>`;
    case 'heading': { const lv = n.attrs?.level || 1; return `<h${lv}>${inlineToHtml(n.content)}</h${lv}>`; }
    case 'blockquote': return `<blockquote>${kids()}</blockquote>`;
    case 'bulletList': return `<ul>${(n.content || []).map((li: any) => `<li>${(li.content || []).map(nodeToHtml).join('')}</li>`).join('')}</ul>`;
    case 'orderedList': return `<ol>${(n.content || []).map((li: any) => `<li>${(li.content || []).map(nodeToHtml).join('')}</li>`).join('')}</ol>`;
    case 'horizontalRule': return '<hr>';
    case 'accordion': return `<div class="acc"><div class="acc-title">${escHtml(n.attrs?.title || 'Details')}</div>${kids()}</div>`;
    case 'annotatedImage': {
      const src = n.attrs?.annotationSrc || n.attrs?.src;
      if (!src) return '';
      return `<figure class="doc-img"><img src="${escHtml(src)}" alt="${escHtml(n.attrs?.alt || '')}" /></figure>`;
    }
    default: return Array.isArray(n.content) ? kids() : '';
  }
}

/** Who compiled and translated the findings (shown on the printed cover, colophon and footer). */
export const FINDINGS_AUTHOR = 'Irshad Hossain';
export const SITE_NAME = 'Sirājan Munīrā';

/** Source link as printed: the label as a link, and the full raw address under it so it can be read on paper. */
function sourceLinkHtml(l: { label: string; url: string }) {
  const u = escHtml(l.url);
  return `<li><a href="${u}">${escHtml(l.label || l.url)}</a><span class="raw"><a href="${u}">${u}</a></span></li>`;
}

export function buildPrintHtml(book: Book, headings: Heading[]): string {
  const origin = window.location.origin;
  const bookUrl = `${origin}/book/${encodeURIComponent(book.slug)}`;
  const bookUrlShown = `${origin}/book/${book.slug}`; // readable (Bengali slugs not percent-encoded)
  const printDate = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const title = escHtml(book.title);

  const tocRows = headings.map((h, i) => {
    const t = docToPlainText(h.content).slice(0, 90);
    return `<tr><td class="toc-sl">${i + 1}</td><td class="toc-title">${escHtml(t)}${t.length >= 90 ? '&hellip;' : ''}</td>` +
      `<td class="toc-pg">${h.page_number ? escHtml(String(h.page_number)) : '&mdash;'}</td><td class="toc-pg toc-here" data-for="f-${i}">&hellip;</td></tr>`;
  }).join('');

  const metaRows = [
    `<tr><td>Book</td><td>${title}</td></tr>`,
    book.author ? `<tr><td>Original author</td><td>${escHtml(book.author)}</td></tr>` : '',
    `<tr><td>Findings by</td><td>${FINDINGS_AUTHOR} (selection and Bengali translation)</td></tr>`,
    book.publisher ? `<tr><td>Publisher</td><td>${escHtml(book.publisher)}</td></tr>` : '',
    book.base_language ? `<tr><td>Original language</td><td>${escHtml(book.base_language)}</td></tr>` : '',
    `<tr><td>Total findings</td><td>${headings.length}</td></tr>`,
    `<tr><td>Book ID</td><td><code>${escHtml(book.id)}</code></td></tr>`,
    `<tr><td>Online</td><td><a href="${escHtml(bookUrl)}">${escHtml(bookUrlShown)}</a></td></tr>`,
  ].join('');

  const sources = book.source_links?.length
    ? `<h3>Sources &mdash; the original book</h3><ul class="source-list">${book.source_links.map(sourceLinkHtml).join('')}</ul>`
    : '';
  const detailImgs = book.detail_image_urls?.length
    ? `<h3>Images</h3><div class="detail-imgs">${book.detail_image_urls.map((u) => `<img src="${escHtml(u)}" alt="" />`).join('')}</div>`
    : '';
  const findings = headings.map((h, i) => `<section class="finding" id="f-${i}">
      <div class="finding-page"><span>Finding ${i + 1}</span>${h.page_number ? `<span>Original book PDF page ${escHtml(String(h.page_number))}</span>` : '<span>Original PDF page not recorded</span>'}</div>
      <div class="finding-content">${nodeToHtml(h.content)}</div>
      <div class="finding-id">ID ${escHtml(h.id)}</div></section>`).join('');
  const logo = `${origin}/icons/logo-sketch.png`;

  return `<!DOCTYPE html><html lang="bn"><head><meta charset="UTF-8"><title>${title} &mdash; findings by ${FINDINGS_AUTHOR}</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600&family=Lora:ital,wght@0,400;0,600;1,400&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
@page{margin:2cm 2.3cm;size:A4;
  @bottom-center{content:counter(page) " / " counter(pages);font:8pt 'Lora',Georgia,serif;color:#888}
  @bottom-left{content:"${SITE_NAME} \\00B7  findings by ${FINDINGS_AUTHOR}";font:7pt 'Lora',Georgia,serif;color:#aaa}}
@page:first{@bottom-center{content:none}@bottom-left{content:none}}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:'Lora','Hind Siliguri',Georgia,serif;font-size:11pt;line-height:1.7;color:#1a1a1a;overflow-wrap:anywhere}
/* nothing may be wider than the page, or Chrome shrinks the whole printout (and the page numbers in the contents would drift) */
table{table-layout:fixed}td,th,a,code{overflow-wrap:anywhere;word-break:break-word}
@media screen{body{width:16.4cm;margin:1.5cm auto;background:#fff}.cover{height:25.7cm}}
h1,h2,h3,h4{font-weight:600;line-height:1.3}
p{margin:.35em 0} blockquote{border-left:3px solid #a4501f;margin:.5em 0;padding:.2em .8em;color:#555}
ul,ol{padding-left:1.4em;margin:.3em 0} hr{border:none;border-top:1px solid #ddd;margin:.5em 0} a{color:#a4501f}
figure.doc-img{margin:.6em 0} figure.doc-img img{max-width:100%;height:auto;display:block}
.acc{border:1px solid #ddd;padding:.3em .6em;margin:.5em 0}.acc-title{font-weight:600}
/* ---- cover ---- */
.cover{position:relative;height:25.6cm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;page-break-after:always;padding:1.1cm .9cm .9cm;border:1.5pt solid #a4501f;outline:.5pt solid #a4501f;outline-offset:-5pt}
.cover::before,.cover::after{content:"";position:absolute;left:50%;width:4.5cm;height:1px;transform:translateX(-50%);background:linear-gradient(90deg,transparent,#c9874a,transparent)}
.cover::before{top:.55cm}.cover::after{bottom:.55cm}
.cv-top{display:flex;flex-direction:column;align-items:center;gap:.15cm}
.cv-logo{width:1.9cm;height:1.9cm;object-fit:contain}
.cv-site{font-size:10pt;letter-spacing:.22em;text-transform:uppercase;color:#a4501f}
.cv-imprint{font-size:8pt;color:#888;letter-spacing:.08em}
.cv-mid{display:flex;flex-direction:column;align-items:center;gap:.3cm}
.cv-cover{max-width:7.2cm;max-height:9.5cm;width:auto;height:auto;box-shadow:0 .2cm .5cm rgba(0,0,0,.25);border:1px solid #eee}
.cv-kicker{font-size:8.5pt;letter-spacing:.2em;text-transform:uppercase;color:#888}
.cover h1{font-size:23pt;line-height:1.3;max-width:13cm}
.cv-author{font-size:12pt;color:#444}.cv-author small{display:block;font-size:7.5pt;letter-spacing:.16em;text-transform:uppercase;color:#999}
.cv-credit{display:flex;flex-direction:column;align-items:center;gap:.08cm;padding:.3cm .9cm;border-top:1px solid #e3c9ad;border-bottom:1px solid #e3c9ad}
.cv-credit small{font-size:7.5pt;letter-spacing:.18em;text-transform:uppercase;color:#a4501f}
.cv-credit b{font-size:14pt}
.cv-credit span{font-size:8.5pt;color:#777}
.cv-bottom{font-size:8.5pt;color:#777;line-height:1.6}.cv-bottom a{color:#a4501f;text-decoration:none}
/* ---- inner pages ---- */
.page{page-break-after:always;padding-top:.6cm}.page h2{font-size:13pt;border-bottom:1px solid #ccc;padding-bottom:.3rem;margin-bottom:.7rem}
.page h3{font-size:9pt;text-transform:uppercase;letter-spacing:.06em;margin:.9rem 0 .3rem}
.meta{width:100%;border-collapse:collapse;font-size:10pt}.meta td{padding:.3rem .5rem;border-bottom:1px solid #eee;vertical-align:top}.meta td:first-child{font-weight:600;width:30%;color:#555}
.meta code{font-size:8.5pt}
.source-list{font-size:9.5pt;list-style:none;padding:0}.source-list li{margin:.35rem 0;padding-left:.9rem;position:relative}.source-list li::before{content:"\\2022";position:absolute;left:0;color:#a4501f}
.source-list .raw{display:block;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:7.5pt;color:#555;word-break:break-all;overflow-wrap:anywhere}.source-list .raw a{color:#555;text-decoration:none}
.detail-imgs{display:flex;flex-wrap:wrap;gap:.6rem}.detail-imgs img{max-width:48%;height:auto}
.toc{width:100%;border-collapse:collapse;font-size:9.5pt}.toc th{background:#f5f5f5;padding:.35rem .5rem;text-align:left;border:1px solid #ddd;font-size:7.5pt;text-transform:uppercase;vertical-align:bottom;line-height:1.3}
.toc td{padding:.3rem .5rem;border:1px solid #eee;vertical-align:top}.toc-sl{width:6%;text-align:center;color:#999}.toc-pg{width:15%;text-align:center;color:#666}
.toc th.toc-pg{text-align:center}.toc-note{margin-top:.5rem;font-size:8pt;color:#888}
.finding{padding:.6cm 0;border-bottom:1px solid #e2e2e2;page-break-inside:avoid}.finding:last-child{border-bottom:none}
.finding-page{display:flex;justify-content:space-between;gap:1rem;font-size:7.5pt;font-weight:700;color:#999;text-transform:uppercase;letter-spacing:.12em;margin-bottom:.3rem}
.finding-id{margin-top:.35rem;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:7pt;color:#aaa}
.finding-content h1{font-size:15pt}.finding-content h2{font-size:13pt}.finding-content h3{font-size:11.5pt}
.citation{page-break-before:always;padding-top:.8cm;font-size:9pt;color:#555;line-height:1.8}.citation h2{font-size:12pt;color:#1a1a1a;margin-bottom:.5rem}
</style></head><body>
<div class="cover">
  <div class="cv-top"><img class="cv-logo" src="${escHtml(logo)}" alt="" /><span class="cv-site">${SITE_NAME}</span><span class="cv-imprint">an imprint of Safeenah</span></div>
  <div class="cv-mid">
    ${book.cover_image_url ? `<img class="cv-cover" src="${escHtml(book.cover_image_url)}" alt="" />` : ''}
    <span class="cv-kicker">Findings from</span>
    <h1>${title}</h1>
    ${book.author ? `<p class="cv-author"><small>Original author</small>${escHtml(book.author)}</p>` : ''}
    <div class="cv-credit"><small>Findings &middot; selection &amp; Bengali translation</small><b>${FINDINGS_AUTHOR}</b><span>Author of the findings &middot; ${SITE_NAME}</span></div>
  </div>
  <div class="cv-bottom">${headings.length} findings${book.publisher ? ` &middot; ${escHtml(book.publisher)}` : ''}<br/><a href="${escHtml(bookUrl)}">${escHtml(bookUrlShown.replace(/^https?:\/\//, ''))}</a><br/>Printed ${printDate}</div>
</div>
<div class="page"><h2>Book details</h2><table class="meta">${metaRows}</table>${sources}${detailImgs}</div>
<div class="page"><h2>Table of contents</h2><table class="toc"><thead><tr><th class="toc-sl">#</th><th>Finding</th><th class="toc-pg">Original Book PDF Page Number</th><th class="toc-pg">Page in this PDF</th></tr></thead><tbody>${tocRows}</tbody></table>
<p class="toc-note">&ldquo;Original Book PDF Page Number&rdquo; is the page of the original book&rsquo;s PDF (see Sources). &ldquo;Page in this PDF&rdquo; is the page of this printout, shown at the bottom of every page.</p></div>
<div class="findings">${findings}</div>
<div class="citation"><h2>About these findings</h2>
<p>Findings selected from <strong>${title}</strong>${book.author ? ` by ${escHtml(book.author)}` : ''} and translated into Bengali by <strong>${FINDINGS_AUTHOR}</strong>, the author of the findings.</p>
<p>Published on <strong>${SITE_NAME}</strong> (an imprint of Safeenah): <a href="${escHtml(bookUrl)}">${escHtml(bookUrlShown)}</a></p>
${book.source_links?.length ? `<p>Original book: ${book.source_links.map((l) => `${escHtml(l.label)} &mdash; <a href="${escHtml(l.url)}">${escHtml(l.url)}</a>`).join('<br/>')}</p>` : ''}
<p>Each finding carries its ID; open ${escHtml(origin)}/f/&lt;ID&gt; to see it online. Printed on ${printDate}.</p></div>
<script>
// Work out on which page of this printout each finding lands, using the same page size and margins as @page
// (A4, 2cm top/bottom), then fill the "Page in this PDF" column and open the print dialog.
(function(){
  var CM=96/2.54, PAGE_H=(29.7-4)*CM;
  function pagesOf(el){ return Math.max(1, Math.ceil((el.offsetHeight - 1) / PAGE_H)); }
  function paginate(){
    var page=1; // the cover
    var blocks=document.querySelectorAll('body > .page');
    for(var i=0;i<blocks.length;i++){ page+=pagesOf(blocks[i]); }
    page+=1; var used=0;
    var fs=document.querySelectorAll('.finding');
    for(var k=0;k<fs.length;k++){
      var h=fs[k].offsetHeight;
      if(h<=PAGE_H){ if(used>0 && used+h>PAGE_H){ page++; used=0; } fs[k].setAttribute('data-page', page); used+=h; }
      else { fs[k].setAttribute('data-page', page); used+=h; while(used>PAGE_H){ page++; used-=PAGE_H; } }
    }
    var cells=document.querySelectorAll('.toc-here');
    for(var c=0;c<cells.length;c++){ var f=document.getElementById(cells[c].getAttribute('data-for')); cells[c].textContent=f?f.getAttribute('data-page'):''; }
  }
  function go(){ paginate(); if(!window.__noAutoPrint) setTimeout(function(){ window.print(); }, 250); }
  var imgs=[].slice.call(document.images).map(function(im){ return im.complete?Promise.resolve():new Promise(function(r){ im.onload=im.onerror=r; }); });
  var fonts=(document.fonts&&document.fonts.ready)?document.fonts.ready:Promise.resolve();
  window.onload=function(){ Promise.race([Promise.all(imgs.concat([fonts])), new Promise(function(r){ setTimeout(r, 2500); })]).then(go); };
})();
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Hook: shared actions + busy/notice state
// ---------------------------------------------------------------------------

export type ExportAction = 'print' | 'download' | 'json' | 'copy' | 'link';

export function useBookExport(book: Book, preloaded?: Heading[] | null) {
  const [busy, setBusy] = useState<ExportAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const flash = (msg: string) => {
    setNotice(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), 2200);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const allHeadings = async () => preloaded ?? (await listHeadings(book.id));

  const run = async (action: ExportAction) => {
    if (busy) return;
    if (action === 'link') {
      const ok = await copyToClipboard(`${window.location.origin}/book/${book.slug}`);
      flash(ok ? 'Link copied' : 'Could not copy');
      return;
    }
    // Open the print window synchronously (inside the click) so popup
    // blockers allow it, then fill it once the findings are fetched.
    const win = action === 'print' ? window.open('', '_blank') : null;
    if (action === 'print') {
      if (!win) { flash('Allow pop-ups to print'); return; }
      win.document.write('<p style="font-family:sans-serif;padding:2rem;color:#555">Preparing the print view…</p>');
    }
    setBusy(action);
    try {
      const headings = await allHeadings();
      if (action === 'print' && win) {
        win.document.open();
        win.document.write(buildPrintHtml(book, headings));
        win.document.close();
      } else if (action === 'download') {
        downloadBlob(buildBookMarkdown(book, headings), `${sanitizeFilename(book.title)}.md`, 'text/markdown');
        flash('Markdown downloaded');
      } else if (action === 'json') {
        downloadBlob(buildBookJson(book, headings), `${sanitizeFilename(book.title)}.json`, 'application/json');
        flash('JSON downloaded');
      } else if (action === 'copy') {
        const ok = await copyToClipboard(buildBookMarkdown(book, headings));
        flash(ok ? 'Markdown copied' : 'Copy failed — try Download');
      }
    } catch {
      win?.close();
      flash('Could not load the findings. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return { run, busy, notice };
}

// ---------------------------------------------------------------------------
// Toolbar (book page) — every option visible
// ---------------------------------------------------------------------------

export function BookExportBar({ book, className, extra }: { book: Book; className?: string; extra?: React.ReactNode }) {
  const { run, busy, notice } = useBookExport(book);
  const item = (action: ExportAction, icon: React.ReactNode, label: string) => (
    <button type="button" className="bx-btn" onClick={() => run(action)} disabled={!!busy} aria-busy={busy === action}>
      {busy === action ? <Loader2 size={14} className="spin" /> : icon}
      <span>{label}</span>
    </button>
  );
  return (
    <div className={`bx-bar no-print ${className || ''}`} role="toolbar" aria-label="Book actions">
      {item('print', <Printer size={14} />, 'Print / PDF')}
      {item('download', <Download size={14} />, 'Download .md')}
      {item('json', <Braces size={14} />, 'Download .json')}
      {item('copy', <Copy size={14} />, 'Copy Markdown')}
      {item('link', <Link2 size={14} />, 'Copy link')}
      {extra}
      <span className="bx-notice" role="status" aria-live="polite">
        {notice && <><Check size={13} /> {notice}</>}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Three-dot menu (cards)
// ---------------------------------------------------------------------------

export function BookExportMenu({ book }: { book: Book }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<React.CSSProperties>({});
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { run, busy, notice } = useBookExport(book);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); } };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    menuRef.current?.querySelector('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
    };
  }, [open]);

  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const w = 210, h = 212;
      setStyle({
        position: 'fixed', zIndex: 9999,
        left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)),
        top: r.bottom + h > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4,
        width: w,
      });
    }
    setOpen((v) => !v);
  };

  const pick = (a: ExportAction) => { setOpen(false); run(a); };

  return (
    <>
      <button ref={btnRef} type="button" className="bx-dots" onClick={toggle} aria-haspopup="menu" aria-expanded={open}
        aria-label={`More options for ${book.title}`}>
        {busy ? <Loader2 size={15} className="spin" /> : <MoreVertical size={15} />}
      </button>
      {notice && <span className="bx-toast" role="status">{notice}</span>}
      {open && createPortal(
        <div ref={menuRef} className="bx-menu" style={style} role="menu">
          <button role="menuitem" onClick={() => pick('print')}><Printer size={13} /> Print / PDF</button>
          <button role="menuitem" onClick={() => pick('download')}><Download size={13} /> Download Markdown</button>
          <button role="menuitem" onClick={() => pick('json')}><Braces size={13} /> Download JSON</button>
          <button role="menuitem" onClick={() => pick('copy')}><Copy size={13} /> Copy Markdown</button>
          <button role="menuitem" onClick={() => pick('link')}><Link2 size={13} /> Copy link</button>
        </div>,
        document.body
      )}
    </>
  );
}