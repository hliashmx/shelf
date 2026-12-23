// Turns Discogs format text such as `2xLP, Album, RE, 180` into words.

const DESCRIPTORS: Record<string, string> = {
  Album: 'Album',
  Comp: 'Compilation',
  RE: 'Reissue',
  RM: 'Remastered',
  RP: 'Repress',
  Ltd: 'Limited edition',
  Gat: 'Gatefold',
  '180': '180 g',
  '200': '200 g',
  Single: 'Single',
  'Maxi': 'Maxi-single',
  EP: 'EP',
  MiniAlbum: 'Mini-album',
  Num: 'Numbered',
  Mono: 'Mono',
  Stereo: 'Stereo',
  Promo: 'Promo',
  Unofficial: 'Unofficial release',
  'S/Edition': 'Special edition',
  'Dlx': 'Deluxe edition',
  TP: 'Test pressing',
  Smplr: 'Sampler',
  Club: 'Club edition',
  Enh: 'Enhanced',
  Copy: 'Copy protected',
  Dig: 'Digipak',
  Jew: 'Jewel case',
  Car: 'Card sleeve',
};

const MEDIUM = /^(\d+)x(.+)$/;
const IS_MEDIUM = /^(\d+x)?(LP|CD|CDr|SACD|Vinyl|Cass|Flexi-disc|Lathe Cut|DVD|Blu-ray|1[02]"|7")$/i;

export interface ParsedFormat {
  discs: number;
  medium: string; // "LP", "CD", '12"'
  words: string[];
}

export function parseFormat(format: string): ParsedFormat {
  const parts = format.split(' + ').map((p) => p.split(',').map((s) => s.trim()).filter(Boolean));
  let discs = 0;
  let medium = '';
  const words: string[] = [];
  for (const tokens of parts) {
    const [first, ...rest] = tokens;
    if (first && IS_MEDIUM.test(first)) {
      const m = MEDIUM.exec(first);
      discs += m ? Number(m[1]) : 1;
      medium ||= m ? m[2] : first;
      words.push(...rest);
    } else {
      words.push(...tokens);
    }
  }
  // Search results say "Vinyl, LP, …": show the size (LP, 12") rather than the word Vinyl.
  const size = words.find((w) => /^(LP|EP|1[02]"|7")$/.test(w));
  if (/^vinyl$/i.test(medium) && size) {
    medium = size;
    words.splice(words.indexOf(size), 1);
  }
  const unique = [...new Set(words.map((w) => DESCRIPTORS[w] ?? w))];
  return { discs: discs || 1, medium: medium || format.split(',')[0] || '', words: unique };
}

/** Short badge for a cover: "2×LP", "CD", '12"'. */
export function badge(format: string): string {
  const { discs, medium } = parseFormat(format);
  return discs > 1 ? `${discs}×${medium}` : medium;
}
