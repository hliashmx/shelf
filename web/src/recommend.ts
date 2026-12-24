// The vinyl-or-CD verdict: what matters to you × what this album is like × what it costs.
// Every push is kept with its reason so the page can show the working.

export type Side = 'vinyl' | 'cd';
export type Level = 0 | 1 | 2 | 3; // not at all · a little · quite a bit · very much
export type Kind = Side | 'wait' | 'skip';

/** What usually matters to you. Set once, changed only by you. */
export interface Taste {
  sound: -2 | -1 | 0 | 1 | 2; // −2 prefer CD sound … +2 prefer vinyl sound
  sleeve: Level;
  ease: Level;
  cost: Level;
  space: Level;
  vinylPrice: number | null; // what you'd normally pay
  cdPrice: number | null;
  learnedAt: number; // overrules before this have been dealt with
}
export const BASE_TASTE: Taste = { sound: 0, sleeve: 2, ease: 2, cost: 2, space: 1, vinylPrice: null, cdPrice: null, learnedAt: 0 };

export const QUESTIONS = ['love', 'listen', 'jump', 'sleeve', 'urgent'] as const;
export type Question = (typeof QUESTIONS)[number];
export type Answers = Partial<Record<Question, Level>>;

export interface BySide<T> { vinyl: T; cd: T }
export interface Input {
  taste: Taste;
  answers: Answers;
  prices: BySide<number | null>; // null = unknown
  have: BySide<boolean>; // exists on Discogs
  owned: BySide<number>; // copies of this album you have
  artist: BySide<number>; // records by this artist you have
  sides: number | null;
}
export interface Push { key: string; to: Side; weight: number; text: string }
export interface Verdict {
  kind: Kind;
  side: Side | null; // the format it leans to, also when waiting
  strength: 'clearly' | 'probably' | 'barely' | 'only' | null;
  reason: string;
  pushes: Push[];
  flip: string | null;
  notes: string[];
}

/** A price gap this big counts in full. */
const FULL_GAP = 20;
const name = (s: Side) => (s === 'vinyl' ? 'vinyl' : 'CD');
const other = (s: Side): Side => (s === 'vinyl' ? 'cd' : 'vinyl');
const cents = (n: number) => Math.round(n * 100) / 100;

const money = (digits: number) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits });
const whole = money(0), withCents = money(2);
export const euro = (n: number) => (n % 1 ? withCents : whole).format(n);

export function bestPrice(...xs: (number | null | undefined)[]): number | null {
  const ok = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
  return ok.length ? Math.min(...ok) : null;
}

/** Only the questions whose answer can change something. */
export function questionsFor(t: Taste, have: BySide<boolean>): Question[] {
  const both = have.vinyl && have.cd;
  return QUESTIONS.filter((q) =>
    q === 'love' ? true
    : q === 'urgent' ? (have.vinyl && t.vinylPrice !== null) || (have.cd && t.cdPrice !== null)
    : both && (q === 'jump' ? t.ease > 0 : q === 'sleeve' ? t.sleeve > 0 : true));
}

function weigh({ taste: t, answers: a, prices: p, artist, sides }: Input): Push[] {
  const out: Push[] = [];
  // Positive points to vinyl, negative to CD.
  const add = (key: string, value: number, vinyl: string, cd: string) => {
    if (Math.abs(value) > 0.01) out.push({ key, to: value > 0 ? 'vinyl' : 'cd', weight: Math.abs(value), text: value > 0 ? vinyl : cd });
  };
  if (a.listen !== undefined) add('listen', ((a.listen - 1.5) / 1.5) * 2, 'You’ll sit down and play it through', 'It’s more for the background or on the go');
  add('sleeve', (t.sleeve * (a.sleeve ?? 0)) / 3, 'You want this sleeve', '');
  add('jump', (-t.ease * (a.jump ?? 0)) / 3, '', 'You’ll skip between tracks');
  add('sound', t.sound, 'You prefer the sound of vinyl', 'You prefer the sound of CD');
  add('space', -t.space * 0.5, '', 'A CD takes up less room');
  if (sides && sides >= 4) add('sides', -0.5, '', `The vinyl has ${sides} sides to flip through`);
  if (artist.vinyl !== artist.cd) {
    add('artist', artist.vinyl > artist.cd ? 0.7 : -0.7,
      `You have more by this artist on vinyl (${artist.vinyl} on vinyl, ${artist.cd} on CD)`, `You have more by this artist on CD (${artist.cd} on CD, ${artist.vinyl} on vinyl)`);
  }
  if (p.vinyl !== null && p.cd !== null) {
    const gap = cents(p.vinyl - p.cd);
    // The more you love it, the less the difference matters.
    const w = t.cost * (1 - (a.love ?? 1) / 6);
    add('cost', -w * Math.max(-1, Math.min(1, gap / FULL_GAP)), `Vinyl is ${euro(-gap)} cheaper`, `The CD is ${euro(gap)} cheaper`);
  }
  return out.sort((x, y) => y.weight - x.weight);
}

/** The most you'd reasonably pay: your usual price, stretched for an album you love. */
export function mostYoudPay(t: Taste, a: Answers, side: Side): number | null {
  const usual = side === 'vinyl' ? t.vinylPrice : t.cdPrice;
  return usual === null ? null : cents(usual * (1 + 0.2 * (a.love ?? 1)));
}
const limit = (i: Input, side: Side) => ((i.answers.urgent ?? 0) >= 2 ? null : mostYoudPay(i.taste, i.answers, side));

const lower = (s: string) => (/^(CD|Discogs)\b/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

function judge(i: Input): Omit<Verdict, 'flip'> {
  const { have, owned, prices, answers } = i;
  const none = { side: null, strength: null, pushes: [], notes: [] };
  if (!have.vinyl && !have.cd) return { ...none, kind: 'wait', reason: 'Discogs lists neither a vinyl nor a CD version of this album.' };

  const single = !have.vinyl ? 'cd' : !have.cd ? 'vinyl' : null;
  const pushes = single ? [] : weigh(i);
  const lean = pushes.reduce((s, p) => s + (p.to === 'vinyl' ? p.weight : -p.weight), 0);
  const side: Side = single ?? (lean >= 0 ? 'vinyl' : 'cd');
  const size = Math.abs(lean);
  const strength = single ? 'only' : size >= 2 ? 'clearly' : size >= 0.75 ? 'probably' : 'barely';
  const notes: string[] = [];
  if (owned[other(side)]) notes.push(`You already own this on ${name(other(side))}, so this would be a second copy.`);
  const base = { side, strength, pushes, notes } as const;

  if (answers.love === 0) return { ...base, kind: 'skip', reason: 'You don’t love it, so leave it and spend the money on one you do.' };
  if (owned[side]) return { ...base, kind: 'skip', notes: [], reason: `${name(side) === 'CD' ? 'CD' : 'Vinyl'} would suit you best, and you already have it on ${name(side)}.` };

  const max = limit(i, side), price = prices[side];
  if (max !== null && price !== null && price > max) {
    const usual = (side === 'vinyl' ? i.taste.vinylPrice : i.taste.cdPrice)!;
    return { ...base, kind: 'wait', reason: `${side === 'vinyl' ? 'Vinyl' : 'CD'} suits you, but ${euro(price)} is well over the ${euro(usual)} you’d normally pay, and you’re in no hurry.` };
  }
  if (single) return { ...base, kind: side, reason: `Discogs has no ${name(other(side))} version of this album, so ${name(side)} is the only choice.` };
  const why = pushes.filter((p) => p.to === side).slice(0, 2).map((p) => lower(p.text));
  return { ...base, kind: side, reason: why.length ? `Mostly because ${why.join(' and ')}.` : 'Nothing pulls either way, so vinyl, for the sleeve.' };
}

const then = (k: Kind, side: Side | null) =>
  k === 'wait' ? 'I’d wait' : k === 'skip' ? 'I’d skip it' : `I’d say ${name(side ?? k)}`;

const CHANGED: Record<Question, [less: string, more: string]> = {
  love: ['If you loved it less', 'If you loved it more'],
  listen: ['If you’d mostly play it in the background', 'If you’d sit down with it more'],
  jump: ['If you’d skip tracks less', 'If you’d skip tracks more'],
  sleeve: ['If you cared less about this sleeve', 'If you cared more about this sleeve'],
  urgent: ['If you could wait for it', 'If you wanted it now'],
};

/** The smallest change that gives a different verdict. Each one is tried out before it is said. */
function flip(i: Input, now: Kind): string | null {
  // Whole-euro prices, nearest first, for the vinyl and then the CD.
  let best: { away: number; text: string } | null = null;
  for (const side of ['vinyl', 'cd'] as const) {
    const price = i.prices[side];
    if (price === null) continue;
    const at = (p: number) => judge({ ...i, prices: { ...i.prices, [side]: p } });
    for (let away = 0; away <= 60 && (!best || away < best.away); away++) {
      const down = Math.floor(price) - away, up = Math.ceil(price) + away;
      const under = down >= 2 && down < price ? at(down - 0.01) : null;
      const over = up > price ? at(up + 0.01) : null;
      if (under && under.kind !== now) best = { away, text: `Under ${euro(down)} for the ${name(side)}, ${then(under.kind, under.side)}.` };
      else if (over && over.kind !== now) best = { away, text: `Over ${euro(up)} for the ${name(side)}, ${then(over.kind, over.side)}.` };
    }
  }
  if (best) return best.text;
  for (const step of [1, 2, 3]) {
    for (const q of questionsFor(i.taste, i.have)) {
      const a = i.answers[q];
      if (a === undefined) continue;
      for (const d of [-step, step]) {
        const v = a + d;
        if (v < 0 || v > 3) continue;
        const r = judge({ ...i, answers: { ...i.answers, [q]: v as Level } });
        if (r.kind !== now && r.kind !== 'skip') return `${CHANGED[q][d < 0 ? 0 : 1]}, ${then(r.kind, r.side)}.`;
      }
    }
  }
  return null;
}

export function assess(i: Input): Verdict {
  const v = judge(i);
  return { ...v, flip: v.kind === 'skip' || !v.side ? null : flip(i, v.kind) };
}

/* ---------- Learning from overrules ---------- */

type Tunable = 'sound' | 'sleeve' | 'ease' | 'cost' | 'space';
export interface Lesson { key: Tunable; by: -1 | 1; text: string }

/** Why you went the other way. Each reason can later nudge one default; "once" never does. */
export const REASONS: Record<Side, { why: string; label: string; lesson?: Lesson }[]> = {
  vinyl: [
    { why: 'sleeve', label: 'The sleeve', lesson: { key: 'sleeve', by: 1, text: 'sleeves matter more to you' } },
    { why: 'sound', label: 'The sound', lesson: { key: 'sound', by: 1, text: 'you like the sound of vinyl more' } },
    { why: 'cost', label: 'The price is fine', lesson: { key: 'cost', by: -1, text: 'price matters less to you' } },
    { why: 'once', label: 'Just this time' },
  ],
  cd: [
    { why: 'cost', label: 'The price', lesson: { key: 'cost', by: 1, text: 'price matters more to you' } },
    { why: 'ease', label: 'Easier to play', lesson: { key: 'ease', by: 1, text: 'convenience matters more to you' } },
    { why: 'sound', label: 'The sound', lesson: { key: 'sound', by: -1, text: 'you like the sound of CD more' } },
    { why: 'space', label: 'Less space', lesson: { key: 'space', by: 1, text: 'shelf space matters more to you' } },
    { why: 'once', label: 'Just this time' },
  ],
};

const nudge = (t: Taste, l: Lesson) => {
  const [lo, hi] = l.key === 'sound' ? [-2, 2] : [0, 3];
  return Math.max(lo, Math.min(hi, t[l.key] + l.by));
};
export const applyLearned = (t: Taste, l: Lesson): Taste => ({ ...t, [l.key]: nudge(t, l) });

/** Three overrules for the same reason since your defaults last changed: worth offering a change. */
export function learn(t: Taste, decisions: { choice: string | null; why?: string | null; u: number }[]): Lesson | null {
  for (const side of ['vinyl', 'cd'] as const) {
    for (const { why, lesson } of REASONS[side]) {
      if (!lesson || nudge(t, lesson) === t[lesson.key]) continue;
      if (decisions.filter((d) => d.u > t.learnedAt && d.choice === side && d.why === why).length >= 3) return lesson;
    }
  }
  return null;
}
