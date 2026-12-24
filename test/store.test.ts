import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseDiscogsCsv } from '../web/src/core/csv.ts';
import { BadRequest, canon, merge, NotFound, Store } from '../web/src/core/store.ts';

const SAMPLE = readFileSync(new URL('./fixtures/sample.csv', import.meta.url), 'utf8');
const [TIDE, SONG, LIGHT, OWLS] = [1001, 1002, 1111, 2222];

let db: Store;
let now: number;
const fresh = () => {
  const s = new Store(undefined, undefined, () => now);
  s.importItems(parseDiscogsCsv(SAMPLE).items, []);
  return s;
};
const order = (s: Store) => s.getQueue().queue.map((a) => a.releaseId);
beforeEach(() => {
  now = 1_700_000_000_000;
  db = fresh();
});

describe('Listen next', () => {
  it('adds at the end or the top, and re-adding moves instead of duplicating', () => {
    db.queueAdd(TIDE);
    db.queueAdd(SONG);
    db.queueAdd(LIGHT, 'top');
    expect(order(db)).toEqual([LIGHT, TIDE, SONG]);
    db.queueAdd(TIDE);
    expect(order(db)).toEqual([LIGHT, SONG, TIDE]);
  });

  it('reorders, and refuses an order that leaves something out', () => {
    [TIDE, SONG, LIGHT].forEach((id) => db.queueAdd(id));
    db.queueOrder([SONG, LIGHT, TIDE]);
    expect(order(db)).toEqual([SONG, LIGHT, TIDE]);
    expect(() => db.queueOrder([SONG, LIGHT])).toThrow(BadRequest);
    expect(() => db.queueOrder([SONG, SONG, TIDE])).toThrow(BadRequest);
  });

  it('marking as listened moves it to the history, queueing again brings it back', () => {
    [TIDE, SONG].forEach((id) => db.queueAdd(id));
    db.queueListened(TIDE);
    expect(order(db)).toEqual([SONG]);
    expect(db.getQueue().listened.map((a) => a.releaseId)).toEqual([TIDE]);
    expect(() => db.queueListened(TIDE)).toThrow(NotFound);
    db.queueAdd(TIDE);
    expect(order(db)).toEqual([SONG, TIDE]);
    expect(db.getQueue().listened).toHaveLength(0);
  });

  it('rejects unknown albums, but takes one found on Discogs', () => {
    expect(() => db.queueAdd(999)).toThrow(NotFound);
    db.queueAdd(42, 'end', { id: 42, artist: 'Lake Signal', title: 'Glass Hours', labels: '', catno: '', format: 'LP', media: 'vinyl', year: 2020 });
    expect(db.whereIs(42).queue).toEqual({ position: 1, listenedAt: null });
    expect(db.album(42)).toMatchObject({ title: 'Glass Hours', copies: 0 });
    db.queueRemove(42);
    expect(db.album(42)).toBeNull(); // nothing points at it any more
  });
});

describe('Lists', () => {
  it('creates, renames and refuses duplicate or empty names', () => {
    const l = db.createList('  Buy   next ');
    expect(l.name).toBe('Buy next');
    expect(() => db.createList('buy next')).toThrow(/already have/);
    expect(() => db.createList('   ')).toThrow(BadRequest);
    db.createList('Greek releases');
    expect(() => db.renameList(l.id, 'Greek releases')).toThrow(/already have/);
    expect(db.renameList(l.id, 'Wishlist').name).toBe('Wishlist');
  });

  it('keeps order, allows an album in several lists, no duplicates in one', () => {
    const a = db.createList('A');
    const b = db.createList('B');
    db.listAdd(a.id, OWLS);
    db.listAdd(a.id, TIDE);
    db.listAdd(a.id, OWLS);
    db.listAdd(b.id, OWLS);
    expect(db.getList(a.id).items.map((x) => x.releaseId)).toEqual([OWLS, TIDE]);
    db.listOrder(a.id, [TIDE, OWLS]);
    expect(db.getList(a.id).items.map((x) => x.releaseId)).toEqual([TIDE, OWLS]);
    expect(db.whereIs(OWLS).lists.sort()).toEqual([a.id, b.id].sort());
    expect(db.getLists().map((l) => [l.name, l.count, l.owned])).toEqual([['A', 2, 2], ['B', 1, 1]]);
  });

  it('deleting a list removes its items but not the albums', () => {
    const a = db.createList('A');
    db.listAdd(a.id, OWLS);
    db.deleteList(a.id);
    expect(db.getLists()).toEqual([]);
    expect(db.whereIs(OWLS).lists).toEqual([]);
    expect(() => db.getList(a.id)).toThrow(NotFound);
    expect(db.album(OWLS)).not.toBeNull();
  });

  it('shows listened state on list items', () => {
    const a = db.createList('A');
    db.listAdd(a.id, OWLS);
    db.queueAdd(OWLS);
    db.queueListened(OWLS);
    expect(db.getList(a.id).items[0].listenedAt).toBeTruthy();
  });
});

describe('decisions', () => {
  it('saves only valid answers and prices', () => {
    const d = db.saveDecision('m7', { answers: { artwork: true, skip: 'yes' }, shopCd: '5.499', shopVinyl: -3, choice: 'tape', vinylId: 3 });
    expect(d).toMatchObject({ answers: { artwork: true }, shopCd: 5.5, shopVinyl: null, choice: null, vinylId: 3 });
    expect(() => db.saveDecision('../x', {})).toThrow(BadRequest);
  });
  it('keeps answers on the scale, waiting, and a reason that fits the choice', () => {
    expect(db.saveDecision('m7', { answers: { love: 3, listen: 7, jump: '1' }, choice: 'wait', why: 'sleeve' })).toMatchObject({ answers: { love: 3 }, choice: 'wait', why: null });
    expect(db.saveDecision('m7', { choice: 'cd', why: 'space' }).why).toBe('space');
    expect(db.saveDecision('m7', { choice: 'cd', why: 'sleeve' }).why).toBeNull();
  });
  it('remembers what to watch only while waiting', () => {
    expect(db.saveDecision('m7', { choice: 'wait', waitSide: 'vinyl', waitId: 43 })).toMatchObject({ waitSide: 'vinyl', waitId: 43 });
    expect(db.saveDecision('m7', { choice: 'wait', waitSide: 'tape', waitId: 43 }).waitId).toBeUndefined();
    expect(db.saveDecision('m7', { choice: 'cd', waitSide: 'vinyl', waitId: 43 }).waitId).toBeUndefined();
  });
  it('saving the same thing again does not count as a change', () => {
    db.saveDecision('m7', { choice: 'cd' });
    const u = db.doc.decisions.m7.u;
    now += 5000;
    db.saveDecision('m7', { choice: 'cd' });
    expect(db.doc.decisions.m7.u).toBe(u);
  });
  it('taste: nothing until set, cleaned, and the newer one wins a merge', () => {
    expect(db.taste()).toBeNull();
    const t = { sound: 1, sleeve: 3, ease: 0, cost: 9, space: 1, vinylPrice: 25, cdPrice: -1, learnedAt: 0 } as never;
    expect(db.saveTaste(t)).toMatchObject({ sound: 1, sleeve: 3, ease: 0, cost: 2, vinylPrice: 25, cdPrice: null });
    now += 1000;
    const phone = new Store(structuredClone(db.doc), undefined, () => now);
    phone.saveTaste({ ...phone.taste()!, sleeve: 0 });
    expect(merge(db.doc, phone.doc).taste?.sleeve).toBe(0);
    expect(merge(phone.doc, db.doc).taste?.sleeve).toBe(0);
    const { taste: _, ...older } = db.doc; // a file from before this existed
    expect(merge(older as never, phone.doc).taste?.sleeve).toBe(0);
  });
});

describe('merging two devices', () => {
  it('keeps both sides’ changes, newest wins, deletions stick', () => {
    const phone = new Store(structuredClone(db.doc), undefined, () => now);
    const mac = new Store(structuredClone(db.doc), undefined, () => now);
    now += 1000;
    phone.queueAdd(TIDE);
    const list = phone.createList('Summer');
    phone.listAdd(list.id, LIGHT);
    now += 1000;
    mac.queueAdd(SONG);
    mac.saveDecision('m7', { choice: 'cd' });
    let both = merge(phone.doc, mac.doc);
    const m = new Store(both, undefined, () => now);
    expect(new Set(order(m))).toEqual(new Set([TIDE, SONG]));
    expect(m.getList(list.id).items.map((i) => i.releaseId)).toEqual([LIGHT]);
    expect(m.decision('m7')?.choice).toBe('cd');
    expect(canon(merge(mac.doc, phone.doc))).toBe(canon(both)); // same result either way round

    // the phone removes the list and Tide, the mac renames nothing: removal wins
    now += 1000;
    const p2 = new Store(structuredClone(both), undefined, () => now);
    p2.deleteList(list.id);
    p2.queueRemove(TIDE);
    both = merge(m.doc, p2.doc);
    const m2 = new Store(both, undefined, () => now);
    expect(m2.getLists()).toEqual([]);
    expect(order(m2)).toEqual([SONG]);

    // ...but queueing it again later brings it back
    now += 1000;
    m2.queueAdd(TIDE);
    expect(order(new Store(merge(p2.doc, m2.doc)))).toContain(TIDE);
  });

  it('the later edit of the same thing wins', () => {
    const a = new Store(structuredClone(db.doc), undefined, () => now);
    const l = a.createList('X');
    const b = new Store(structuredClone(a.doc), undefined, () => now);
    now += 10;
    a.renameList(l.id, 'From A');
    now += 10;
    b.renameList(l.id, 'From B');
    expect(new Store(merge(a.doc, b.doc)).getList(l.id).name).toBe('From B');
  });
});
