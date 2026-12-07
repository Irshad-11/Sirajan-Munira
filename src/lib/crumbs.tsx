import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface Crumb { to?: string; label: string }
const Ctx = createContext<(c: Crumb[] | null) => void>(() => {});

const STATIC: Record<string, string> = {
  books: 'Bookshelf', collections: 'Collections', 'my-collections': 'Collections', search: 'Search', about: 'About', contact: 'Contact', bookmarks: 'Bookmarks',
  drafts: 'Drafts', analytics: 'Analytics', export: 'Export', events: 'Events', qna: 'QnA', find: 'Find by ID', f: 'Find by ID', 'ai-integration': 'AI Agent',
  test: 'Test', manage: 'Manage', admin: 'Admin', security: 'Login security', backup: 'Backend Backup', book: 'Book', p: 'People', q: 'Question', import: 'Import',
};
/** Fallback trail from the URL, used when a page does not set its own. */
function auto(pathname: string): Crumb[] {
  const seg = pathname.split('/').filter(Boolean);
  if (!seg.length) return [];
  const out: Crumb[] = [{ to: '/', label: 'Home' }];
  let acc = '';
  seg.forEach((s, i) => {
    acc += '/' + s;
    const last = i === seg.length - 1;
    const label = STATIC[s] || decodeURIComponent(s).replace(/-/g, ' ');
    if (s === 'book') { out.push({ to: '/books', label: 'Bookshelf' }); return; }
    if (s === 'p' || s === 'q') return;
    out.push(last ? { label } : { to: acc, label });
  });
  return out;
}

export function CrumbsProvider({ children }: { children: React.ReactNode }) {
  const [custom, setCustom] = useState<Crumb[] | null>(null);
  const { pathname } = useLocation();
  const items = useMemo(() => custom || auto(pathname), [custom, pathname]);
  return (
    <Ctx.Provider value={setCustom}>
      {items.length > 1 && (
        <nav className="site-crumbs" aria-label="Breadcrumb">
          {items.map((it, i) => (
            <React.Fragment key={i}>
              {i > 0 && <ChevronRight size={12} aria-hidden="true" />}
              {it.to ? <Link to={it.to}>{it.label}</Link> : <b aria-current="page">{it.label}</b>}
            </React.Fragment>
          ))}
        </nav>
      )}
      {children}
    </Ctx.Provider>
  );
}

/** A page sets its own trail (e.g. with the book title); it is cleared when the page unmounts. */
export function usePageCrumbs(items: Crumb[] | null) {
  const set = useContext(Ctx);
  const key = JSON.stringify(items);
  useEffect(() => { set(items); return () => set(null); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
