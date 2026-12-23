import { useCallback, useEffect, useState } from 'react';
import { api, type Album } from './api.ts';
import { SortableList } from './Sortable.tsx';
import { AddAlbum } from './AddAlbum.tsx';
import { AlbumText, Icon, IconButton, RowCover, shortDate } from './Rows.tsx';

export function ListenNext() {
  const [data, setData] = useState<{ queue: Album[]; listened: Album[] } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.queue().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const act = (p: Promise<unknown>) => p.then(load).catch((e) => { setError(e.message); load(); });

  if (!data) return error ? <p className="error">{error}</p> : null;
  const { queue, listened } = data;

  return (
    <section className="page narrow">
      <header className="page-head">
        <h1>Listen next</h1>
        <p className="muted">
          {queue.length === 0 ? 'Nothing queued.' : `${queue.length} album${queue.length > 1 ? 's' : ''} · drag to change the order`}
        </p>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {queue.length === 0 ? (
        <div className="empty-card">
          <p>Queue albums you want to hear: use <strong>Listen next</strong> on an album’s page, or search your shelf below.</p>
        </div>
      ) : (
        <SortableList
          items={queue}
          id={(a) => a.releaseId}
          label={(a) => a.title}
          onReorder={(next) => {
            setData({ ...data, queue: next });
            act(api.queueOrder(next.map((a) => a.releaseId)));
          }}
          render={(a, i, handle) => (
            <div className={`row-inner${i === 0 ? ' first' : ''}`}>
              {handle}
              <span className="row-n">{i + 1}</span>
              <RowCover a={a} big={i === 0} />
              <div className="row-main">
                {i === 0 && <span className="eyebrow">Up next</span>}
                <AlbumText a={a} />
              </div>
              <div className="row-actions">
                {i > 0 && (
                  <IconButton label={`Move ${a.title} to the top`} onClick={() => act(api.queueAdd(a.releaseId, 'top'))}>{Icon.top}</IconButton>
                )}
                <IconButton label={`Remove ${a.title} from Listen next`} onClick={() => act(api.queueRemove(a.releaseId))}>{Icon.x}</IconButton>
                {i === 0 ? (
                  <button className="pill pill-solid" aria-label={`Mark ${a.title} as listened`} onClick={() => act(api.queueListened(a.releaseId))}>{Icon.check} Listened</button>
                ) : (
                  <IconButton tone="go" label={`Mark ${a.title} as listened`} onClick={() => act(api.queueListened(a.releaseId))}>{Icon.check}</IconButton>
                )}
              </div>
            </div>
          )}
        />
      )}

      <AddAlbum
        exclude={queue.map((a) => a.releaseId)}
        placeholder="Add an album from your shelf…"
        onAdd={(id) => act(api.queueAdd(id))}
      />

      {listened.length > 0 && (
        <details className="fold">
          <summary>Listened <span className="count">{listened.length}</span></summary>
          <ol className="rows plain">
            {listened.map((a) => (
              <li key={a.releaseId} className="row">
                <div className="row-inner">
                  <RowCover a={a} />
                  <div className="row-main">
                    <AlbumText a={a} />
                  </div>
                  <span className="row-date muted">{a.listenedAt ? shortDate(a.listenedAt) : ''}</span>
                  <div className="row-actions">
                    <IconButton label={`Queue ${a.title} again`} onClick={() => act(api.queueAdd(a.releaseId))}>{Icon.again}</IconButton>
                    <IconButton label={`Forget ${a.title}`} onClick={() => act(api.queueRemove(a.releaseId))}>{Icon.x}</IconButton>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
