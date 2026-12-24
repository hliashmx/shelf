import { useEffect, useMemo, useState } from 'react';
import { api, type WishItem } from './api.ts';
import { Sleeve } from './Cover.tsx';

const DECIDED = { vinyl: 'Decided: Vinyl', cd: 'Decided: CD', wait: 'Waiting', skip: 'Skipping' };
type F = 'all' | 'vinyl' | 'cd';
type Sort = 'added' | 'artist' | 'year';
const sortKey = (a: string) => a.replace(/^the\s+/i, '').toLowerCase();

export function Wishlist() {
  const [data, setData] = useState<{ items: WishItem[]; checkedAt: string; user: string } | null>(null);
  const [error, setError] = useState('');
  const [f, setF] = useState<F>(() => (sessionStorage.getItem('wish-f') as F) ?? 'all');
  const [sort, setSort] = useState<Sort>(() => (sessionStorage.getItem('wish-sort') as Sort) ?? 'added');
  const [q, setQ] = useState('');

  useEffect(() => { api.wishlist().then(setData).catch((e) => setError(e.message)); }, []);
  useEffect(() => { sessionStorage.setItem('wish-f', f); sessionStorage.setItem('wish-sort', sort); }, [f, sort]);

  const shown = useMemo(() => {
    if (!data) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.items
      .filter((i) => f === 'all' || i.media === f)
      .filter((i) => words.every((w) => `${i.artist} ${i.title} ${i.labels} ${i.catno} ${i.year ?? ''}`.toLowerCase().includes(w)))
      .sort((a, b) =>
        sort === 'artist' ? sortKey(a.artist).localeCompare(sortKey(b.artist)) || a.title.localeCompare(b.title)
          : sort === 'year' ? (b.year ?? 0) - (a.year ?? 0)
          : b.dateAdded.localeCompare(a.dateAdded));
  }, [data, f, sort, q]);

  if (error) {
    return (
      <section className="page narrow">
        <header className="page-head"><h1>Wishlist</h1></header>
        <div className="empty-card"><p>{error}</p></div>
      </section>
    );
  }
  if (!data) return <p className="muted none">Loading your wantlist from Discogs…</p>;
  const count = (m: F) => data.items.filter((i) => m === 'all' || i.media === m).length;

  return (
    <section className="page">
      <header className="page-head">
        <h1>Wishlist</h1>
        <p className="muted">
          Your Discogs wantlist · {data.items.length} album{data.items.length === 1 ? '' : 's'} ·{' '}
          <a href={`https://www.discogs.com/wantlist?user=${encodeURIComponent(data.user)}`} target="_blank" rel="noopener">
            Data provided by Discogs
          </a>
        </p>
      </header>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Format">
          {(['all', 'vinyl', 'cd'] as const).map((m) => (
            <button key={m} aria-pressed={f === m} onClick={() => setF(m)}>
              {m === 'all' ? 'All' : m === 'vinyl' ? 'Vinyl' : 'CD'}<span className="count">{count(m)}</span>
            </button>
          ))}
        </div>
        <label className="sort">
          <span className="visually-hidden">Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="added">Recently added</option>
            <option value="artist">Artist</option>
            <option value="year">Year</option>
          </select>
        </label>
        <label className="search">
          <span className="visually-hidden">Search your wishlist</span>
          <input type="search" placeholder="Search your wishlist…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {data.items.length === 0 && (
        <div className="empty-card"><p>Your Discogs wantlist is empty. Add albums with “Add to Wantlist” on discogs.com and they’ll show up here.</p></div>
      )}
      {data.items.length > 0 && shown.length === 0 && <p className="muted none">Nothing matches.</p>}

      <ul className="grid">
        {shown.map((i) => (
          <li key={i.releaseId}>
            <a href={`#/release/${i.releaseId}`} className="tile">
              <Sleeve item={i} />
              <span className="tile-title">{i.title}</span>
              <span className="tile-artist">{i.artist}{i.year ? ` · ${i.year}` : ''}</span>
              {i.owned && <span className="tag tag-go tile-tag">In your collection</span>}
            </a>
            <a className={`decide-chip${i.decided ? ' done' : ''}`} href={`#/decide/${i.releaseId}`}>
              {i.decided ? DECIDED[i.decided] : 'Vinyl or CD?'}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
