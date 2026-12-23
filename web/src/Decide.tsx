import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type DecideOption, type DecideOptions, type Market, type Saved } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { bestPrice, euro, recommend, type Answers, type Side } from './recommend.ts';

type Step = 'intro' | 0 | 1 | 2 | 'result';
const KEYS = ['artwork', 'fullPlay', 'skip'] as const;

function questions(o: DecideOptions) {
  const l = o.listening;
  const length = [l.tracks ? `${l.tracks} tracks` : '', l.minutes ? `${l.minutes} minutes` : ''].filter(Boolean).join(', ');
  return [
    { q: 'Do you want the artwork, or to support a small artist?', hint: 'Yes points to vinyl.' },
    { q: 'Will you play it start to finish, happy to flip sides?', hint: `${l.sides ? `The vinyl has ${l.sides} sides. ` : ''}Yes points to vinyl.` },
    { q: 'Is it long, or will you skip between tracks?', hint: `${length ? `Discogs lists ${length}. ` : ''}Yes points to CD.` },
  ];
}

const optionText = (o: DecideOption) =>
  [o.year ?? '—', o.country, o.format, [o.label, o.catno].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

const parseEuro = (s: string) => {
  const n = Number(s.replace(/[€\s]/g, '').replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

function PriceCard({
  album, side, options, selected, onSelect, market, shop, onShop, recommended, chosen, onChoose,
}: {
  album: { title: string; artist: string }; side: Side; options: DecideOption[]; selected: number | null; onSelect: (id: number) => void;
  market: Market | 'loading' | { error: string } | undefined; shop: string; onShop: (v: string) => void;
  recommended: boolean; chosen: boolean; onChoose: () => void;
}) {
  const name = side === 'vinyl' ? 'Vinyl' : 'CD';
  const opt = options.find((o) => o.releaseId === selected);
  if (!options.length) {
    return (
      <div className="price-card empty">
        <h2>{name}</h2>
        <p className="muted">There’s no {name.toLowerCase()} version of this album on Discogs.</p>
      </div>
    );
  }
  return (
    <div className={`price-card${recommended ? ' recommended' : ''}${chosen ? ' chosen' : ''}`}>
      <div className="price-head">
        <h2>{name}</h2>
        {recommended && <span className="tag tag-go">Recommended</span>}
      </div>
      {opt && (
        <a href={`#/release/${opt.releaseId}`} className="price-cover">
          <Sleeve item={{ releaseId: opt.releaseId, title: album.title, artist: album.artist, format: opt.format, media: side }} />
        </a>
      )}
      <label className="pressing">
        <span className="small muted">Pressing</span>
        <select value={selected ?? ''} onChange={(e) => onSelect(Number(e.target.value))}>
          {options.map((o) => <option key={o.releaseId} value={o.releaseId}>{optionText(o)}</option>)}
        </select>
      </label>

      <div className="price-block">
        <span className="small muted">Lowest on Discogs</span>
        {market === undefined || market === 'loading' ? (
          <span className="price muted">Checking…</span>
        ) : 'error' in market ? (
          <span className="price-none">Couldn’t get the price: {market.error}</span>
        ) : market.blocked ? (
          <span className="price-none">Discogs doesn’t allow this release to be sold.</span>
        ) : market.lowest ? (
          <>
            <span className="price">
              {market.lowest.currency === 'EUR' ? euro(market.lowest.value) : `${market.lowest.value} ${market.lowest.currency}`}
            </span>
            <span className="small muted">excluding shipping · {market.numForSale} for sale</span>
          </>
        ) : (
          <span className="price-none">No price: nobody is selling this pressing on Discogs right now.</span>
        )}
        {selected && (
          <a className="small attribution-inline" href={`https://www.discogs.com/sell/release/${selected}`} target="_blank" rel="noopener">
            Data provided by Discogs
          </a>
        )}
      </div>

      <label className="shop">
        <span className="small muted">Price you saw in a shop</span>
        <span className="euro-input">
          <span aria-hidden="true">€</span>
          <input inputMode="decimal" placeholder="—" value={shop} onChange={(e) => onShop(e.target.value)} aria-label={`${name} price in a shop, in euros`} />
        </span>
      </label>

      <button className={`pill ${chosen ? 'pill-on' : recommended ? 'pill-solid' : ''} choose`} onClick={onChoose} aria-pressed={chosen}>
        {chosen ? `✓ You chose ${name}` : `Choose ${name}`}
      </button>
    </div>
  );
}

export function Decide({ id }: { id: number }) {
  const [o, setO] = useState<DecideOptions | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState<Step>('intro');
  const [answers, setAnswers] = useState<Answers>({});
  const [ids, setIds] = useState<{ vinyl: number | null; cd: number | null }>({ vinyl: null, cd: null });
  const [shop, setShop] = useState({ vinyl: '', cd: '' });
  const [choice, setChoice] = useState<Side | null>(null);
  const [markets, setMarkets] = useState<Record<number, Market | 'loading' | { error: string }>>({});
  const loaded = useRef(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    api.decideOptions(id).then((d) => {
      setO(d);
      const s = d.saved;
      setIds({ vinyl: s?.vinylId ?? d.defaults.vinyl, cd: s?.cdId ?? d.defaults.cd });
      if (s) {
        setAnswers(s.answers);
        setShop({ vinyl: s.shopVinyl?.toString() ?? '', cd: s.shopCd?.toString() ?? '' });
        setChoice(s.choice);
        if (KEYS.every((k) => typeof s.answers[k] === 'boolean')) setStep('result');
      }
      loaded.current = true;
    }).catch((e) => setError(e.message));
  }, [id]);

  // Prices for the two chosen pressings.
  useEffect(() => {
    if (step !== 'result') return;
    for (const rid of [ids.vinyl, ids.cd]) {
      if (!rid || markets[rid]) continue;
      setMarkets((m) => ({ ...m, [rid]: 'loading' }));
      api.market(rid)
        .then((mk) => setMarkets((m) => ({ ...m, [rid]: mk })))
        .catch((e) => setMarkets((m) => ({ ...m, [rid]: { error: e.message } })));
    }
  }, [step, ids, markets]);

  const prices = useMemo(() => {
    const listing = (rid: number | null) => {
      const m = rid ? markets[rid] : undefined;
      return m && typeof m === 'object' && 'lowest' in m && m.lowest?.currency === 'EUR' && !m.blocked ? m.lowest.value : null;
    };
    return { vinyl: bestPrice(listing(ids.vinyl), parseEuro(shop.vinyl)), cd: bestPrice(listing(ids.cd), parseEuro(shop.cd)) };
  }, [markets, ids, shop]);

  const rec = o ? recommend(answers, prices, { vinyl: o.vinyl.length > 0, cd: o.cd.length > 0 }) : null;

  // Save as you go (after the questions).
  useEffect(() => {
    if (!o || !loaded.current || step !== 'result') return;
    const t = setTimeout(() => {
      const s: Saved = {
        vinylId: ids.vinyl, cdId: ids.cd, answers, shopVinyl: parseEuro(shop.vinyl), shopCd: parseEuro(shop.cd),
        choice, recommended: rec?.side ?? null,
      };
      api.decideSave(o.albumKey, s).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [o, step, ids, answers, shop, choice, rec?.side]);

  // Y / N keys on the question screens.
  useEffect(() => {
    if (typeof step !== 'number') return;
    const on = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'y' || e.key === 'Y') answer(true);
      if (e.key === 'n' || e.key === 'N') answer(false);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (error) return <section className="page narrow"><p className="error">{error}</p><a href="#/wishlist" className="back">← Wishlist</a></section>;
  if (!o) return <p className="muted none">Looking up the vinyl and CD versions on Discogs…</p>;

  const qs = questions(o);
  const answer = (yes: boolean) => {
    if (typeof step !== 'number') return;
    setAnswers((a) => ({ ...a, [KEYS[step]]: yes }));
    setChoice(null);
    setStep(step < 2 ? ((step + 1) as Step) : 'result');
    window.scrollTo(0, 0);
  };
  const back = () => setStep(step === 'result' ? 2 : step === 0 ? 'intro' : typeof step === 'number' ? ((step - 1) as Step) : 'intro');
  const title = o.start.title;
  const artist = o.start.artist.artist;

  return (
    <section className="page decide">
      <div className="decide-top">
        <a href={`#/release/${o.start.releaseId}`} className="back">← {title}</a>
        {typeof step === 'number' && (
          <ol className="dots" aria-label={`Question ${step + 1} of 3`}>
            {[0, 1, 2].map((i) => <li key={i} className={i < step ? 'done' : i === step ? 'now' : ''} />)}
          </ol>
        )}
      </div>

      {step === 'intro' && (
        <div className="decide-card intro">
          <p className="eyebrow">Vinyl or CD?</p>
          <h1>{title}</h1>
          <p className="muted">{artist}</p>
          <p>Three quick questions, then the vinyl and CD prices side by side.</p>
          <p className="small muted">
            Discogs has {o.vinyl.length} vinyl and {o.cd.length} CD version{o.cd.length === 1 ? '' : 's'} of this album.
          </p>
          <button className="pill pill-solid big" onClick={() => setStep(0)} autoFocus>Start</button>
        </div>
      )}

      {typeof step === 'number' && (
        <div className="decide-card question" key={step}>
          <p className="eyebrow">Question {step + 1} of 3</p>
          <h1>{qs[step].q}</h1>
          <p className="muted">{qs[step].hint}</p>
          <div className="yes-no">
            <button className={`answer${answers[KEYS[step]] === true ? ' picked' : ''}`} onClick={() => answer(true)}>Yes</button>
            <button className={`answer${answers[KEYS[step]] === false ? ' picked' : ''}`} onClick={() => answer(false)}>No</button>
          </div>
          <button className="link-btn" onClick={back}>Back</button>
        </div>
      )}

      {step === 'result' && rec && (
        <div className="result-view">
          <div className="verdict" role="status">
            <p className="eyebrow">We recommend</p>
            <h1>{rec.side === 'vinyl' ? 'Vinyl' : 'CD'}</h1>
            <p>{rec.reason}</p>
            {choice && (
              <p className="small">
                <strong>Your choice: {choice === 'vinyl' ? 'Vinyl' : 'CD'}.</strong>{' '}
                {choice !== rec.side ? 'You overruled the suggestion.' : ''}{' '}
                <a href={`#/release/${choice === 'vinyl' ? ids.vinyl : ids.cd}`}>Open this pressing</a>
              </p>
            )}
          </div>

          <div className="compare">
            {(['vinyl', 'cd'] as const).map((side) => (
              <PriceCard
                key={side}
                album={{ title, artist }}
                side={side}
                options={o[side]}
                selected={ids[side]}
                onSelect={(rid) => setIds((x) => ({ ...x, [side]: rid }))}
                market={ids[side] ? markets[ids[side]!] : undefined}
                shop={shop[side]}
                onShop={(v) => setShop((x) => ({ ...x, [side]: v }))}
                recommended={rec.side === side}
                chosen={choice === side}
                onChoose={() => setChoice(choice === side ? null : side)}
              />
            ))}
          </div>
          <p className="small muted center-text">
            Discogs prices are the lowest current listing, excluding shipping. Shop prices you type are used too: the lower one counts.
          </p>
          <div className="center-text">
            <button className="link-btn" onClick={() => setStep(0)}>Answer the questions again</button>
          </div>
        </div>
      )}
    </section>
  );
}
