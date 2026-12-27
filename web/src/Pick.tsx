// "Pick for me" dialog: a random album from what the shelf shows, with Add to Listen next and Another.
import { useEffect, useRef, useState } from 'react';
import { api, type Item } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { historyFrom, pickAlbum, type PickHistory } from './pick.ts';

export function PickDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [history, setHistory] = useState<PickHistory | null>(null);
  const [shown, setShown] = useState<number[]>([]);
  const [current, setCurrent] = useState<Item | null>(null);
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    api.queue().then((q) => setHistory(historyFrom(q))).catch(() => setHistory({ queued: new Set(), listened: new Map() }));
  }, []);

  function next(h = history) {
    if (!h) return;
    const p = pickAlbum(items, h, new Set(shown));
    setCurrent(p);
    setQueued(false);
    if (p) setShown((s) => [...s, p.releaseId]);
  }
  useEffect(() => { if (history && !current) next(history); }, [history]); // eslint-disable-line react-hooks/exhaustive-deps

  async function queue() {
    if (!current) return;
    await api.queueAdd(current.releaseId, 'top');
    setQueued(true);
  }

  return (
    <dialog ref={ref} className="pick" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <p className="pick-eyebrow">Tonight, how about…</p>
      {current ? (
        <>
          <a className="pick-cover" href={`#/release/${current.releaseId}`} onClick={() => ref.current?.close()}>
            <Sleeve item={current} />
          </a>
          <h2 className="pick-title">{current.title}</h2>
          <p className="pick-artist">{current.artist}{current.year ? ` · ${current.year}` : ''} · {current.media === 'cd' ? 'CD' : 'Vinyl'}</p>
          <p className="row-actions center-row">
            <button className="pill pill-solid" onClick={queue} disabled={queued}>{queued ? 'Top of Listen next ✓' : 'Add to Listen next'}</button>
            <button className="pill" onClick={() => next()} autoFocus>Another</button>
          </p>
          <p className="small muted center">From the {items.length === 1 ? 'one album' : `${new Set(items.map((i) => i.releaseId)).size} albums`} on screen; ones you played lately come up less.</p>
        </>
      ) : (
        <p className="muted center">{history ? 'Nothing on the shelf to pick from.' : 'Picking…'}</p>
      )}
      <button className="pick-close" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
    </dialog>
  );
}
