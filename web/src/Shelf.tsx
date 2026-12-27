import { useEffect, useState } from 'react';
import { api, discogsStatus, type DiscogsStatus, type Item, type Stats } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { PickDialog } from './Pick.tsx';

type MediaFilter = 'all' | 'vinyl' | 'cd';
type Sort = 'added' | 'artist' | 'year';

function useStored<T extends string>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => (sessionStorage.getItem(key) as T) ?? initial);
  useEffect(() => sessionStorage.setItem(key, v), [key, v]);
  return [v, setV] as const;
}

export function Shelf() {
  const [media, setMedia] = useStored<MediaFilter>('shelf-media', 'all');
  const [sort, setSort] = useStored<Sort>('shelf-sort', 'added');
  const [q, setQ] = useStored<string>('shelf-q', '');
  const [items, setItems] = useState<Item[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [discogs, setDiscogs] = useState<DiscogsStatus | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => { discogsStatus().then(setDiscogs); }, []);

  useEffect(() => {
    api.stats().then(setStats).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      api.list({ media, sort, q }).then((r) => { setItems(r); setError(''); }).catch((e) => setError(e.message));
    }, q ? 150 : 0);
    return () => clearTimeout(t);
  }, [media, sort, q]);

  if (stats && stats.total === 0) {
    return (
      <section className="empty">
        <h1>Your shelf is empty</h1>
        <p>Connect Discogs and read your collection from there, or import a Discogs CSV export.</p>
        <p className="row-actions center-row">
          <a className="button" href={discogs?.connected ? '#/import' : '#/settings'}>{discogs?.connected ? 'Import your collection' : 'Connect Discogs'}</a>
          {discogs?.connected === false && <a className="pill" href="#/import">Import a CSV</a>}
        </p>
        <p className="small muted">Already using Shelf on another device? Turn on sync in <a href="#/settings">Settings</a>.</p>
      </section>
    );
  }

  const counts: Record<MediaFilter, number | undefined> = { all: stats?.total, vinyl: stats?.vinyl, cd: stats?.cd };

  return (
    <section>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Format">
          {(['all', 'vinyl', 'cd'] as const).map((m) => (
            <button key={m} aria-pressed={media === m} onClick={() => setMedia(m)}>
              {m === 'all' ? 'All' : m === 'vinyl' ? 'Vinyl' : 'CD'}
              {counts[m] !== undefined && <span className="count">{counts[m]}</span>}
            </button>
          ))}
        </div>
        <label className="sort">
          <span className="visually-hidden">Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="added">Recent</option>
            <option value="artist">Artist</option>
            <option value="year">Year</option>
          </select>
        </label>
        <label className="search">
          <span className="visually-hidden">Search your collection</span>
          <input
            type="search"
            placeholder="Search artist, album, label…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button className="pill" onClick={() => setPicking(true)} disabled={!items || items.length === 0}
          title="A random album from what's shown, leaning away from ones you played lately">Pick for me</button>
      </div>
      {picking && items && <PickDialog items={items} onClose={() => setPicking(false)} />}

      {error && <p className="error">{error}</p>}

      {items && items.length === 0 && (
        <p className="muted none">Nothing matches{q ? ` “${q}”` : ''}.</p>
      )}

      <ul className="grid">
        {items?.map((it) => (
          <li key={it.id}>
            <a
              href={`#/release/${it.releaseId}`}
              className="tile"
              onClick={() => sessionStorage.setItem('shelf-scroll', String(window.scrollY))}
            >
              <Sleeve item={it} />
              <span className="tile-title">{it.title}</span>
              <span className="tile-artist">{it.artist}{it.year ? ` · ${it.year}` : ''}</span>
            </a>
          </li>
        ))}
      </ul>
      {discogs?.connected && discogs.username && items && items.length > 0 && (
        <p className="attribution center">
          Covers:{' '}
          <a href={`https://www.discogs.com/user/${encodeURIComponent(discogs.username)}/collection`} target="_blank" rel="noopener">
            Data provided by Discogs
          </a>
        </p>
      )}
    </section>
  );
}
