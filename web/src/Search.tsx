import { useEffect, useRef, useState } from 'react';
import { api, discogsStatus, type DiscogsStatus, type SearchResult } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { Icons } from './icons.tsx';

type Fmt = 'all' | 'vinyl' | 'cd';

function readHash() {
  const p = new URLSearchParams(location.hash.split('?')[1] ?? '');
  return { q: p.get('q') ?? '', f: (['vinyl', 'cd'].includes(p.get('f') ?? '') ? p.get('f') : 'all') as Fmt };
}

// The last few searches that found something, on this device only.
const RECENT = 'shelf:searches';
const readRecent = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
};
const saveRecent = (list: string[]) => {
  try { localStorage.setItem(RECENT, JSON.stringify(list)); } catch { /* storage full: not worth an error */ }
  return list;
};

const formatLine = (r: SearchResult) =>
  r.format.filter((f) => !/^\d+$/.test(f)).slice(0, 4).join(' · ');

export function Search() {
  const initial = readHash();
  const [input, setInput] = useState(initial.q);
  const [query, setQuery] = useState(initial);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [meta, setMeta] = useState<{ page: number; pages: number; items: number; barcode: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<DiscogsStatus | null>(null);
  const [recent, setRecent] = useState(readRecent);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { discogsStatus().then(setStatus); }, []);
  useEffect(() => { if (!initial.q) inputRef.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!query.q.trim()) { setResults([]); setMeta(null); return; }
    let live = true;
    setBusy(true);
    setError('');
    api.search(query.q, query.f, 1)
      .then((r) => { 
        if (!live) return;
        setResults(r.results);
        setMeta(r);
        if (r.items > 0) setRecent((old) => saveRecent([query.q, ...old.filter((x) => x.toLowerCase() !== query.q.toLowerCase())].slice(0, 8)));
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [query]);

  const run = (q: string, f: Fmt) => {
    const next = { q: q.trim(), f };
    history.replaceState(null, '', `#/search?${new URLSearchParams({ q: next.q, f })}`);
    setQuery(next);
  };

  const more = async () => {
    if (!meta) return;
    setBusy(true);
    try {
      const r = await api.search(query.q, query.f, meta.page + 1);
      setResults((old) => [...old, ...r.results.filter((x) => !old.some((o) => o.releaseId === x.releaseId))]);
      setMeta(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const discogsSearchUrl = meta?.barcode
    ? `https://www.discogs.com/search/?type=release&barcode=${encodeURIComponent(query.q.replace(/[\s-]/g, ''))}`
    : `https://www.discogs.com/search/?type=release&q=${encodeURIComponent(query.q)}${query.f !== 'all' ? `&format=${query.f === 'vinyl' ? 'Vinyl' : 'CD'}` : ''}`;

  if (status && !status.connected) {
    return (
      <section className="page narrow">
        <header className="page-head"><h1>Search Discogs</h1></header>
        <div className="empty-card"><p>{status.error ?? 'Discogs isn’t connected yet.'}</p><a className="pill pill-solid" href="#/settings">Connect Discogs</a></div>
      </section>
    );
  }

  return (
    <section className="page">
      <header className="page-head">
        <h1>Search Discogs</h1>
        <p className="muted">Find the exact pressing by artist, album or barcode.</p>
      </header>
      <form className="search-bar" onSubmit={(e) => { e.preventDefault(); run(input, query.f); }}>
        <div className="search-field">
          <input aria-label="Artist, album or barcode" ref={inputRef} type="search" placeholder="Artist, album or barcode" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="search-go" aria-label="Search" disabled={!input.trim() || busy}>{Icons.search}</button>
        </div>
        <div className="segmented" role="group" aria-label="Format">
          {(['all', 'vinyl', 'cd'] as const).map((m) => (
            <button type="button" key={m} aria-pressed={query.f === m} onClick={() => run(input, m)}>
              {m === 'all' ? 'All' : m === 'vinyl' ? 'Vinyl' : 'CD'}
            </button>
          ))}
        </div>
      </form>

      {error && <p className="error" role="alert">{error}</p>}

      {!query.q && recent.length > 0 && (
        <div className="recent">
          <p className="small muted">Recent searches <button className="link-btn" onClick={() => setRecent(saveRecent([]))}>Clear</button></p>
          <div className="chips">
            {recent.map((r) => <button key={r} className="pill" onClick={() => { setInput(r); run(r, query.f); }}>{r}</button>)}
          </div>
        </div>
      )}

      {meta && (
        <p className="result-meta muted">
          {meta.items === 0
            ? `Nothing found${meta.barcode ? ' for that barcode' : ''}.`
            : `${meta.items.toLocaleString()} release${meta.items > 1 ? 's' : ''}${meta.barcode ? ' with that barcode' : ''}`}
          {' · '}
          <a href={discogsSearchUrl} target="_blank" rel="noopener">Data provided by Discogs</a>
        </p>
      )}

      <ul className="grid results">
        {results.map((r) => (
          <li key={r.releaseId}>
            <a href={`#/release/${r.releaseId}`} className="tile">
              <Sleeve item={{ ...r, format: r.format.join(', ') }} art={r.hasCover} />
              <span className="tile-title">{r.title}</span>
              <span className="tile-artist">{r.artist}</span>
              <span className="tile-meta">
                {[r.year, r.country].filter(Boolean).join(' · ')}
              </span>
              <span className="tile-meta">{formatLine(r)}</span>
              {(r.label || r.catno) && <span className="tile-meta">{[r.label, r.catno].filter(Boolean).join(' · ')}</span>}
              {r.owned && <span className="tag tag-go tile-tag">In your collection</span>}
            </a>
          </li>
        ))}
      </ul>

      {meta && meta.page < meta.pages && (
        <div className="more">
          <button className="pill" onClick={more} disabled={busy}>{busy ? 'Loading…' : 'More results'}</button>
        </div>
      )}
      {busy && !results.length && <p className="muted none">Searching Discogs…</p>}
    </section>
  );
}
