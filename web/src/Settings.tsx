import { useEffect, useRef, useState } from 'react';
import { autoSync, discogs, forgetDevice, settings, store, sync } from './core/app.ts';
import { merge, parseDoc } from './core/store.ts';
import { TasteForm } from './Taste.tsx';
import { api, changed, discogsStatus, resetDiscogsStatus, type DiscogsStatus } from './api.ts';

const ago = (ms: number) => {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
};

/** A suggestion for the data repository: on <you>.github.io it's <you>/shelf-data. */
const suggestedRepo = () => {
  const m = /^([\w-]+)\.github\.io$/.exec(location.hostname);
  return m ? `${m[1]}/shelf-data` : '';
};

function Secret({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="small muted">{label}</span>
      <input id={id} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function DiscogsBox() {
  const [status, setStatus] = useState<DiscogsStatus | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { discogsStatus().then(setStatus); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await discogs.get<{ username: string }>('/oauth/identity', token);
      settings.discogsToken = token;
      setToken('');
      resetDiscogsStatus();
      setStatus(await discogsStatus());
      changed();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card">
      <h2>Discogs</h2>
      {status?.connected ? (
        <>
          <p>Connected as <strong>{status.username}</strong>. Your token is kept only in this browser.</p>
          <button className="pill" onClick={() => { settings.discogsToken = ''; resetDiscogsStatus(); setStatus({ connected: false }); }}>Disconnect on this device</button>
        </>
      ) : (
        <form onSubmit={save}>
          <p>
            Covers, search, your wishlist and prices come from Discogs. Make a personal access token on{' '}
            <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">discogs.com → Settings → Developers</a> and paste it here.
            It stays in this browser only: it is never synced or uploaded anywhere except to Discogs itself.
          </p>
          {status?.error && <p className="error">{status.error}</p>}
          <Secret id="discogs-token" label="Personal access token" value={token} onChange={setToken} />
          {error && <p className="error">{error}</p>}
          <button className="pill pill-solid" disabled={!token.trim() || busy}>{busy ? 'Checking…' : 'Connect'}</button>
        </form>
      )}
    </section>
  );
}

function SyncBox() {
  const [cfg, setCfg] = useState(settings.sync);
  const [repo, setRepo] = useState(cfg?.repo ?? suggestedRepo());
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);
  useEffect(() => sync.onStatus(() => tick((n) => n + 1)), []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const full = await sync.check({ repo: repo.trim(), token: token.trim() });
      settings.sync = { repo: full, token: token.trim() };
      setCfg(settings.sync);
      setToken('');
      await sync.sync();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const s = sync.status;
  return (
    <section className="settings-card">
      <h2>Sync between your devices</h2>
      {cfg ? (
        <>
          <p>Your collection, Listen next, lists and decisions sync through the private repository <strong>{cfg.repo}</strong>.</p>
          <p className={s.state === 'error' ? 'error' : 'muted'} role="status">
            {s.state === 'syncing' ? 'Syncing…' : s.state === 'error' ? s.error : s.at ? `Last synced ${ago(s.at)}.` : 'Not synced yet.'}
          </p>
          <div className="row-actions">
            <button className="pill pill-solid" onClick={() => void sync.sync().catch(() => {})} disabled={s.state === 'syncing'}>Sync now</button>
            <button className="pill" onClick={() => { settings.sync = null; setCfg(null); sync.status = { state: 'off' }; tick((n) => n + 1); }}>Turn off on this device</button>
          </div>
        </>
      ) : (
        <form onSubmit={save}>
          <p>
            To see the same Shelf on your iPhone and Mac, your data is kept in a <strong>private</strong> GitHub repository of yours.
            Make a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token</a> with access to
            only that repository and <em>Contents: Read and write</em>. Like the Discogs token, it stays in this browser.
          </p>
          <label className="field" htmlFor="sync-repo">
            <span className="small muted">Private repository</span>
            <input id="sync-repo" placeholder="you/shelf-data" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={repo} onChange={(e) => setRepo(e.target.value)} />
          </label>
          <Secret id="sync-token" label="GitHub token" value={token} onChange={setToken} />
          {error && <p className="error">{error}</p>}
          <button className="pill pill-solid" disabled={!repo.trim() || !token.trim() || busy}>{busy ? 'Checking…' : 'Turn on sync'}</button>
        </form>
      )}
    </section>
  );
}

function AutoBox() {
  const [, tick] = useState(0);
  const [connected, setConnected] = useState(false);
  useEffect(() => { discogsStatus().then((d) => setConnected(d.connected)); }, []);
  useEffect(() => autoSync.onStatus(() => tick((n) => n + 1)), []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const s = autoSync.status();
  const did = s.last && [
    s.last.added && `${s.last.added} added`,
    s.last.changed && `${s.last.changed} updated`,
    s.last.removed && `${s.last.removed} removed`,
  ].filter(Boolean).join(', ');
  return (
    <section className="settings-card">
      <h2>Your collection and wishlist</h2>
      {connected ? (
        <>
          <label className="check">
            <input type="checkbox" checked={s.on} onChange={(e) => { autoSync.on = e.target.checked; if (e.target.checked) void autoSync.maybe(); }} />
            <span>Keep in step with Discogs automatically</span>
          </label>
          <p className="small muted">
            When Shelf opens or comes back to the front, at most every 30 minutes, it reads your Discogs collection and wishlist.
            New records are added, changes are copied, and records you removed on Discogs come off the shelf.
            Albums from a CSV or added here that aren’t on Discogs are kept. Nothing on Discogs is changed.
          </p>
          <p className={s.error ? 'error' : 'muted'} role="status">
            {s.running ? 'Syncing with Discogs…'
              : s.error ? s.error
              : s.at ? `Last synced ${ago(s.at)}${s.last ? ` · ${s.last.rows} records${did ? `: ${did}` : ', no changes'}` : ''}.`
              : 'Not synced yet.'}
          </p>
          <div className="row-actions">
            <button className="pill pill-solid" onClick={() => void autoSync.run()} disabled={s.running}>Sync now</button>
            <a className="pill" href="#/import">Import a CSV…</a>
          </div>
        </>
      ) : (
        <>
          <p>Connect Discogs above and Shelf keeps your collection and wishlist up to date by itself. Or add albums from a Discogs CSV export.</p>
          <a className="pill" href="#/import">Import a CSV…</a>
        </>
      )}
    </section>
  );
}

function TasteBox() {
  const [saved, setSaved] = useState(false);
  return (
    <section className="settings-card">
      <h2>Vinyl or CD</h2>
      <p>What usually matters to you. The vinyl-or-CD helper weighs every album against this.</p>
      <TasteForm start={api.taste()} button="Save" onSaved={() => setSaved(true)} />
      {saved && <p className="muted" role="status">Saved.</p>}
    </section>
  );
}

function BackupBox() {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const download = () => {
    const blob = new Blob([JSON.stringify(store.doc, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shelf-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const restore = async (f: File) => {
    try {
      store.replace(merge(store.doc, parseDoc(await f.text())), 'local');
      changed();
      setMsg('Backup added to this Shelf.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <section className="settings-card">
      <h2>Backup</h2>
      <p>A file with all your own data (no tokens). Restoring merges it with what is here; nothing is deleted.</p>
      <div className="row-actions">
        <button className="pill" onClick={download}>Download backup</button>
        <button className="pill" onClick={() => input.current?.click()}>Restore from a backup…</button>
        <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void restore(e.target.files[0])} />
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      <p className="small muted">
        <button className="link-btn danger" onClick={() => {
          if (confirm('Remove Shelf’s data and tokens from this browser? The copy in your private repository stays.')) {
            forgetDevice();
            location.hash = '#/';
            location.reload();
          }
        }}>Forget this device</button>
      </p>
    </section>
  );
}

export function Settings() {
  return (
    <div className="settings">
      <div className="page-head"><h1>Settings</h1></div>
      <DiscogsBox />
      <AutoBox />
      <TasteBox />
      <SyncBox />
      <BackupBox />
      <p className="small muted center-text">
        On iPhone: open this page in Safari, tap Share, then <strong>Add to Home Screen</strong>.
      </p>
    </div>
  );
}
