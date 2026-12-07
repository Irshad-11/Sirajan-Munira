import React, { useState } from 'react';
import { Check, Copy, X, ExternalLink } from 'lucide-react';
import { copyToClipboard } from '../../lib/richtext';
import { AiLogoCycle } from '../../components/AiBits';

/** "Ask AI" text with a slow colourful glare running through the letters (still when reduced motion is preferred). */
export function AiGlare({ children }: { children: React.ReactNode }) {
  return <span className="ai-glare" data-text={typeof children === 'string' ? children : undefined}>{children}</span>;
}

/** The Ask AI action: ChatGPT › Gemini › Claude logos crossfading (same as the AI Integration page and llms.txt menu) + glare text. */
export function AskAiButton({ onClick, label = 'Ask AI', on = false, size = 16, className = '' }: { onClick: () => void; label?: string; on?: boolean; size?: number; className?: string }) {
  return (
    <button type="button" className={`mq-lk mq-ai-btn${on ? ' on' : ''} ${className}`} onClick={onClick} aria-expanded={on}>
      <AiLogoCycle size={size} /> <AiGlare>{label}</AiGlare>
    </button>
  );
}

/** Small animated AI mark: a large and a small sparkle that twinkle (still when the reader prefers reduced motion). */
export function AiSpark({ size = 16 }: { size?: number }) {
  return (
    <svg className="ai-spark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="aiSparkG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--accent) 55%, #7b6cf6)" />
        </linearGradient>
      </defs>
      <path className="ai-spark__a" d="M10 2.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5z" fill="url(#aiSparkG)" />
      <path className="ai-spark__b" d="M18 13.5c.3 2 1.3 3 3.3 3.3-2 .3-3 1.3-3.3 3.3-.3-2-1.3-3-3.3-3.3 2-.3 3-1.3 3.3-3.3z" fill="url(#aiSparkG)" />
      <circle className="ai-spark__c" cx="5" cy="19" r="1.3" fill="url(#aiSparkG)" />
    </svg>
  );
}

const OPEN_IN = [
  { name: 'ChatGPT', url: (p: string) => `https://chatgpt.com/?q=${encodeURIComponent(p)}` },
  { name: 'Claude', url: (p: string) => `https://claude.ai/new?q=${encodeURIComponent(p)}` },
  { name: 'Perplexity', url: (p: string) => `https://www.perplexity.ai/search?q=${encodeURIComponent(p)}` },
];

/** "Ask AI" panel. The prompt carries public links an AI with web access can read; the full text can be pasted too. */
export function AiBox({ title, intro, placeholder, build, onClose, links }: {
  title: string; intro: string; placeholder: string;
  build: (prompt: string, full: boolean) => string;
  onClose: () => void;
  links: { label: string; href: string }[];
}) {
  const [p, setP] = useState('');
  const [full, setFull] = useState(false);
  const [ok, setOk] = useState(false);
  const copy = async () => { const t = build(p, full); if (!(await copyToClipboard(t))) window.prompt('Copy:', t); setOk(true); setTimeout(() => setOk(false), 2200); };
  const short = build(p, false);
  return (
    <div className="mq-ai" role="region" aria-label={title}>
      <div className="mq-ai__top"><b><AiLogoCycle size={18} /> <AiGlare>{title}</AiGlare></b><button className="mq-x" onClick={onClose} aria-label="Close"><X size={15} /></button></div>
      <p className="mq-ai__hint">{intro}</p>
      <textarea rows={3} value={p} onChange={(e) => setP(e.target.value)} placeholder={placeholder} aria-label="Your request for the AI" />
      <label className="mq-ai__full"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Also paste the full text (for an AI that cannot open links)</label>
      <button className="mq-ai__copy" onClick={copy}>{ok ? <><Check size={14} /> Copied. Paste it into your AI chat</> : <><Copy size={14} /> Copy prompt</>}</button>
      <p className="mq-ai__open">Or open directly in {OPEN_IN.map((o, i) => <React.Fragment key={o.name}>{i > 0 && ' · '}<a href={o.url(short)} target="_blank" rel="noopener noreferrer">{o.name}</a></React.Fragment>)} <ExternalLink size={11} aria-hidden="true" /></p>
      <p className="mq-ai__links">AI-readable: {links.map((l, i) => <React.Fragment key={l.href}>{i > 0 && ' · '}<a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></React.Fragment>)}</p>
    </div>
  );
}
