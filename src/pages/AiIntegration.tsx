import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Check, Copy, Download, ExternalLink, FileJson, FileText, FlaskConical, Info, Layers, Search, ShieldCheck, Wand2 } from 'lucide-react';
import { Book, Category, listBooks, listCategories } from '../lib/supabase';
import { copyToClipboard } from '../lib/richtext';
import { GENAI_APPS, aiUrls, bookAiUrls, bookPrompt, collectionAiUrls, collectionPrompt, generalPrompt, searchPrompt, siteOrigin } from '../lib/ai';
import { AiLogoCycle, AppLogo, AskAiTool } from '../components/AiBits';
import { useAdmin } from '../lib/context';

function CopyChip({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button type="button" className="aii-chip" onClick={async () => { setOk(await copyToClipboard(text)); clearTimeout(t.current); t.current = setTimeout(() => setOk(false), 1800); }}>
      {ok ? <Check size={13} /> : <Copy size={13} />} {ok ? 'Copied' : label}
    </button>
  );
}

function Code({ children, copy }: { children: string; copy?: string }) {
  return (
    <div className="aii-code"><code>{children}</code><CopyChip text={copy ?? children} /></div>
  );
}

// ---------------------------------------------------------------------------
// Prompt studio: choose a task → get a ready prompt with a placeholder.
// ---------------------------------------------------------------------------
type Mode = 'book' | 'search' | 'topic' | 'general';

function PromptStudio({ books, cats }: { books: Book[]; cats: Category[] }) {
  const [mode, setMode] = useState<Mode>('book');
  const [slug, setSlug] = useState('');
  const [catId, setCatId] = useState('');
  const [scope, setScope] = useState('');
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState(false);
  const origin = siteOrigin();
  useEffect(() => { if (!slug && books[0]) setSlug(books[0].slug); }, [books, slug]);
  useEffect(() => { if (!catId && cats[0]) setCatId(cats[0].id); }, [cats, catId]);
  useEffect(() => setCopied(false), [mode, slug, catId, q, scope]);

  const book = books.find((b) => b.slug === slug);
  const cat = cats.find((c) => c.id === catId);
  const prompt = useMemo(() => {
    if (mode === 'book' && book) return bookPrompt({ title: book.title, slug: book.slug, question: q, origin });
    if (mode === 'topic' && cat) return collectionPrompt({ name: cat.name, id: cat.id, question: q, origin });
    if (mode === 'search') { const sb = books.find((b) => b.slug === scope); return searchPrompt({ query: q, bookSlug: sb?.slug, bookTitle: sb?.title, origin }); }
    return generalPrompt(origin);
  }, [mode, book, cat, q, origin, scope, books]);

  const tabs: { id: Mode; label: string; icon: React.ReactNode }[] = [
    { id: 'book', label: 'One book', icon: <FileText size={14} /> },
    { id: 'search', label: 'High-accuracy search', icon: <Search size={14} /> },
    { id: 'topic', label: 'Topic collection', icon: <Layers size={14} /> },
    { id: 'general', label: 'Set up assistant', icon: <Bot size={14} /> },
  ];

  return (
    <div className="aii-studio">
      <div className="aii-tabs" role="tablist" aria-label="Prompt type">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={mode === t.id} className={`aii-tab ${mode === t.id ? 'on' : ''}`} onClick={() => setMode(t.id)}>{t.icon}<span>{t.label}</span></button>
        ))}
      </div>
      <div className="aii-studio-body">
        {mode === 'book' && (
          <label className="aii-field">Book
            <select value={slug} onChange={(e) => setSlug(e.target.value)}>{books.map((b) => <option key={b.id} value={b.slug}>{b.title}</option>)}</select>
          </label>
        )}
        {mode === 'search' && (
          <label className="aii-field">Search in
            <select value={scope} onChange={(e) => setScope(e.target.value)}><option value="">All books</option>{books.map((b) => <option key={b.id} value={b.slug}>{b.title}</option>)}</select>
          </label>
        )}
        {mode === 'topic' && (cats.length ? (
          <label className="aii-field">Collection
            <select value={catId} onChange={(e) => setCatId(e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
        ) : <p className="muted">No public collections yet.</p>)}
        {mode !== 'general' && (
          <label className="aii-field">{mode === 'search' ? 'Search query / question' : 'Your question'} <span className="muted">(leave empty to keep the placeholder and type it in the AI chat)</span>
            <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} placeholder="বাংলা বা English" />
          </label>
        )}
        <pre className="aii-prompt" tabIndex={0} aria-label="Generated prompt">{prompt}</pre>
        <div className="aii-actions">
          <button type="button" className="ai-copy" onClick={async () => setCopied(await copyToClipboard(prompt))}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied — now paste into your AI' : 'Copy prompt'}</button>
          <span className="aii-open">
            {GENAI_APPS.map((a) => (
              <a key={a.id} className="ai-app" href={a.open(prompt)} target="_blank" rel="noopener noreferrer" style={{ ['--c' as any]: a.color }}><AppLogo id={a.id} /> {a.name} <ExternalLink size={11} /></a>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function AiIntegrationPage() {
  const { isAdmin } = useAdmin();
  const [books, setBooks] = useState<Book[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const origin = siteOrigin();
  const g = aiUrls(origin);

  useEffect(() => {
    document.title = 'AI Integration — Sirājan Munīrā';
    Promise.all([listBooks({ includeHidden: false }), listCategories().catch(() => [])])
      .then(([b, c]) => { setBooks(b); setCats(c); setState('ok'); })
      .catch(() => setState('error'));
  }, []);

  const claudeCode = `mkdir -p ~/.claude/skills/sirajan-munira && curl -fsSL ${g.skill} -o ~/.claude/skills/sirajan-munira/SKILL.md`;

  return (
    <div className="page aii-page">
      <header className="aii-hero">
        <p className="aii-kicker"><AiLogoCycle size={16} /> AI Integration Center</p>
        <h1>Use Sirājan Munīrā with ChatGPT, Claude, Gemini or any AI</h1>
        <p className="aii-lead">Every book is published as plain text and JSON, so an AI can read <em>all</em> findings — with original-PDF page numbers and permanent links — without opening this JavaScript website.</p>
        <ol className="aii-steps">
          <li><b>Write</b> your question below and choose your AI: ChatGPT, Gemini or Claude.</li>
          <li><b>Copy</b> the prompt and paste it into that AI. The prompt holds one link with your question; the AI opens it and gets the matching findings as plain text — no downloads, nothing to install.</li>
          <li><b>Paste</b> the IDs from the answer into <Link to="/search#find-id">Search → Find by ID</Link> to open each finding.</li>
        </ol>
      </header>

      <section className="aii-sec aii-ask" id="ask">
        <h2><AiLogoCycle size={18} /> Ask with one link <span className="ai-new">NEW</span></h2>
        <p className="muted">Works in ChatGPT, Gemini, Claude and Copilot. The page the AI reads is found by <b>meaning</b>: Bengali or English, word forms (নবীর, কারবালায়), spelling variants (গাদীর / গাদির), names in English (Ghadir, cloak hadith) and events described in your own words.</p>
        <AskAiTool books={books.map((b) => ({ slug: b.slug, title: b.title }))} />
        <p className="aii-fine">For AI agents: <a href={`${origin}/ai.txt`} target="_blank" rel="noopener noreferrer">ai.txt</a> (short guide) · <a href={`${origin}/ai/catalog.txt`} target="_blank" rel="noopener noreferrer">ai/catalog.txt</a> (every finding in one list) · <code>{origin}/ai/ask/&lt;question&gt;</code></p>
      </section>

      <section className="aii-sec" id="prompts">
        <h2>1 · More prompts: one book, a topic, or a deep search by an agent</h2>
        {state === 'loading' ? <div className="skeleton-pulse sk-line lg" style={{ height: 220 }} /> : state === 'error' ? <p className="form-error">Couldn’t load the book list. Prompts that don’t need a book still work.</p> : null}
        {state === 'ok' && <PromptStudio books={books} cats={cats} />}
      </section>

      <section className="aii-sec" id="setup">
        <h2>2 · Add it to your AI agent</h2>
        <p className="muted">Either paste a prompt (works everywhere), or install the skill once so your agent follows the rules automatically.</p>
        <div className="aii-grid">
          <article className="aii-card">
            <h3><AppLogo id="claude" size={18} /> Claude</h3>
            <ol>
              <li><b>Quick:</b> paste a prompt from step 1 into a chat (Claude needs web search / fetch enabled).</li>
              <li><b>Permanent skill:</b> download <a href={g.skill} download>SKILL.md</a>, put it in a folder named <code>sirajan-munira</code>, zip the folder, then <i>Settings → Capabilities → Skills → Upload</i>.</li>
              <li><b>Claude Code / agents:</b> run this once:</li>
            </ol>
            <Code>{claudeCode}</Code>
          </article>
          <article className="aii-card">
            <h3><AppLogo id="chatgpt" size={18} /> ChatGPT</h3>
            <ol>
              <li>Turn on <i>Search / browse the web</i> and paste a prompt from step 1.</li>
              <li><b>Permanent:</b> create a Custom GPT, paste “Set up assistant” prompt into <i>Instructions</i>, enable Web Search.</li>
              <li>If it says it can’t open a link, ask it to “fetch the raw URL” or paste the TXT contents.</li>
            </ol>
          </article>
          <article className="aii-card">
            <h3><AppLogo id="gemini" size={18} /> Gemini</h3>
            <ol>
              <li>Paste a prompt from step 1 into a new chat (Gemini opens links in your prompt itself).</li>
              <li><b>Permanent:</b> create a <i>Gem</i> and paste the “Set up assistant” prompt as its instructions.</li>
              <li>For very long books, ask it to read the TXT in parts following each <code>NEXT</code> link until <code>END OF BOOK</code>.</li>
            </ol>
          </article>
          <article className="aii-card">
            <h3><Bot size={18} /> Any other AI / agent</h3>
            <ol>
              <li>Give it one URL and tell it to follow the instructions in it:</li>
            </ol>
            <Code>{g.llms}</Code>
            <p className="aii-fine">Agents that can’t browse can still be given the downloaded TXT/JSON file of a book.</p>
          </article>
        </div>
      </section>

      <section className="aii-sec" id="how">
        <h2>3 · How an AI agent uses this site</h2>
        <ol className="aii-flow">
          <li><b>Discover</b><span><a href={g.llms}>llms.txt</a> lists every book, topic collection and its TXT / JSON / download URLs.</span></li>
          <li><b>Learn the rules</b><span><a href={g.skill}>SKILL.md</a> explains the content model, search types, citation and verification.</span></li>
          <li><b>Read</b><span><code>/book/&lt;slug&gt;.txt</code> or <code>.json</code> — complete Bengali findings, no JavaScript. Long books split into parts, each ending with a <code>NEXT</code> link (or <code>END OF BOOK</code>).</span></li>
          <li><b>Search</b><span><a href={g.search}>search API</a>: exact phrase, keyword, semantic — across all books at once, so the number of books doesn’t matter.</span></li>
          <li><b>Cite &amp; verify</b><span>Heading ID, original PDF page and permalink for every claim (<a href={g.citation}>citation rules</a>); <code>/ai-integration/verify</code> checks a quotation.</span></li>
        </ol>
      </section>

      <aside className="aii-callout" role="note">
        <Info size={18} aria-hidden="true" />
        <div>
          <h3>Findings are not the original book</h3>
          <p>This site does not publish the original Arabic or Urdu text. Each <b>finding</b> is a Bengali research statement written from the original book’s PDF, with the PDF page number attached. A good AI answer cites the permalink and PDF page, separates quotes from its own summary, and says how much it actually read.</p>
        </div>
      </aside>

      <section className="aii-sec" id="library">
        <h2>4 · Books &amp; direct links</h2>
        {state === 'loading' && <div className="skeleton-pulse sk-line lg" style={{ height: 120 }} />}
        {state === 'ok' && books.length === 0 && <p className="muted">No public books yet.</p>}
        <ul className="aii-books">
          {books.map((b) => {
            const u = bookAiUrls(b.slug, origin);
            return (
              <li key={b.id} className="aii-book">
                <div className="aii-book-t"><Link to={`/book/${b.slug}`}>{b.title}</Link>{b.author && <span className="muted"> · {b.author}</span>}</div>
                <div className="aii-book-l">
                  <a href={u.txt} target="_blank" rel="noopener noreferrer"><FileText size={13} /> TXT</a>
                  <a href={u.json} target="_blank" rel="noopener noreferrer"><FileJson size={13} /> JSON</a>
                  <a href={u.dlTxt} download><Download size={13} /> .txt</a>
                  <a href={u.dlJson} download><Download size={13} /> .json</a>
                  <CopyChip text={u.txt} label="Copy TXT URL" />
                </div>
              </li>
            );
          })}
          {cats.map((c) => {
            const u = collectionAiUrls(c.id, origin);
            return (
              <li key={c.id} className="aii-book aii-book--topic">
                <div className="aii-book-t"><Layers size={13} /> <Link to={`/collections/${c.id}`}>{c.name}</Link> <span className="muted">· topic collection</span></div>
                <div className="aii-book-l">
                  <a href={u.txt} target="_blank" rel="noopener noreferrer"><FileText size={13} /> TXT</a>
                  <a href={u.json} target="_blank" rel="noopener noreferrer"><FileJson size={13} /> JSON</a>
                  <CopyChip text={u.txt} label="Copy TXT URL" />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="aii-sec" id="more">
        <h2>Whole books, bulk zip and Q&amp;A</h2>
        <p>For one-file downloads, several books in one zip, and the Q&amp;A endpoints with an example for each URL, open the <Link to="/export">Export &amp; Endpoints</Link> page. AI agents learn the same URLs from <code>llms.txt</code> and <code>SKILL.md</code>.</p>
      </section>

      <section className="aii-sec" id="qna-ai">
        <h2>Analyse Q&amp;A with an AI</h2>
        <p>Every public question has an AI-readable version of its <b>whole conversation</b>: the question and its description, every answer with the person's name, designation and ferka, every follow-up question and reply, sources, attachments and IDs. An AI with web access (ChatGPT, Claude, Gemini, Perplexity…) only needs the link.</p>
        <ul className="aii-steps">
          <li><b>On the site</b><span>Press <b>Ask AI</b> on a question (or on the QnA page for all questions), write what you want to know, then copy the prompt or open it straight in ChatGPT, Claude or Perplexity. Tick “paste the full text” for an AI that cannot open links.</span></li>
          <li><b>One thread</b><span><code>{origin}/qna/q/&lt;question id&gt;/thread.txt</code> (also <code>.md</code> and <code>.json</code>)</span></li>
          <li><b>Everything</b><span><code>{origin}/qna.txt</code>, <code>{origin}/qna.json</code>, list: <code>{origin}/qna/index.tsv</code>, guide: <code>{origin}/qna/ai.txt</code></span></li>
          <li><b>Rules</b><span>Answers are each person's own view: name the person and ferka, keep ferkas apart, cite Question ID / Answer ID. Attachments are supporting material, not sources.</span></li>
        </ul>
      </section>

      <section className="aii-sec" id="reference">
        <h2>5 · Endpoint reference</h2>
        <div className="aii-table-wrap">
          <table className="aii-table">
            <tbody>
              {[
                ['Ask (one link)', `${origin}/ai/ask/<question>`, 'Plain text, findings by meaning; ?page=2'],
                ['All findings', `${origin}/ai/catalog.txt`, 'ID | PDF page | title, in parts'],
                ['AI guide', `${origin}/ai.txt`, 'Short guide for assistants'],
                ['Entry point', g.llms, 'Index of everything'],
                ['Skill file', g.skill, 'Rules for AI agents'],
                ['Search docs', g.search, 'Exact / keyword / semantic'],
                ['Citation guide', g.citation, 'Finding vs original book'],
                ['Search API', `${g.searchApi}?q=<query>&mode=auto`, 'JSON, ranked by meaning; add &book=<slug>'],
                ['Verify quotation', `${g.verifyApi}?text=<text>`, 'exact / partial / none'],
                ['Book text', `${origin}/book/<slug>.txt`, 'Complete findings'],
                ['Book JSON', `${origin}/book/<slug>.json`, 'Structured + citations'],
                ['Download', `${origin}/book/<slug>/download?format=json`, 'Attachment (txt or json)'],
                ['Q&A thread', `${origin}/qna/q/<id>/thread.txt`, 'Whole conversation; .md / .json too'],
                ['All Q&A', `${origin}/qna.txt`, 'Every question and answer'],
              ].map(([n, url, d]) => (
                <tr key={n}><th scope="row">{n}</th><td><code>{url}</code></td><td className="muted">{d}</td><td><CopyChip text={url} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aii-fine"><ShieldCheck size={13} /> Content is public and read-only. Hidden books are never exported. Each export carries a content version, so citations stay traceable. {isAdmin && <Link to="/ai-integration/test"><FlaskConical size={13} /> Run the endpoint tester</Link>}</p>
      </section>
    </div>
  );
}
