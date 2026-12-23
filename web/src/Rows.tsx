import type { ReactNode } from 'react';
import type { Album } from './api.ts';
import { Cover } from './Cover.tsx';
import { badge } from './formats.ts';

export function AlbumText({ a }: { a: Album }) {
  return (
    <a className="row-text" href={`#/release/${a.releaseId}`}>
      <strong className="row-title">{a.title}</strong>
      <span className="row-sub">
        {a.artist}
        {a.year ? ` · ${a.year}` : ''}
        <span className="row-format"> · {badge(a.format)}</span>
      </span>
    </a>
  );
}

export function RowCover({ a, big }: { a: Album; big?: boolean }) {
  return (
    <a href={`#/release/${a.releaseId}`} className="row-cover" tabIndex={-1} aria-hidden="true">
      <Cover item={a} size={big ? 'small' : 'tiny'} />
    </a>
  );
}

export function IconButton({ label, onClick, children, tone }: { label: string; onClick: () => void; children: ReactNode; tone?: 'go' }) {
  return (
    <button className={`icon-btn${tone ? ` icon-${tone}` : ''}`} onClick={onClick} aria-label={label} title={label}>
      {children}
    </button>
  );
}

export const Icon = {
  check: <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 6.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  x: <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>,
  top: <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 4.5h10M10 16V8m-4 4l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  again: <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M4 10a6 6 0 1 0 2-4.5M4 4v3.5h3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
};

export function shortDate(s: string) {
  const d = new Date(s.replace(' ', 'T') + (s.length === 19 ? 'Z' : ''));
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
