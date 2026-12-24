import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type DecideOption, type DecideOptions, type Market, type Saved } from './api.ts';
import { Sleeve } from './Cover.tsx';
import { pickBuy } from './core/decide.ts';
import { EuroInput, LEVELS, TasteForm, parseEuro } from './Taste.tsx';
import {
  BASE_TASTE, REASONS, assess, bestPrice, euro, questionsFor,
  type Answers, type BySide, type Lesson, type Level, type Question, type Side, type Taste, type Verdict,
} from './recommend.ts';

type Step = 'intro' | 'taste' | number | 'result';
type MarketState = Market | 'loading' | { error: string };
const SIDES = ['vinyl', 'cd'] as const;
const label = (s: Side) => (s === 'vinyl' ? 'Vinyl' : 'CD');

function questionText(q: Question, o: DecideOptions): { q: string; hint: string } {
  const l = o.listening;
  const length = [l.tracks ? `${l.tracks} tracks` : '', l.minutes ? `${l.minutes} minutes` : ''].filter(Boolean).join(', ');
  return {
    love: { q: 'How much do you love this album?', hint: 'If you don’t, leaving it is a fine answer.' },
    listen: { q: 'Will you sit down and play it start to finish?', hint: l.sides ? `The vinyl has ${l.sides} sides.` : 'Rather than in the background or on the go.' },
    jump: { q: 'Will you skip between tracks?', hint: length ? `It has ${length}.` : '' },
    sleeve: { q: 'How much do you want this sleeve?', hint: 'The artwork, big, in your hands.' },
    urgent: { q: 'How much do you want it right now?', hint: 'If you can wait, Shelf may suggest holding out for a better price.' },
  }[q];
}

/** Start from the old yes/no answers where there are some. */
function startAnswers(s: Saved | null): Answers {
  if (!s) return {};
  const { artwork, fullPlay, skip, ...rest } = s.answers;
  const level = (b?: boolean): { v?: Level } => (b === undefined ? {} : { v: b ? 3 : 0 });
  const old: Answers = {};
  const a = level(artwork).v, f = level(fullPlay).v, k = level(skip).v;
  if (a !== undefined) old.sleeve = a;
  if (f !== undefined) old.listen = f;
  if (k !== undefined) old.jump = k;
  return { ...old, ...rest };
}

const optionText = (o: DecideOption) =>
  [o.year ?? '—', o.country, o.format, [o.label, o.catno].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

const isMarket = (m: MarketState | undefined): m is Market => typeof m === 'object' && 'numForSale' in m;
const listing = (m: MarketState | undefined) => (isMarket(m) && !m.blocked && m.lowest?.currency === 'EUR' ? m.lowest.value : null);

function headline(v: Verdict) {
  if (v.kind === 'skip') return 'Skip it';
  if (v.kind === 'wait') return 'Wait';
  const f = label(v.kind);
  return v.strength === 'clearly' ? `${f}, clearly` : v.strength === 'barely' ? `${f}, just barely` : v.strength === 'only' ? f : `${f}, probably`;
}

function Pushes({ v }: { v: Verdict }) {
  if (!v.pushes.length) return null;
  const max = v.pushes[0].weight;
  return (
    <div className="pushes">
      {SIDES.map((side) => {
        const mine = v.pushes.filter((p) => p.to === side);
        return (
          <div key={side}>
            <h2>For {side === 'vinyl' ? 'vinyl' : 'CD'}</h2>
            {mine.length ? (
              <ul>
                {mine.map((p) => (
                  <li key={p.key}>
                    <span>{p.text}</span>
                    <span className="push-bar" aria-hidden="true"><span style={{ width: `${Math.max(6, (p.weight / max) * 100)}%` }} /></span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nothing here.</p>}
          </div>
        );
      })}
    </div>
  );
}

function PriceCard({
  album, side, options, selected, suggested, onSelect, markets, shop, onShop, ship, onShip, recommended, chosen,
}: {
  album: { title: string; artist: string }; side: Side; options: DecideOption[]; selected: number | null; suggested: boolean;
  onSelect: (id: number) => void; markets: Record<number, MarketState>; shop: string; onShop: (v: string) => void;
  ship: string; onShip: (v: string) => void; recommended: boolean; chosen: boolean;
}) {
  const name = label(side);
  const opt = options.find((o) => o.releaseId === selected);
  if (!options.length) {
    return (
      <div className="price-card empty">
        <h2>{name}</h2>
        <p className="muted">There’s no {side === 'vinyl' ? 'vinyl' : 'CD'} version of this album on Discogs.</p>
      </div>
    );
  }
  const market = selected ? markets[selected] : undefined;
  const typed = [parseEuro(ship) && `${euro(parseEuro(ship)!)} shipping`, parseEuro(shop) && `${euro(parseEuro(shop)!)} in a shop`].filter(Boolean).join(', ');
  return (
    <div className={`price-card${recommended ? ' recommended' : ''}${chosen ? ' chosen' : ''}`}>
      <div className="price-head">
        <h2>{name}</h2>
        {chosen ? <span className="tag tag-go">Your choice</span> : recommended && <span className="tag tag-go">Recommended</span>}
      </div>
      {opt && (
        <a href={`#/release/${opt.releaseId}`} className="price-cover">
          <Sleeve item={{ releaseId: opt.releaseId, title: album.title, artist: album.artist, format: opt.format, media: side }} />
        </a>
      )}
      <label className="pressing">
        <span className="small muted">{suggested ? 'Suggested pressing' : 'Pressing'}</span>
        <select value={selected ?? ''} onChange={(e) => onSelect(Number(e.target.value))}>
          {options.map((o) => {
            const p = listing(markets[o.releaseId]);
            return <option key={o.releaseId} value={o.releaseId}>{p !== null ? `${euro(p)} · ` : ''}{optionText(o)}</option>;
          })}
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
            <span className="small muted">excluding shipping, any condition · {market.numForSale} for sale</span>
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

      <details className="fold add-price">
        <summary>{typed || 'Add a price'}</summary>
        <EuroInput label={`${name} shipping from Discogs, in euros`} hint="Shipping from Discogs" value={ship} onChange={onShip} />
        <EuroInput label={`${name} price in a shop, in euros`} hint="Price you saw in a shop" value={shop} onChange={onShop} />
      </details>
    </div>
  );
}

export function Decide({ id }: { id: number }) {
  const [o, setO] = useState<DecideOptions | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState<Step>('intro');
  const [taste, setTaste] = useState<Taste | null>(() => api.taste());
  const [answers, setAnswers] = useState<Answers>({});
  const [pinned, setPinned] = useState<BySide<number | null>>({ vinyl: null, cd: null });
  const [shop, setShop] = useState({ vinyl: '', cd: '' });
  const [ship, setShip] = useState({ vinyl: '', cd: '' });
  const [choice, setChoice] = useState<Saved['choice']>(null);
  const [saidThen, setSaidThen] = useState<Saved['recommended']>(null); // the verdict when you chose
  const [watch, setWatch] = useState<{ waitSide?: Side; waitId?: number }>({}); // whose price to follow while waiting
  const [why, setWhy] = useState<string | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [markets, setMarkets] = useState<Record<number, MarketState>>({});
  const asked = useRef(new Set<number>());

  const have = { vinyl: !!o?.vinyl.length, cd: !!o?.cd.length };
  const qs = o ? questionsFor(taste ?? BASE_TASTE, have) : [];

  useEffect(() => {
    let gone = false;
    window.scrollTo(0, 0);
    api.decideOptions(id).then((d) => {
      if (gone) return;
      setO(d);
      const s = d.saved, a = startAnswers(s), t = api.taste();
      setAnswers(a);
      if (!s) return;
      setPinned({ vinyl: s.vinylId, cd: s.cdId });
      setShop({ vinyl: s.shopVinyl?.toString() ?? '', cd: s.shopCd?.toString() ?? '' });
      setShip({ vinyl: s.shipVinyl?.toString() ?? '', cd: s.shipCd?.toString() ?? '' });
      setChoice(s.choice);
      setSaidThen(s.recommended);
      setWhy(s.why ?? null);
      setWatch({ waitSide: s.waitSide, waitId: s.waitId });
      if (t && questionsFor(t, { vinyl: !!d.vinyl.length, cd: !!d.cd.length }).every((q) => a[q] !== undefined)) setStep('result');
    }).catch((e) => { if (!gone) setError(e.message); });
    return () => { gone = true; };
  }, [id]);

  // Prices for a few good pressings of each format, and any you picked yourself.
  useEffect(() => {
    if (step !== 'result' || !o) return;
    for (const rid of [...o.candidates.vinyl, ...o.candidates.cd, pinned.vinyl, pinned.cd]) {
      if (!rid || asked.current.has(rid)) continue;
      asked.current.add(rid);
      setMarkets((m) => ({ ...m, [rid]: 'loading' }));
      api.market(rid)
        .then((mk) => setMarkets((m) => ({ ...m, [rid]: mk })))
        .catch((e) => setMarkets((m) => ({ ...m, [rid]: { error: e.message } })));
    }
  }, [step, o, pinned]);

  const ids = useMemo(() => {
    const pick = (s: Side) => pinned[s] ?? (o ? pickBuy(o.candidates[s], (rid) => listing(markets[rid])) : null);
    return { vinyl: pick('vinyl'), cd: pick('cd') };
  }, [o, pinned, markets]);

  const prices = useMemo(() => {
    const total = (s: Side) => {
      const l = ids[s] ? listing(markets[ids[s]!]) : null;
      return bestPrice(l === null ? null : l + (parseEuro(ship[s]) ?? 0), parseEuro(shop[s]));
    };
    return { vinyl: total('vinyl'), cd: total('cd') };
  }, [markets, ids, shop, ship]);

  const v = useMemo(
    () => (o && taste && step === 'result' ? assess({ taste, answers, prices, have: { vinyl: !!o.vinyl.length, cd: !!o.cd.length }, ...o.shelf, sides: o.listening.sides }) : null),
    [o, taste, answers, prices, step],
  );
  const checking = Object.values(markets).some((m) => m === 'loading');

  // Save as you go, once there is a verdict to save.
  useEffect(() => {
    if (!o || !v || checking) return;
    const t = setTimeout(() => {
      api.decideSave(o.albumKey, {
        vinylId: pinned.vinyl, cdId: pinned.cd, answers, shopVinyl: parseEuro(shop.vinyl), shopCd: parseEuro(shop.cd),
        shipVinyl: parseEuro(ship.vinyl), shipCd: parseEuro(ship.cd), choice, why, ...watch, recommended: choice ? saidThen : v.kind,
      }).then(() => setLesson(api.lesson())).catch((e) => setError(e.message));
    }, 400);
    return () => clearTimeout(t);
  }, [o, v?.kind, checking, pinned, answers, shop, ship, choice, saidThen, why, watch]);

  const answer = (a: Level) => {
    if (typeof step !== 'number') return;
    setAnswers((x) => ({ ...x, [qs[step]]: a }));
    setStep(step + 1 < qs.length ? step + 1 : 'result');
    window.scrollTo(0, 0);
  };

  // 1–4 answer the question screens from the keyboard.
  useEffect(() => {
    if (typeof step !== 'number') return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (/^[1-4]$/.test(e.key)) answer((Number(e.key) - 1) as Level);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (error) return <section className="page narrow"><p className="error">{error}</p><a href="#/wishlist" className="back">← Wishlist</a></section>;
  if (!o) return <p className="muted none">Looking up the vinyl and CD versions on Discogs…</p>;

  const title = o.start.title;
  const artist = o.start.artist.artist;
  const choose = (c: NonNullable<Saved['choice']>) => {
    const next = choice === c ? null : c;
    setChoice(next);
    setWhy(null);
    setSaidThen(next && v ? v.kind : null);
    setWatch(next === 'wait' && v?.side && ids[v.side] ? { waitSide: v.side, waitId: ids[v.side]! } : {});
    // Keep the pressing you chose, whatever prices do later.
    if (next === 'vinyl' || next === 'cd') setPinned((p) => ({ ...p, [next]: ids[next] }));
  };
  const reasons = (choice === 'vinyl' || choice === 'cd') && saidThen && saidThen !== 'skip' && saidThen !== choice ? REASONS[choice] : null;
  const text = typeof step === 'number' ? questionText(qs[step], o) : null;

  return (
    <section className="page decide">
      <div className="decide-top">
        <a href={`#/release/${o.start.releaseId}`} className="back">← {title}</a>
        {typeof step === 'number' && (
          <ol className="dots" aria-label={`Question ${step + 1} of ${qs.length}`}>
            {qs.map((q, i) => <li key={q} className={i < step ? 'done' : i === step ? 'now' : ''} />)}
          </ol>
        )}
      </div>

      {step === 'intro' && (
        <div className="decide-card intro">
          <p className="eyebrow">Vinyl or CD?</p>
          <h1>{title}</h1>
          <p className="muted">{artist}</p>
          {choice && <p><strong>Your choice so far: {choice === 'wait' ? 'wait' : choice === 'skip' ? 'skip it' : label(choice)}.</strong></p>}
          <p>{qs.length} quick questions, weighed against what matters to you, your shelf and today’s prices.</p>
          <p className="small muted">
            Found {o.vinyl.length} vinyl and {o.cd.length} CD version{o.cd.length === 1 ? '' : 's'} on Discogs.
          </p>
          <button className="pill pill-solid big" onClick={() => setStep(taste ? 0 : 'taste')} autoFocus>Start</button>
        </div>
      )}

      {step === 'taste' && (
        <div className="decide-card">
          <p className="eyebrow">Just once</p>
          <h1>What usually matters to you?</h1>
          <p className="muted">Used for every album. Change it any time in Settings.</p>
          <TasteForm start={taste} button="Save and continue" onSaved={(t) => { setTaste(t); setStep(0); window.scrollTo(0, 0); }} />
        </div>
      )}

      {typeof step === 'number' && text && (
        <div className="decide-card question" key={step}>
          <p className="eyebrow">Question {step + 1} of {qs.length}</p>
          <h1>{text.q}</h1>
          <p className="muted">{text.hint}</p>
          <div className="scale">
            {LEVELS.map((l, i) => (
              <button key={l} className={`answer${answers[qs[step]] === i ? ' picked' : ''}`} onClick={() => answer(i as Level)}>{l}</button>
            ))}
          </div>
          <button className="link-btn" onClick={() => setStep(step === 0 ? 'intro' : step - 1)}>Back</button>
        </div>
      )}

      {step === 'result' && v && (
        <div className="result-view">
          <div className="verdict" role="status">
            <p className="eyebrow">{checking ? 'Checking prices, this may change' : 'The verdict'}</p>
            <h1>{headline(v)}</h1>
            <p>{v.reason}</p>
            {v.notes.map((n) => <p key={n} className="muted">{n}</p>)}
            {!checking && v.flip && <p className="flip">{v.flip}</p>}
            <div className="chips choices" role="group" aria-label="Your choice">
              {([v.kind, 'vinyl', 'cd', 'wait', 'skip'] as const)
                .filter((c, i, a) => a.indexOf(c) === i && ((c !== 'vinyl' && c !== 'cd') || have[c]))
                .map((c) => (
                  <button key={c} className={`pill${choice === c ? ' pill-on' : c === v.kind && !choice ? ' pill-solid' : ''}`} aria-pressed={choice === c} onClick={() => choose(c)}>
                    {choice === c && '✓ '}{c === 'wait' ? 'Wait for now' : c === 'skip' ? 'Skip it' : `Choose ${label(c)}`}
                  </button>
                ))}
            </div>
            {choice === 'wait' && watch.waitId && <p className="small muted">Find it under <a href="#/wishlist?show=waiting">Waiting</a> if it’s on your wishlist. Shelf checks the price again when you look there.</p>}
          </div>

          {reasons && (
            <div className="ask-why">
              <p><strong>You went for {choice === 'vinyl' ? 'vinyl' : 'the CD'} instead. What decided it?</strong></p>
              <div className="chips">
                {reasons.map((r) => (
                  <button key={r.why} className={`pill${why === r.why ? ' pill-on' : ''}`} aria-pressed={why === r.why} onClick={() => setWhy(why === r.why ? null : r.why)}>{r.label}</button>
                ))}
              </div>
            </div>
          )}
          {lesson && (
            <div className="ask-why">
              <p>You’ve said this three times now: <strong>{lesson.text}</strong>. Should Shelf count that from now on?</p>
              <div className="chips">
                <button className="pill pill-solid" onClick={() => { setTaste(api.lessonAnswer(lesson, true)); setLesson(null); }}>Yes, update my defaults</button>
                <button className="pill" onClick={() => { setTaste(api.lessonAnswer(lesson, false)); setLesson(null); }}>No, leave them</button>
              </div>
            </div>
          )}

          {v.pushes.length > 0 && (
            <details className="fold why-fold">
              <summary>See what pushed each way</summary>
              <Pushes v={v} />
            </details>
          )}

          <div className="compare">
            {SIDES.map((side) => (
              <PriceCard
                key={side}
                album={{ title, artist }}
                side={side}
                options={o[side]}
                selected={ids[side]}
                suggested={pinned[side] === null}
                onSelect={(rid) => setPinned((x) => ({ ...x, [side]: rid }))}
                markets={markets}
                shop={shop[side]}
                onShop={(s) => setShop((x) => ({ ...x, [side]: s }))}
                ship={ship[side]}
                onShip={(s) => setShip((x) => ({ ...x, [side]: s }))}
                recommended={v.kind === side}
                chosen={choice === side}
              />
            ))}
          </div>
          <p className="small muted center-text">
            The lower of the Discogs price (plus shipping, if you fill it in) and the shop price counts.
          </p>
          <div className="center-text">
            <button className="link-btn" onClick={() => setStep(0)}>Answer the questions again</button>
          </div>
        </div>
      )}
    </section>
  );
}
