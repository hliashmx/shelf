import { useEffect, useMemo, useState } from 'react';
import { api, type WishItem } from './api.ts';
import { autoSync } from './core/app.ts';
import { Sleeve } from './Cover.tsx';
import { Icons } from './icons.tsx';
import { euro } from './recommend.ts';
import { arrange, statusOf, waitState, type Checked, type Status } from './wish.ts';

const DECIDED = { vinyl: 'Decided: Vinyl', cd: 'Decided: CD', wait: 'Waiting', skip: 'Skipping' };
const SHOW = { all: 'All', undecided: 'Undecided', waiting: 'Waiting', decided: 'Decided' } as const;
type Show = keyof typeof SHOW;
type F = 'all' | 'vinyl' | 'cd';
type Sort = 'added' | 'artist' | 'year';
const updatedAgo = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
const sortKey = (a: string) => a.replace(/^the\s+/i, '').toLowerCase();

function WaitLine({ i, w }: { i: WishItem; w: ReturnType<typeof waitState> }) {
  const format = i.wait?.side === 'cd' ? 'CD' : 'Vinyl';
  const max = i.wait?.max != null ? euro(i.wait.max) : '';
  const p = w.price !== null ? euro(w.price) : '';
  const text = {
    unknown: i.wait ? 'Couldn’t check the price' : 'Open it to follow its price',
    checking: 'Checking…',
    none: `No ${format === 'CD' ? 'CD' : 'vinyl'} for sale now`,
    in: `${format} ${p}, in your range`,
    over: `${format} ${p}, waiting for ${max}`,
    price: `${format} ${p}`,
  }[w.state];
  return <span className={`wait-line${w.state === 'in' ? ' go' : ''}`}>{text}</span>;
}

export function Wishlist() {
  const [data, setData] = useState<{ items: WishItem[]; checkedAt: string; user: string } | null>(null);
  const [error, setError] = useState('');
  const [f, setF] = useState<F>(() => (sessionStorage.getItem('wish-f') as F) ?? 'all');
  const [sort, setSort] = useState<Sort>(() => (sessionStorage.getItem('wish-sort') as Sort) ?? 'added');
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [show, setShow] = useState<Show>(() => {
    const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('show') ?? sessionStorage.getItem('wish-show') ?? '';
    return asked in SHOW ? (asked as Show) : 'all';
  });
  const [checks, setChecks] = useState<Record<number, Checked>>({});

  useEffect(() => {
    let live = true;
    const load = (force = false) => api.wishlist(force).then((d) => { if (live) { setData(d); setError(''); } }, (e) => { if (live) setError(e.message); });
    void load();
    // Keep it current while you're here: when you come back to it, and every 10 minutes.
    const stale = () => document.visibilityState === 'visible' && Date.now() - api.wishlistAt() >= 10 * 60_000;
    const back = () => { if (stale()) void load(true); };
    document.addEventListener('visibilitychange', back);
    addEventListener('focus', back);
    const timer = setInterval(back, 60_000);
    const off = autoSync.onDone(() => void load());
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', back);
      removeEventListener('focus', back);
      clearInterval(timer);
      off();
    };
  }, []);
  useEffect(() => { sessionStorage.setItem('wish-f', f); sessionStorage.setItem('wish-sort', sort); sessionStorage.setItem('wish-show', show); }, [f, sort, show]);

  // Looking at Waiting checks those prices again, one at a time; leaving stops it.
  useEffect(() => {
    if (show !== 'waiting' || !data) return;
    let live = true;
    void (async () => {
      for (const id of new Set(data.items.flatMap((i) => (i.wait ? [i.wait.releaseId] : [])))) {
        if (!live) return;
        const c: Checked = await api.market(id).then(
          (m) => (m.lowest && m.lowest.currency !== 'EUR' ? 'error' : { price: m.blocked ? null : m.lowest?.value ?? null }),
          () => 'error' as const,
        );
        if (live) setChecks((x) => ({ ...x, [id]: c }));
      }
    })();
    return () => { live = false; };
  }, [show, data]);
  const waiting = (i: WishItem) => waitState(i.wait, i.wait ? checks[i.wait.releaseId] : undefined);

  const shown = useMemo(() => {
    if (!data) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = data.items
      .filter((i) => show === 'all' || statusOf(i.decided) === show)
      .filter((i) => f === 'all' || i.media === f)
      .filter((i) => words.every((w) => `${i.artist} ${i.title} ${i.labels} ${i.catno} ${i.year ?? ''}`.toLowerCase().includes(w)))
      .sort((a, b) =>
        sort === 'artist' ? sortKey(a.artist).localeCompare(sortKey(b.artist)) || a.title.localeCompare(b.title)
          : sort === 'year' ? (b.year ?? 0) - (a.year ?? 0)
          : b.dateAdded.localeCompare(a.dateAdded));
    return arrange(list, (i) => show === 'waiting' && waiting(i).state === 'in');
  }, [data, f, sort, q, show, checks]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    return (
      <section className="page narrow">
        <header className="page-head"><h1>Wishlist</h1></header>
        <div className="empty-card"><p>{error}</p></div>
      </section>
    );
  }
  if (!data) return <p className="muted none">Loading your wantlist from Discogs…</p>;
  const count = (s: Show) => data.items.filter((i) => s === 'all' || statusOf(i.decided) === (s as Status)).length;
  const inRange = show === 'waiting' ? data.items.filter((i) => waiting(i).state === 'in').length : 0;

  return (
    <section className="page">
      <header className="page-head">
        <h1>Wishlist</h1>
        <p className="muted">
          Your Discogs wantlist · {data.items.length} album{data.items.length === 1 ? '' : 's'} ·{' '}
          <a href={`https://www.discogs.com/wantlist?user=${encodeURIComponent(data.user)}`} target="_blank" rel="noopener">
            Data provided by Discogs
          </a>{' '}
          · <span title={new Date(data.checkedAt).toLocaleString()}>updated {updatedAgo(data.checkedAt)}</span>
        </p>
      </header>

      <div className="toolbar wish-bar">
        <div className="segmented" role="group" aria-label="Show">
          {(Object.keys(SHOW) as Show[]).map((m) => (
            <button key={m} aria-pressed={show === m} onClick={() => setShow(m)}>{SHOW[m]}<span className="count">{count(m)}</span></button>
          ))}
        </div>
        <label className="sort">
          <span className="visually-hidden">Format</span>
          <select value={f} onChange={(e) => setF(e.target.value as F)}>
            <option value="all">Any format</option>
            <option value="vinyl">Vinyl</option>
            <option value="cd">CD</option>
          </select>
        </label>
        <label className="sort">
          <span className="visually-hidden">Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="added">Recent</option>
            <option value="artist">Artist</option>
            <option value="year">Year</option>
          </select>
        </label>
        <button className="icon-btn search-toggle" aria-label="Search your wishlist" aria-expanded={searching || !!q} onClick={() => { setSearching(!searching); setQ(''); }}>{Icons.search}</button>
        <label className={`search${searching || q ? ' open' : ''}`}>
          <span className="visually-hidden">Search your wishlist</span>
          <input type="search" placeholder="Search your wishlist…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {data.items.length === 0 && (
        <div className="empty-card"><p>Your Discogs wantlist is empty. Add albums with “Add to Wantlist” on discogs.com and they’ll show up here.</p></div>
      )}
      {data.items.length > 0 && shown.length === 0 && (
        <p className="muted none">
          {q || f !== 'all' ? 'Nothing matches.'
            : show === 'waiting' ? 'You’re not waiting on anything. Choose “Wait for now” on an album and it shows up here.'
            : show === 'undecided' ? 'Everything here is decided.'
            : 'Nothing decided yet. Tap “Vinyl or CD?” on an album to start.'}
        </p>
      )}
      {inRange > 0 && <p className="in-range" role="status">{inRange === 1 ? 'One album is' : `${inRange} albums are`} in your price range now.</p>}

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
            {show === 'waiting' && <WaitLine i={i} w={waiting(i)} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
