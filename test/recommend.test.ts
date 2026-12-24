import { describe, expect, it } from 'vitest';
import { BASE_TASTE, applyLearned, assess, bestPrice, learn, questionsFor, type Answers, type Input, type Taste } from '../web/src/recommend.ts';

const mid: Answers = { love: 2, listen: 1, jump: 1, sleeve: 1, urgent: 1 };
const input = (over: Partial<Omit<Input, 'taste' | 'answers'>> & { taste?: Partial<Taste>; answers?: Answers } = {}): Input => ({
  prices: { vinyl: null, cd: null }, have: { vinyl: true, cd: true }, owned: { vinyl: 0, cd: 0 }, artist: { vinyl: 0, cd: 0 }, sides: null,
  ...over, taste: { ...BASE_TASTE, ...over.taste }, answers: { ...mid, ...over.answers },
});
const vinylFan: Answers = { love: 3, listen: 3, jump: 0, sleeve: 3 };
const cdFan: Answers = { love: 2, listen: 0, jump: 3, sleeve: 0 };

describe('the verdict', () => {
  it('follows strong answers, and says how strong', () => {
    expect(assess(input({ answers: vinylFan }))).toMatchObject({ kind: 'vinyl', side: 'vinyl', strength: 'clearly' });
    expect(assess(input({ answers: cdFan }))).toMatchObject({ kind: 'cd', side: 'cd', strength: 'clearly' });
  });
  it('weighs how much things matter to you', () => {
    const answers = { listen: 2, jump: 3, sleeve: 3 } as const;
    expect(assess(input({ answers, taste: { sleeve: 3, ease: 0 } })).side).toBe('vinyl');
    expect(assess(input({ answers, taste: { sleeve: 0, ease: 3 } })).side).toBe('cd');
  });
  it('lets a big price gap change a mild preference, but not when cost does not matter', () => {
    const a = { listen: 2, sleeve: 2, jump: 1 } as const;
    const prices = { vinyl: 45, cd: 8 };
    expect(assess(input({ answers: a, taste: { cost: 3 }, prices })).side).toBe('cd');
    expect(assess(input({ answers: a, taste: { cost: 0 }, prices })).side).toBe('vinyl');
  });
  it('shows what pushed each way, strongest first', () => {
    const r = assess(input({ answers: { ...vinylFan, jump: 3 }, artist: { vinyl: 3, cd: 0 }, sides: 4 }));
    expect(r.pushes.some((p) => p.to === 'vinyl') && r.pushes.some((p) => p.to === 'cd')).toBe(true);
    const w = r.pushes.map((p) => p.weight);
    expect(w).toEqual([...w].sort((x, y) => y - x));
    expect(r.pushes.map((p) => p.text).join()).toMatch(/3 on vinyl/);
  });
  it('never mentions a price it does not know', () => {
    for (const prices of [{ vinyl: null, cd: null }, { vinyl: 20, cd: null }, { vinyl: null, cd: 9 }]) {
      const r = assess(input({ prices, taste: { cost: 3 } }));
      expect(r.pushes.some((p) => p.key === 'cost')).toBe(false);
      expect(r.flip ?? '').not.toMatch(/€/);
    }
  });
});

describe('neither, or not yet', () => {
  it('skip when you do not love it', () => expect(assess(input({ answers: { love: 0 } })).kind).toBe('skip'));
  it('skip when you own that format already; owning the other one is only mentioned', () => {
    expect(assess(input({ answers: vinylFan, owned: { vinyl: 1, cd: 0 } })).kind).toBe('skip');
    const r = assess(input({ answers: vinylFan, owned: { vinyl: 0, cd: 1 } }));
    expect(r.kind).toBe('vinyl');
    expect(r.notes.join()).toMatch(/already own this on CD/);
  });
  it('wait when it is far over what you normally pay, unless you need it now', () => {
    const over = { prices: { vinyl: 60, cd: null }, taste: { vinylPrice: 25 } };
    const r = assess(input({ ...over, answers: { ...vinylFan, urgent: 0 } }));
    expect(r).toMatchObject({ kind: 'wait', side: 'vinyl' });
    expect(r.reason).toContain('€25');
    expect(assess(input({ ...over, answers: { ...vinylFan, urgent: 3 } })).kind).toBe('vinyl');
  });
  it('only one format exists', () => {
    expect(assess(input({ answers: vinylFan, have: { vinyl: false, cd: true } }))).toMatchObject({ kind: 'cd', strength: 'only' });
    expect(assess(input({ answers: cdFan, have: { vinyl: true, cd: false } }))).toMatchObject({ kind: 'vinyl', strength: 'only' });
    expect(assess(input({ have: { vinyl: false, cd: false } })).kind).toBe('wait');
  });
});

describe('what would change it', () => {
  it('every price it names really does change the verdict', () => {
    let named = 0;
    for (const listen of [0, 1, 2, 3] as const) for (const sleeve of [0, 1, 2, 3] as const) for (const vinyl of [12, 24, 38, 60])
      for (const cd of [6, 14]) for (const cost of [1, 2, 3] as const) for (const vinylPrice of [null, 25]) {
        const i = input({ answers: { love: 2, listen, sleeve, jump: 1, urgent: 0 }, prices: { vinyl, cd }, taste: { cost, vinylPrice } });
        const r = assess(i);
        const m = /^(Under|Over) €([\d.]+) for the (vinyl|CD)/.exec(r.flip ?? '');
        if (!m) continue;
        named++;
        const p = Number(m[2]) + (m[1] === 'Under' ? -0.01 : 0.01);
        const again = assess({ ...i, prices: { ...i.prices, [m[3].toLowerCase()]: p } });
        expect(`${again.kind}`).not.toBe(r.kind);
      }
    expect(named).toBeGreaterThan(20);
  });
});

it('does not point out that you could love it less', () => {
  for (const answers of [cdFan, vinylFan]) expect(assess(input({ answers })).flip ?? '').not.toMatch(/skip it/);
});

describe('questions', () => {
  it('asks five by default', () => expect(questionsFor({ ...BASE_TASTE, vinylPrice: 25 }, { vinyl: true, cd: true })).toHaveLength(5));
  it('drops the ones that cannot matter', () => {
    expect(questionsFor({ ...BASE_TASTE, sleeve: 0, ease: 0 }, { vinyl: true, cd: true })).toEqual(['love', 'listen']);
    expect(questionsFor({ ...BASE_TASTE, vinylPrice: 25 }, { vinyl: true, cd: false })).toEqual(['love', 'urgent']);
  });
});

describe('learning', () => {
  const d = (why: string, u: number, choice = 'vinyl') => ({ choice, why, u });
  it('offers after three of the same overrules, never before', () => {
    expect(learn(BASE_TASTE, [d('sleeve', 1), d('sleeve', 2)])).toBeNull();
    const s = learn(BASE_TASTE, [d('sleeve', 1), d('sleeve', 2), d('sleeve', 3)])!;
    expect(s.key).toBe('sleeve');
    expect(applyLearned(BASE_TASTE, s).sleeve).toBe(BASE_TASTE.sleeve + 1);
  });
  it('ignores ones from before the last change, "just this time", and defaults already at the end', () => {
    const three = [d('sleeve', 1), d('sleeve', 2), d('sleeve', 3)];
    expect(learn({ ...BASE_TASTE, learnedAt: 2 }, three)).toBeNull();
    expect(learn({ ...BASE_TASTE, sleeve: 3 }, three)).toBeNull();
    expect(learn(BASE_TASTE, [d('once', 1), d('once', 2), d('once', 3)])).toBeNull();
  });
  it('price reasons go the right way for each choice', () => {
    const go = (c: string) => learn(BASE_TASTE, [1, 2, 3].map((u) => d('cost', u, c)))!.by;
    expect([go('vinyl'), go('cd')]).toEqual([-1, 1]);
  });
});

it('bestPrice picks the lower known price', () => {
  expect(bestPrice(13.76, 12)).toBe(12);
  expect(bestPrice(null, undefined)).toBeNull();
  expect(bestPrice(0, 15)).toBe(15);
});
