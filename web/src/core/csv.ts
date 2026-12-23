import { parse } from 'csv-parse/browser/esm/sync';

export type Media = 'vinyl' | 'cd' | 'other';

export interface CsvItem {
  releaseId: number;
  artist: string;
  title: string;
  labels: string;
  catno: string;
  format: string;
  media: Media;
  year: number | null;
  rating: number | null;
  folder: string;
  dateAdded: string; // ISO-ish "YYYY-MM-DD HH:MM:SS"
  mediaCondition: string;
  sleeveCondition: string;
  notes: string;
}

export interface CsvResult {
  items: CsvItem[];
  skipped: { line: number; reason: string }[];
}

const VINYL = /\b(LP|EP|Vinyl|Flexi|Lathe)\b|\b(7|10|12)"|\d+xLP/i;
const CD = /\b(CD|CDr|SACD|HDCD|Mini-?CD)\b|\d+xCD/i;

/** Decide vinyl vs CD from the Discogs format text, e.g. `2xLP, Album, RE` or `CD, Album`. */
export function classifyMedia(format: string): Media {
  const firstPart = format.split(',')[0] ?? '';
  if (CD.test(firstPart)) return 'cd';
  if (VINYL.test(firstPart)) return 'vinyl';
  if (CD.test(format)) return 'cd';
  if (VINYL.test(format)) return 'vinyl';
  return 'other';
}

/** Discogs adds " (12)" to tell artists with the same name apart; hide it on screen. */
export function cleanArtist(artist: string): string {
  return artist.replace(/\s*\(\d+\)/g, '').replace(/\*(?=$|\s|,)/g, '').trim();
}

/** Sort key: ignore a leading "The " like a record shop does. */
export function artistSortKey(artist: string): string {
  return cleanArtist(artist).replace(/^the\s+/i, '').toLowerCase();
}

export function parseYear(value: string): number | null {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Labels repeat when a release lists several catalogue numbers: "Caiola Records, Caiola Records". */
export function dedupeList(value: string): string {
  const seen = new Set<string>();
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
    .join(', ');
}

const REQUIRED = ['release_id', 'Artist', 'Title'];

export function parseDiscogsCsv(text: string): CsvResult {
  const rows: Record<string, string>[] = parse(text.replace(/^\uFEFF/, ''), {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: false,
  });
  if (rows.length === 0) return { items: [], skipped: [] };
  const missing = REQUIRED.filter((c) => !(c in rows[0]));
  if (missing.length) {
    throw new Error(
      `This doesn't look like a Discogs collection export (missing column ${missing.join(', ')}).`,
    );
  }

  const items: CsvItem[] = [];
  const skipped: CsvResult['skipped'] = [];
  rows.forEach((r, i) => {
    const releaseId = Number.parseInt(r['release_id'] ?? '', 10);
    if (!Number.isFinite(releaseId) || releaseId <= 0) {
      skipped.push({ line: i + 2, reason: 'no release_id' });
      return;
    }
    const format = (r['Format'] ?? '').trim();
    const rating = Number.parseInt(r['Rating'] ?? '', 10);
    items.push({
      releaseId,
      artist: (r['Artist'] ?? '').trim(),
      title: (r['Title'] ?? '').trim(),
      labels: dedupeList(r['Label'] ?? ''),
      catno: dedupeList(r['Catalog#'] ?? ''),
      format,
      media: classifyMedia(format),
      year: parseYear(r['Released'] ?? ''),
      rating: rating > 0 ? rating : null,
      folder: (r['CollectionFolder'] ?? '').trim(),
      dateAdded: (r['Date Added'] ?? '').trim(),
      mediaCondition: (r['Collection Media Condition'] ?? '').trim(),
      sleeveCondition: (r['Collection Sleeve Condition'] ?? '').trim(),
      notes: (r['Collection Notes'] ?? '').trim(),
    });
  });
  return { items, skipped };
}
