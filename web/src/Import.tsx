import { useEffect, useRef, useState } from 'react';
import { api, discogsStatus, type DiscogsStatus, type ImportSummary } from './api.ts';

export function Import() {
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<DiscogsStatus | null>(null);
  useEffect(() => { discogsStatus().then(setStatus); }, []);

  async function sync() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.syncDiscogs());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handle(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.importCsv(await file.text(), file.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <section className="import">
      <h1>Import your collection</h1>
      <p className="muted">
        On Discogs, open your Collection, choose <strong>Export</strong>, and download the CSV. Import it
        again any time: new records are added, existing ones are updated, and nothing is deleted.
      </p>

      <label
        className={`drop${drag ? ' drag' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files[0]); }}
      >
        <input ref={input} type="file" accept=".csv,text/csv" onChange={(e) => handle(e.target.files?.[0])} />
        <span className="drop-title">Choose a Discogs CSV export</span>
        <span className="muted">or drop it here</span>
      </label>

      {status?.connected && (
        <div className="sync-box">
          <div>
            <strong>Or sync straight from Discogs</strong>
            <p className="muted small">Reads the collection of {status.username} (100 records per request) and takes off records you removed there. Nothing on Discogs is changed. Shelf also does this by itself every 30 minutes while it’s open (Settings).</p>
          </div>
          <button className="pill pill-solid" onClick={sync} disabled={busy}>{busy ? 'Working…' : 'Sync from Discogs'}</button>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <div className="result" role="status">
          <p>
            <strong>{result.rows}</strong> records read: {result.added} added, {result.updated} already on your shelf (updated).
            {!!result.removed && <> {result.removed} removed because they’re no longer in your Discogs collection.</>}
          </p>
          {result.skipped.length > 0 && (
            <p className="muted">
              Skipped {result.skipped.length} row{result.skipped.length > 1 ? 's' : ''} without a release ID
              (line {result.skipped.map((s) => s.line).join(', ')}).
            </p>
          )}
          {result.notInFile > 0 && (
            <p className="muted">{result.notInFile} records on your shelf aren't in this file. They were kept.</p>
          )}
          <a className="button" href="#/">See your shelf</a>
        </div>
      )}
    </section>
  );
}
