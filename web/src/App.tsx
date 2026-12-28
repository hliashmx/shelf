import { useEffect, useState } from 'react';
import { Shelf } from './Shelf.tsx';
import { Album } from './Album.tsx';
import { Import } from './Import.tsx';
import { ListenNext } from './ListenNext.tsx';
import { ListPage, Lists } from './Lists.tsx';
import { Search } from './Search.tsx';
import { Wishlist } from './Wishlist.tsx';
import { Decide } from './Decide.tsx';
import { Settings } from './Settings.tsx';
import { autoSync, store } from './core/app.ts';
import { Icons } from './icons.tsx';
import { ThemeToggle } from './theme.tsx';
import { api } from './api.ts';

function useHashRoute() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#\/?/, '');
}

function useQueueCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const load = () => api.queue().then((q) => setN(q.queue.length)).catch(() => {});
    load();
    addEventListener('shelf:changed', load);
    return () => removeEventListener('shelf:changed', load);
  }, []);
  return n;
}

export function App() {
  const route = useHashRoute();
  const queued = useQueueCount();
  const release = /^release\/(\d+)$/.exec(route);
  const list = /^lists\/(\d+)$/.exec(route);
  const decide = /^decide\/(\d+)$/.exec(route);
  // When another device's changes arrive, reload the page's data.
  const [rev, setRev] = useState(0);
  useEffect(() => store.onChange((origin) => {
    if (origin === 'sync') {
      setRev((n) => n + 1);
      dispatchEvent(new Event('shelf:changed'));
    }
  }), []);
  // The same when the background Discogs sync added, changed or removed records.
  // Not on pages where you may be typing (Settings, the vinyl-or-CD helper).
  const typing = route.startsWith('settings') || route.startsWith('decide/');
  useEffect(() => autoSync.onDone((r) => {
    if (!(r.added || r.changed || r.removed)) return;
    dispatchEvent(new Event('shelf:changed'));
    if (!typing) setRev((n) => n + 1);
  }), [typing]);
  const base = route.split('?')[0];
  const section = base === '' || base === 'import' || release ? 'shelf' : base.startsWith('lists') ? 'lists' : decide ? 'wishlist' : base;
  const tabs = [
    { id: 'shelf', href: '#/', label: 'Shelf', icon: Icons.shelf },
    { id: 'wishlist', href: '#/wishlist', label: 'Wishlist', icon: Icons.heart },
    { id: 'search', href: '#/search', label: 'Search', icon: Icons.search },
    { id: 'next', href: '#/next', label: 'Listen next', icon: Icons.next, badge: queued },
    { id: 'lists', href: '#/lists', label: 'Lists', icon: Icons.lists },
  ];

  useEffect(() => {
    if (route === '') window.scrollTo(0, Number(sessionStorage.getItem('shelf-scroll') ?? 0));
    else if (!release) window.scrollTo(0, 0);
  }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

  let page;
  if (release) page = <Album id={Number(release[1])} />;
  else if (decide) page = <Decide id={Number(decide[1])} />;
  else if (base === 'wishlist') page = <Wishlist />;
  else if (base === 'settings') page = <Settings />;
  else if (list) page = <ListPage id={Number(list[1])} />;
  else if (route === 'lists') page = <Lists />;
  else if (route === 'next') page = <ListenNext />;
  else if (route === 'import') page = <Import />;
  else if (base === 'search') page = <Search />;
  else page = <Shelf />;

  return (
    <>
      <header className="top">
        <a href="#/" className="wordmark" aria-label="Shelf, home">
          <span className="wordmark-dot" aria-hidden="true" />
          <span className="wordmark-text">Shelf</span>
        </a>
        <nav className="top-nav" aria-label="Sections">
          {tabs.map((t) => (
            <a key={t.id} href={t.href} aria-current={section === t.id ? 'page' : undefined}>
              {t.label}
              {!!t.badge && <span className="badge" aria-label={`${t.badge} queued`}>{t.badge}</span>}
            </a>
          ))}
        </nav>
        <div className="top-right">
          <ThemeToggle />
          <a href="#/settings" className="settings-link" aria-label="Settings" aria-current={base === 'settings' ? 'page' : undefined}>{Icons.gear}</a>
        </div>
      </header>
      <main key={rev}>{page}</main>
      <nav className="tabbar" aria-label="Sections">
        {tabs.map((t) => (
          <a key={t.id} href={t.href} aria-current={section === t.id ? 'page' : undefined}>
            <span className="tab-icon">{t.icon}{!!t.badge && <span className="badge tab-badge">{t.badge}</span>}</span>
            <span className="tab-label">{t.label === 'Listen next' ? 'Next' : t.label}</span>
          </a>
        ))}
      </nav>
      <footer className="foot">
        This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs.
        ‘Discogs’ is a trademark of Zink Media, LLC.
      </footer>
    </>
  );
}
