import type { Catalog } from './catalog.ts';
import type { Media } from './csv.ts';

export interface Option { releaseId: number; format: string; country: string; year: number | null; label: string; catno: string; media: Media }

const SKIP = /Unofficial|Promo|Test Pressing|Bootleg|Transcription/i;
const NICHE = /Box Set|Single|Mixed|Club Edition|Sampler|Shape|Picture Disc/i;
const NEAR = new Set(['Europe', 'Greece', 'Netherlands', 'Germany', 'UK', 'UK & Europe', 'EU', 'France', 'Italy', 'Spain', 'Belgium']);

/** The pressing to suggest first: the one you started from, else a regular, recent European one. */
export function pickDefault(options: Option[], startId: number): Option | null {
  if (!options.length) return null;
  const score = (o: Option) =>
    (o.releaseId === startId ? 1000 : 0) + (SKIP.test(o.format) ? -500 : 0) + (NICHE.test(o.format) ? -20 : 0) +
    (NEAR.has(o.country) ? 15 : 0) + (o.year ?? 0) / 1000;
  return [...options].sort((a, b) => score(b) - score(a))[0];
}

/** Length and sides from a tracklist ("4:32" durations, "A1"/"B2" positions). */
export function listening(tracklist: { position: string; duration: string; type_: string }[] = []) {
  const tracks = tracklist.filter((t) => t.type_ === 'track');
  let seconds = 0, timed = 0;
  for (const t of tracks) {
    const parts = t.duration.split(':').map(Number);
    if (parts.length >= 2 && parts.every(Number.isFinite)) {
      seconds += parts.reduce((s, p) => s * 60 + p, 0);
      timed++;
    }
  }
  const sides = new Set(tracks.map((t) => /^([A-Z])\d*/i.exec(t.position)?.[1]?.toUpperCase()).filter(Boolean)).size;
  return { tracks: tracks.length, minutes: timed && timed === tracks.length ? Math.round(seconds / 60) : null, sides: sides >= 2 ? sides : null };
}

export async function options(catalog: Catalog, releaseId: number) {
  const r = await catalog.release(releaseId);
  const facts = await catalog.facts(releaseId);
  const all: Option[] = r.master_id ? await catalog.versions(r.master_id) : [];
  if (!all.some((v) => v.releaseId === r.id)) {
    all.unshift({ releaseId: r.id, format: facts.format, country: r.country ?? '', year: r.year || null, label: r.labels?.[0]?.name ?? '', catno: r.labels?.[0]?.catno ?? '', media: facts.media });
  }
  const vinyl = all.filter((v) => v.media === 'vinyl');
  const cd = all.filter((v) => v.media === 'cd');
  const albumKey = r.master_id ? `m${r.master_id}` : `r${r.id}`;
  return {
    albumKey,
    start: { releaseId: r.id, title: r.title, artist: { artist: facts.artist } },
    listening: listening(r.tracklist),
    vinyl,
    cd,
    defaults: { vinyl: pickDefault(vinyl, r.id)?.releaseId ?? null, cd: pickDefault(cd, r.id)?.releaseId ?? null },
    saved: catalog.store.decision(albumKey),
  };
}
