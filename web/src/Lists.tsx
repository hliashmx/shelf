import { useCallback, useEffect, useState } from 'react';
import { api, type ListDetail, type ListSummary } from './api.ts';
import { Cover } from './Cover.tsx';
import { SortableList } from './Sortable.tsx';
import { AddAlbum } from './AddAlbum.tsx';
import { AlbumText, Icon, IconButton, RowCover } from './Rows.tsx';

function CopyMenu({ onCopy }: { onCopy: (withArtist: boolean) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest?.('.copy-menu')) setOpen(false);
    };
    addEventListener('mousedown', close);
    addEventListener('keydown', close);
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', close); };
  }, [open]);
  const pick = (w: boolean) => { setOpen(false); onCopy(w); };
  return (
    <div className="menu-wrap copy-menu">
      <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}>Copy</button>
      {open && (
        <div className="menu menu-compact">
          <button className="menu-item" onClick={() => pick(false)}>Titles</button>
          <button className="menu-item" onClick={() => pick(true)}>Artists and titles</button>
        </div>
      )}
    </div>
  );
}

function NewList({ onCreated, autoFocus }: { onCreated: (id: number) => void; autoFocus?: boolean }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="new-list"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const l = await api.listCreate(name);
          setName('');
          setError('');
          onCreated(l.id);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }}
    >
      <label>
        <span className="visually-hidden">New list name</span>
        <input autoFocus={autoFocus} placeholder="New list, e.g. Buy next" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </label>
      <button className="pill pill-solid" disabled={!name.trim()}>Create</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

/** 4+ albums: a 2×2 grid. 2–3: a small stack of sleeves. 1: the cover. 0: an empty crate. */
function ListArt({ covers }: { covers: ListSummary['covers'] }) {
  if (covers.length >= 4) {
    return <div className="mosaic mosaic-4">{covers.slice(0, 4).map((a) => <Cover key={a.releaseId} item={a} size="small" />)}</div>;
  }
  if (covers.length === 0) return <div className="mosaic"><span className="mosaic-empty" /></div>;
  return (
    <div className={`stack stack-${covers.length}`}>
      {covers.slice().reverse().map((a, i, all) => (
        <div key={a.releaseId} className={`stack-item stack-${all.length - 1 - i}`}>
          <Cover item={a} size={all.length - 1 - i === 0 ? 'grid' : 'small'} />
        </div>
      ))}
    </div>
  );
}

export function Lists() {
  const [lists, setLists] = useState<ListSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.lists().then(setLists).catch((e) => setError(e.message)); }, []);
  if (!lists) return error ? <p className="error">{error}</p> : null;

  return (
    <section className="page">
      <header className="page-head">
        <h1>Lists</h1>
        <p className="muted">Your own ordered lists. An album can be on as many as you like.</p>
      </header>
      <NewList onCreated={(id) => (location.hash = `#/lists/${id}`)} />
      {lists.length === 0 ? (
        <div className="empty-card"><p>No lists yet. Try “Buy next” or “Greek releases”.</p></div>
      ) : (
        <ul className="list-cards">
          {lists.map((l) => (
            <li key={l.id}>
              <a href={`#/lists/${l.id}`} className="list-card">
                <ListArt covers={l.covers} />
                <span className="tile-title">{l.name}</span>
                <span className="tile-artist">
                  {l.count === 0 ? 'Empty' : `${l.count} album${l.count > 1 ? 's' : ''}`}
                  {l.count > 0 && l.owned < l.count ? ` · ${l.owned} on your shelf` : ''}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ListPage({ id }: { id: number }) {
  const [list, setList] = useState<ListDetail | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [copied, setCopied] = useState('');
  const load = useCallback(() => api.listGet(id).then((l) => { setList(l); setError(''); }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const act = (p: Promise<unknown>) => p.then(load).catch((e) => { setError(e.message); load(); });

  if (!list) return error ? <p className="error">{error} <a href="#/lists">All lists</a></p> : null;
  const owned = list.items.filter((a) => a.copies > 0).length;
  const heard = list.items.filter((a) => a.listenedAt).length;

  const copy = async (withArtist: boolean) => {
    const text = list.items.map((a) => (withArtist ? `${a.artist} – ${a.title}` : a.title)).join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(withArtist ? 'Artists and titles copied' : 'Titles copied');
    setTimeout(() => setCopied(''), 1800);
  };

  return (
    <section className="page narrow">
      <a href="#/lists" className="back">← Lists</a>
      <header className="page-head">
        {renaming ? (
          <form
            className="rename"
            onSubmit={async (e) => {
              e.preventDefault();
              try { await api.listRename(id, name); setRenaming(false); load(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
            }}
          >
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="List name"
              onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)} />
            <button className="pill pill-solid">Save</button>
            <button type="button" className="pill" onClick={() => setRenaming(false)}>Cancel</button>
          </form>
        ) : (
          <h1>{list.name}</h1>
        )}
        <p className="muted">
          {list.items.length === 0 ? 'Empty' : `${list.items.length} album${list.items.length > 1 ? 's' : ''}`}
          {list.items.length > 0 && ` · ${owned} on your shelf`}
          {heard > 0 && ` · ${heard} listened`}
        </p>
        <div className="page-actions">
          {!renaming && <button className="pill" onClick={() => { setName(list.name); setRenaming(true); }}>Rename</button>}
          {list.items.length > 0 && (
            <>
              <CopyMenu onCopy={copy} />
            </>
          )}
          <button
            className="pill pill-danger"
            onClick={() => {
              if (confirm(`Delete the list “${list.name}”? The albums stay on your shelf.`)) {
                api.listDelete(id).then(() => (location.hash = '#/lists')).catch((e) => setError(e.message));
              }
            }}
          >
            Delete list
          </button>
          <span className="copied" role="status">{copied}</span>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {list.items.length > 0 && (
        <SortableList
          items={list.items}
          id={(a) => a.releaseId}
          label={(a) => a.title}
          onReorder={(next) => {
            setList({ ...list, items: next });
            act(api.listOrder(id, next.map((a) => a.releaseId)));
          }}
          render={(a, i, handle) => (
            <div className="row-inner">
              {handle}
              <span className="row-n">{i + 1}</span>
              <RowCover a={a} />
              <div className="row-main"><AlbumText a={a} /></div>
              {a.listenedAt && <span className="tag tag-go" title="Listened">{Icon.check} Listened</span>}
              {a.copies === 0 && <span className="tag">Not on your shelf</span>}
              <div className="row-actions">
                <IconButton label={`Remove ${a.title} from ${list.name}`} onClick={() => act(api.listRemove(id, a.releaseId))}>{Icon.x}</IconButton>
              </div>
            </div>
          )}
        />
      )}

      <AddAlbum
        exclude={list.items.map((a) => a.releaseId)}
        placeholder={`Add an album to ${list.name}…`}
        onAdd={(rid) => act(api.listAdd(id, rid))}
      />
    </section>
  );
}

export { NewList };
