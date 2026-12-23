// The vinyl-or-CD recommendation: answers first, price only to break a tie or as a caveat.

export type Side = 'vinyl' | 'cd';
export interface Answers {
  artwork?: boolean; // want the artwork, or to support a small artist → vinyl
  fullPlay?: boolean; // play it start to finish, happy to flip sides → vinyl
  skip?: boolean; // long, or will skip between tracks → CD
}
/** Best known price per format: the lower of the Discogs listing and a shop price you typed. null = unknown. */
export interface Prices {
  vinyl: number | null;
  cd: number | null;
}
export interface Availability {
  vinyl: boolean; // a vinyl pressing exists on Discogs
  cd: boolean;
}

export const euro = (n: number) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: n % 1 ? 2 : 0 }).format(n);

export function bestPrice(...xs: (number | null | undefined)[]): number | null {
  const ok = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
  return ok.length ? Math.min(...ok) : null;
}

export function recommend(a: Answers, p: Prices, have: Availability = { vinyl: true, cd: true }): { side: Side; reason: string } {
  if (!have.vinyl && have.cd) return { side: 'cd', reason: 'Discogs has no vinyl version of this album, so CD is the only choice.' };
  if (!have.cd && have.vinyl) return { side: 'vinyl', reason: 'Discogs has no CD version of this album, so vinyl is the only choice.' };

  const v = (a.artwork ? 1 : 0) + (a.fullPlay ? 1 : 0);
  const c = a.skip ? 1 : 0;

  const pricier = (side: Side) => {
    const mine = p[side];
    const other = p[side === 'vinyl' ? 'cd' : 'vinyl'];
    return mine !== null && other !== null && mine > other ? `, even though it costs ${euro(Math.round((mine - other) * 100) / 100)} more` : '';
  };

  if (v > c) {
    const why = [a.artwork && 'you want the artwork or to support the artist', a.fullPlay && 'you’ll play it start to finish'].filter(Boolean);
    const also = a.skip ? ' and that outweighs skipping around' : '';
    return { side: 'vinyl', reason: `Vinyl, because ${why.join(' and ')}${also}${pricier('vinyl')}.` };
  }
  if (c > v) {
    return { side: 'cd', reason: `CD, because it’s long or you’ll skip between tracks, and nothing pulls you towards vinyl${pricier('cd')}.` };
  }
  // A draw on the answers: price decides when both are known.
  if (p.vinyl !== null && p.cd !== null && p.vinyl !== p.cd) {
    const side: Side = p.vinyl < p.cd ? 'vinyl' : 'cd';
    const [lo, hi] = side === 'vinyl' ? [p.vinyl, p.cd] : [p.cd, p.vinyl];
    return { side, reason: `Your answers are a draw, so go with the cheaper one: ${side === 'vinyl' ? 'vinyl' : 'the CD'} at ${euro(lo)} against ${euro(hi)}.` };
  }
  if (a.skip) return { side: 'cd', reason: 'Your answers are a draw and there’s no price to compare, so CD, since you’ll skip between tracks.' };
  return { side: 'vinyl', reason: 'Nothing in your answers decides it and there’s no price to compare, so vinyl, for the sleeve.' };
}
