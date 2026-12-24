import { describe, expect, it } from 'vitest';
import { arrange, statusOf, waitState, type Wait } from '../web/src/wish.ts';
import { BASE_TASTE, mostYoudPay } from '../web/src/recommend.ts';

describe('wishlist', () => {
  it('sorts every choice into one status', () => {
    expect([null, 'wait', 'vinyl', 'cd', 'skip'].map((c) => statusOf(c as never))).toEqual(['undecided', 'waiting', 'decided', 'decided', 'decided']);
  });
  it('puts in-range albums first and skipped ones last, otherwise keeping the order', () => {
    const list = [{ id: 1, decided: 'skip' }, { id: 2, decided: null }, { id: 3, decided: 'wait' }, { id: 4, decided: 'wait' }] as { id: number; decided: 'skip' | 'wait' | null }[];
    expect(arrange(list, (i) => i.id === 4).map((i) => i.id)).toEqual([4, 2, 3, 1]);
  });
});

describe('waiting', () => {
  const w: Wait = { side: 'vinyl', releaseId: 1, max: 30, ship: 5 };
  it('counts shipping, and is in range up to and including the limit', () => {
    expect(waitState(w, { price: 25 })).toEqual({ state: 'in', price: 30 });
    expect(waitState(w, { price: 25.01 }).state).toBe('over');
  });
  it('never claims a range or a price it does not have', () => {
    expect(waitState({ ...w, max: null }, { price: 5 }).state).toBe('price');
    expect(waitState(w, { price: null })).toEqual({ state: 'none', price: null });
    expect(waitState(w, 'error').state).toBe('unknown');
    expect(waitState(null, undefined).state).toBe('unknown');
    expect(waitState(w, undefined).state).toBe('checking');
  });
  it('the most you’d pay grows with how much you love it', () => {
    const t = { ...BASE_TASTE, vinylPrice: 25 };
    expect(mostYoudPay(t, { love: 1 }, 'vinyl')).toBe(30);
    expect(mostYoudPay(t, { love: 3 }, 'vinyl')).toBe(40);
    expect(mostYoudPay(t, { love: 3 }, 'cd')).toBeNull();
  });
});
