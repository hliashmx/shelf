import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type DiscogsInfo, type ListSummary, type Release, type Version } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { parseFormat } from './formats.ts';
import { Icon, shortDate } from './Rows.tsx';
import { NewList } from './Lists.tsx';

function formatDate(s: string) {
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Close an open menu on Escape or a click outside it. */
function useClose(open: boolean, setOpen: (v: boolean) => void, ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('mousedown', close);
    addEventListener('keydown', close);
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', close); };
  }, [open, setOpen, ref]);
}

function MoreMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClose(open, setOpen, ref);
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="pill more-btn" aria-label="More" aria-expanded={open} onClick={() => setOpen(!open)}>•••</button>
      {open && <div className="menu menu-compact" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

function ListsMenu({ release, reload }: { release: Release; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<ListSummary[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api.lists().then(setLists), []);
  useEffect(() => { if (open) load(); }, [open, load]);
  useClose(open, setOpen, ref);

  const n = release.lists.length;
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}>
        {n ? `On ${n} list${n > 1 ? 's' : ''}` : 'Add to list'}
      </button>
      {open && (
        <div className="menu" role="group" aria-label="Lists">
          {lists.length === 0 && <p className="muted menu-note">No lists yet. Make one:</p>}
          {lists.map((l) => {
            const on = release.lists.includes(l.id);
            return (
              <label key={l.id} className="menu-item">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={async () => {
                    await (on ? api.listRemove(l.id, release.releaseId) : api.listAdd(l.id, release.releaseId));
                    reload();
                  }}
                />
                <span>{l.name}</span>
                <span className="muted count">{l.count}</span>
              </label>
            );
          })}
          <NewList
            onCreated={async (id) => {
              await api.listAdd(id, release.releaseId);
              load();
              reload();
            }}
          />
        </div>
      )}
    </div>
  );
}

/** One main thing to do, the lists, and the rest behind "More". */
function Actions({ release: r, reload }: { release: Release; reload: () => void }) {
  const q = r.queue;
  const queued = !!q && !q.listenedAt;
  const decidable = r.media === 'vinyl' || r.media === 'cd';
  const buying = r.copies === 0 && decidable && !queued;
  const act = (p: Promise<unknown>) => p.then(reload);
  return (
    <>
      {queued && <p className="queue-line"><a href="#/next">{Icon.check} {q.position === 1 ? 'Up next' : `#${q.position} in Listen next`}</a></p>}
      {q?.listenedAt && <p className="queue-line muted">Listened {shortDate(q.listenedAt)}</p>}
      <div className="album-actions">
        {queued ? <button className="pill pill-solid" onClick={() => act(api.queueListened(r.releaseId))}>Mark listened</button>
          : buying ? <a className="pill pill-solid" href={`#/decide/${r.releaseId}`}>Vinyl or CD?</a>
          : <button className="pill pill-solid" onClick={() => act(api.queueAdd(r.releaseId))}>{q?.listenedAt ? 'Listen again' : '+ Listen next'}</button>}
        <ListsMenu release={r} reload={reload} />
        {(queued || decidable) && (
          <MoreMenu>
            {buying && <button className="menu-item" onClick={() => act(api.queueAdd(r.releaseId))}>{q?.listenedAt ? 'Listen again' : 'Add to Listen next'}</button>}
            {!buying && decidable && <a className="menu-item" href={`#/decide/${r.releaseId}`}>Vinyl or CD?</a>}
            {queued && <button className="menu-item danger" onClick={() => act(api.queueRemove(r.releaseId))}>Remove from Listen next</button>}
          </MoreMenu>
        )}
      </div>
    </>
  );
}

function Tracklist({ d }: { d: DiscogsInfo }) {
  if (!d.tracklist.length) return null;
  let side = '';
  return (
    <section className="tracklist">
      <h2>Tracklist</h2>
      <ol className="tracks">
        {d.tracklist.map((t, i) => {
          if (t.heading) return <li key={i} className="track-heading">{t.title}</li>;
          const s = /^([A-Z])\d*$/i.exec(t.position)?.[1]?.toUpperCase() ?? '';
          const newSide = s && s !== side && side !== '';
          side = s || side;
          return (
            <li key={i} className={`track${newSide ? ' side-break' : ''}`}>
              <span className="track-pos">{t.position}</span>
              <span className="track-title">{t.title}</span>
              <span className="track-dur">{t.duration}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Identifiers({ d }: { d: DiscogsInfo }) {
  return (
    <details className="fold small-fold">
      <summary>Barcodes and matrix numbers <span className="count">{d.identifiers.length}</span></summary>
      <dl className="details compact">
        {d.identifiers.map((i, n) => (
          <div key={n}>
            <dt>{i.type}{i.description ? ` (${i.description})` : ''}</dt>
            <dd className="mono">{i.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function OtherPressings({ releaseId }: { releaseId: number }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [filter, setFilter] = useState<'all' | 'vinyl' | 'cd'>('all');
  const [error, setError] = useState('');
  useEffect(() => {
    if (open && !versions) api.versions(releaseId).then((v) => setVersions(v.versions)).catch((e) => setError(e.message));
  }, [open, versions, releaseId]);
  const shown = (versions ?? []).filter((v) => filter === 'all' || v.media === filter);
  return (
    <details className="fold small-fold" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Other pressings {versions && <span className="count">{versions.length}</span>}</summary>
      {error && <p className="error">{error}</p>}
      {!versions && !error && <p className="muted small">Loading from Discogs…</p>}
      {versions && (
        <>
          <div className="segmented small-seg" role="group" aria-label="Format">
            {(['all', 'vinyl', 'cd'] as const).map((m) => (
              <button key={m} aria-pressed={filter === m} onClick={() => setFilter(m)}>
                {m === 'all' ? 'All' : m === 'vinyl' ? 'Vinyl' : 'CD'}
                <span className="count">{(versions ?? []).filter((v) => m === 'all' || v.media === m).length}</span>
              </button>
            ))}
          </div>
          <ul className="versions">
            {shown.map((v) => (
              <li key={v.releaseId} className={v.releaseId === releaseId ? 'this' : ''}>
                <a href={`#/release/${v.releaseId}`}>
                  <span className="v-year">{v.year ?? '—'}</span>
                  <span className="v-main">
                    <strong>{v.format || '—'}</strong>
                    <span className="muted">{[v.country, v.label, v.catno].filter(Boolean).join(' · ')}</span>
                  </span>
                  {v.releaseId === releaseId && <span className="tag tag-go">This one</span>}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export function Album({ id }: { id: number }) {
  const [r, setR] = useState<Release | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.release(id).then(setR).catch((e) => setError(e.message)), [id]);

  useEffect(() => {
    window.scrollTo(0, 0);
    load();
  }, [load]);

  if (error) return <p className="error">{error} <a href="#/">Back to the shelf</a></p>;
  if (!r) return null;

  const copy = r.copyDetails[0];
  const d = r.discogs;
  const fmt = parseFormat(d?.format || r.format);
  const barcode = d?.identifiers.find((i) => i.type === 'Barcode')?.value;
  const details: [string, string | number | null | undefined][] = [
    ['Format', `${fmt.discs > 1 ? `${fmt.discs} × ` : ''}${fmt.medium}${fmt.words.length ? ` · ${fmt.words.join(', ')}` : ''}`],
    ['Label', d ? d.labels.map((l) => l.name).filter((x, i, a) => a.indexOf(x) === i).join(', ') : r.labels],
    ['Catalogue no.', d ? d.labels.map((l) => l.catno).filter((x, i, a) => x && a.indexOf(x) === i).join(', ') : r.catno],
    ['Country', d?.country],
    ['Released', d?.released || r.year || 'Unknown'],
    ['Genre', d ? [...d.genres, ...d.styles].join(', ') : ''],
    ['Barcode', barcode],
  ];
  const yours: [string, string | number | null | undefined][] = [
    ['Added', copy ? formatDate(copy.dateAdded) : ''],
    ['Folder', copy && copy.folder !== 'Uncategorized' ? copy.folder : ''],
    ['Media condition', copy?.mediaCondition],
    ['Sleeve condition', copy?.sleeveCondition],
    ['Your rating', copy?.rating ? '★'.repeat(copy.rating) : ''],
    ['Copies', r.copies > 1 ? `${r.copies} in your collection` : r.copies === 0 ? 'Not in your collection' : ''],
  ];
  const rows = (list: typeof details) => list.filter(([, v]) => v !== '' && v != null).map(([k, v]) => (
    <div key={k}>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  ));

  return (
    <article className="album">
      <a href="#/" className="back" onClick={(e) => { if (history.length > 1) { e.preventDefault(); history.back(); } }}>← Back</a>
      <div className="album-body">
        <Sleeve item={r} size="large" />
        <div className="album-info">
          <p className="album-artist">{r.artist}</p>
          <h1 className="album-title">{r.title}</h1>
          <Actions release={r} reload={load} />
          <dl className="details">
            {rows(details)}
            {rows(yours)}
          </dl>
          {copy?.notes && <p className="notes">{copy.notes}</p>}

          {d ? (
            <>
              <p className="attribution">
                <a href={d.url} target="_blank" rel="noopener">Data provided by Discogs</a>
              </p>
              <Tracklist d={d} />
              {d.identifiers.length > 1 && <Identifiers d={d} />}
              {d.masterId && <OtherPressings releaseId={r.releaseId} />}
            </>
          ) : (
            <section className="tracklist pending">
              <h2>Tracklist</h2>
              <p className="muted">{r.discogsError ? `Couldn’t load details from Discogs: ${r.discogsError}` : 'Album art and the tracklist come from Discogs, which isn’t connected.'}</p>
            </section>
          )}
        </div>
      </div>
    </article>
  );
}
