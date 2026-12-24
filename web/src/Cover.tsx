import { useEffect, useRef, useState } from 'react';
import { badge } from './formats.ts';
import type { Item, Media } from './api.ts';
import { catalog, discogs } from './core/app.ts';

// The real cover comes straight from Discogs' image server; its address is looked up
// (and kept at most 6 hours) only once the cover scrolls into view.
// Underneath, and whenever there is no image, a typographic sleeve whose colours
// and layout come from the release, so every album still looks different.

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** What kind of disc sits behind the sleeve. */
function discOf(item: { media?: Media; format: string }): 'vinyl' | 'cd' | null {
  if (item.media === 'vinyl' || item.media === 'cd') return item.media;
  const f = item.format.split(',')[0] ?? '';
  if (/\bCD/i.test(f)) return 'cd';
  if (/LP|Vinyl|"/i.test(f)) return 'vinyl';
  return null;
}

/** The sleeve with the record or CD peeking out from behind it. */
export function Sleeve({ item, size = 'grid', art = true }: { item: Pick<Item, 'artist' | 'title' | 'format' | 'releaseId'> & { media?: Media }; size?: 'grid' | 'large'; art?: boolean }) {
  const disc = discOf(item);
  if (!disc) return <Cover item={item} size={size} art={art} />;
  const hue = hash(`${item.releaseId}${item.title}`) % 360;
  return (
    <div className={`sleeve sleeve-${size} has-${disc}`}>
      <span className={`disc disc-${disc}`} style={{ '--label': `oklch(0.62 0.13 ${hue})` } as React.CSSProperties} aria-hidden="true"><span className="disc-face" /></span>
      <Cover item={item} size={size} art={art} />
    </div>
  );
}

function useCover(id: number, size: 'full' | 'thumb', el: React.RefObject<HTMLElement | null>, wanted: boolean) {
  const [url, setUrl] = useState(() => catalog.coverCached(id, size));
  useEffect(() => {
    setUrl(catalog.coverCached(id, size));
    return catalog.onCovers(() => {
      const next = catalog.coverCached(id, size);
      if (next !== undefined) setUrl(next);
    });
  }, [id, size]);
  useEffect(() => {
    if (!wanted || url !== undefined || !discogs.connected || !el.current) return;
    let cancelled = false;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      await catalog.bulk; // a collection-wide refresh may already bring this one
      if (cancelled || catalog.coverCached(id, size) !== undefined) return setUrl(catalog.coverCached(id, size));
      catalog.coverUrl(id, size).then((u) => !cancelled && setUrl(u), () => !cancelled && setUrl(null));
    }, { rootMargin: '300px' });
    io.observe(el.current);
    return () => { cancelled = true; io.disconnect(); };
  }, [id, size, url, wanted, el]);
  return url;
}

export function Cover({ item, size = 'grid', art = true }: { item: Pick<Item, 'artist' | 'title' | 'format' | 'releaseId'> & { media?: Media }; size?: 'grid' | 'large' | 'small' | 'tiny'; art?: boolean }) {
  const [img, setImg] = useState<'loading' | 'ok' | 'none'>('loading');
  const ref = useRef<HTMLDivElement>(null);
  const url = useCover(item.releaseId, size === 'tiny' || size === 'small' ? 'thumb' : 'full', ref, art);
  const h = hash(`${item.releaseId}${item.title}`);
  const hue = h % 360;
  const hue2 = (hue + 25 + ((h >> 9) % 60)) % 360;
  const layout = (h >> 4) % 3;
  const style = {
    '--c1': `oklch(0.42 0.11 ${hue})`,
    '--c2': `oklch(0.26 0.07 ${hue2})`,
    '--ink': `oklch(0.95 0.03 ${hue})`,
  } as React.CSSProperties;
  return (
    <div ref={ref} className={`cover cover-${size} cover-l${layout}`} style={style} {...(size === 'tiny' || size === 'small' ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `${item.title} by ${item.artist}` })}>
      <div className="cover-art" aria-hidden="true">
        {layout === 1 && <span className="cover-disc" />}
        <span className="cover-title">{item.title}</span>
        <span className="cover-artist">{item.artist}</span>
      </div>
      {art && url && img !== 'none' && (
        <img
          key={url}
          className={`cover-img${img === 'ok' ? ' shown' : ''}`}
          src={url}
          referrerPolicy="no-referrer"
          alt=""
          loading={size === 'large' ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setImg('ok')}
          onError={() => setImg('none')}
        />
      )}
      {(size === 'grid' || size === 'large') && <span className="cover-badge" aria-hidden="true">{badge(item.format)}</span>}
    </div>
  );
}
