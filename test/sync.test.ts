import { describe, expect, it } from 'vitest';
import { GitHubSync } from '../web/src/core/sync.ts';
import { Store } from '../web/src/core/store.ts';

const TOKEN = 'github_pat_test_123';
const memStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

/** A tiny pretend GitHub with one repository. */
function fakeGitHub(opts: { private?: boolean; push?: boolean } = {}) {
  let file: { text: string; sha: string } | null = null;
  let n = 0;
  const writes: string[] = [];
  const auth: string[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    auth.push(new Headers(init?.headers).get('authorization') ?? '');
    if (u.pathname === '/repos/me/shelf-data') {
      return Response.json({ full_name: 'me/shelf-data', private: opts.private ?? true, permissions: { push: opts.push ?? true } });
    }
    if (u.pathname === '/repos/me/shelf-data/contents/shelf.json') {
      if ((init?.method ?? 'GET') === 'GET') {
        if (!file) return new Response('{}', { status: 404 });
        return Response.json({ sha: file.sha, content: Buffer.from(file.text).toString('base64') });
      }
      const body = JSON.parse(String(init!.body));
      if ((file?.sha ?? undefined) !== body.sha) return new Response('{}', { status: 409 });
      file = { text: Buffer.from(body.content, 'base64').toString('utf8'), sha: `sha${++n}` };
      writes.push(file.text);
      return Response.json({ content: { sha: file.sha } });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { impl, writes, auth, get file() { return file; } };
}

const facts = (id: number, title: string) => ({ id, artist: 'A', title, labels: '', catno: '', format: 'LP', media: 'vinyl' as const, year: 2000 });

describe('GitHub sync', () => {
  const cfg = { repo: 'me/shelf-data', token: TOKEN };

  it('refuses a public repository and a read-only token', async () => {
    const pub = new GitHubSync(new Store(), () => cfg, memStorage(), fakeGitHub({ private: false }).impl);
    await expect(pub.check(cfg)).rejects.toThrow(/is public/);
    const ro = new GitHubSync(new Store(), () => cfg, memStorage(), fakeGitHub({ push: false }).impl);
    await expect(ro.check(cfg)).rejects.toThrow(/can read but not write/);
    await expect(pub.sync()).rejects.toThrow(/is public/); // the first write checks too
  });

  it('brings two devices together, and never writes a token into the file', async () => {
    const gh = fakeGitHub();
    const mac = new Store();
    const phone = new Store();
    const macSync = new GitHubSync(mac, () => cfg, memStorage(), gh.impl);
    const phoneSync = new GitHubSync(phone, () => cfg, memStorage(), gh.impl);

    mac.queueAdd(1, 'end', facts(1, 'From the Mac'));
    await macSync.sync();
    phone.queueAdd(2, 'end', facts(2, 'From the phone'));
    await phoneSync.sync();
    await macSync.sync();

    const titles = (s: Store) => s.getQueue().queue.map((a) => a.title).sort();
    expect(titles(mac)).toEqual(['From the Mac', 'From the phone']);
    expect(titles(phone)).toEqual(['From the Mac', 'From the phone']);
    expect(gh.auth.every((a) => a === `Bearer ${TOKEN}`)).toBe(true);
    expect(gh.writes.join('')).not.toContain(TOKEN);
    expect(gh.writes).toHaveLength(2); // the Mac's last sync had nothing new to write
  });

  it('retries once when another device wrote in between', async () => {
    const gh = fakeGitHub();
    const a = new Store();
    const b = new Store();
    const sa = new GitHubSync(a, () => cfg, memStorage(), gh.impl);
    const sb = new GitHubSync(b, () => cfg, memStorage(), gh.impl);
    a.queueAdd(1, 'end', facts(1, 'one'));
    b.queueAdd(2, 'end', facts(2, 'two'));
    await Promise.all([sa.sync(), sb.sync()]);
    await sa.sync();
    expect(JSON.parse(gh.file!.text).queue).toHaveProperty('1');
    expect(JSON.parse(gh.file!.text).queue).toHaveProperty('2');
  });
});
