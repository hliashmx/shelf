import { useEffect, useState } from 'react';
import { api, type Item } from './api.ts';
import { Cover } from './Cover.tsx';

/** "Add from your shelf": search the collection and add with one click. */
export function AddAlbum({ exclude, onAdd, placeholder }: { exclude: number[]; onAdd: (releaseId: number) => Promise<unknown>; placeholder: string }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Item[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (!q.trim()) return setResults([]);
    const t = setTimeout(() => api.list({ media: 'all', sort: 'artist', q }).then(setResults).catch(() => setResults([])), 150);
    return () => clearTimeout(t);
  }, [q]);

  const seen = new Set<number>();
  const shown = results.filter((r) => !exclude.includes(r.releaseId) && !seen.has(r.releaseId) && seen.add(r.releaseId)).slice(0, 6);

  return (
    <div className="add-album">
      <label>
        <span className="visually-hidden">{placeholder}</span>
        <input type="search" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {q.trim() && (
        <ul className="add-results">
          {shown.length === 0 && <li className="muted add-none">Nothing on your shelf matches “{q}”.</li>}
          {shown.map((r) => (
            <li key={r.releaseId}>
              <Cover item={r} size="tiny" />
              <span className="add-text">
                <strong>{r.title}</strong>
                <span className="muted">{r.artist}</span>
              </span>
              <button
                className="pill"
                disabled={busy === r.releaseId}
                onClick={async () => {
                  setBusy(r.releaseId);
                  try { await onAdd(r.releaseId); } finally { setBusy(null); }
                }}
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
