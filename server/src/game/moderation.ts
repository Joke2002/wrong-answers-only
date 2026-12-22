/**
 * Basic moderation: crude words and slurs in the three game languages are
 * starred out, links are refused. It is a first line of defence, not a
 * complete filter; the host can also remove a player from the lobby.
 */
const EDGE_L = '(?<![\\p{L}\\p{N}])';
const EDGE_R = '(?![\\p{L}\\p{N}])';
const word = (body: string) => new RegExp(`${EDGE_L}(?:${body})${EDGE_R}`, 'giu');

const PATTERNS = [
  // Russian
  word('(?:на|по|о|ни|до|а)?ху(?:й|е|ё|я|и|ю)\\p{L}*'),
  word('\\p{L}{0,4}пизд\\p{L}*'),
  word('(?:за|вы|на|по|у|от|до|съ|разъ|объ|отъ|подъ|въ|про|при|недо)?[её]б(?:а|у|л|н|ё|ет|ешь|ись)\\p{L}*'),
  word('бля(?:д\\p{L}*|т\\p{L}*)?'),
  word('(?:сука|суки|суку|сукой|сучк\\p{L}*|сучар\\p{L}*)'),
  word('муда(?:к|ч|л)\\p{L}*'),
  word('(?:пидор|пидар|гандон|гондон|шлюх|ниг+ер)\\p{L}*|педик(?:и|а|ов|ом)?'),
  // Kyrgyz
  word('көт(?:үм|үң|ү|үн|кө|төн)?'),
  word('(?:котак|кутак|жалап|жалеп|сигейин|сиктир)\\p{L}*'),
  // English
  word('\\p{L}*f+u+c+k+\\p{L}*'),
  word('(?:bull)?sh[i1]+t(?:s|ty|head)?'),
  word('b[i1]tch\\p{L}*'),
  word('(?:cunt|nigg(?:a|er)|fag(?:got)?|whore|slut|retard|asshole|dickhead)(?:s|ed)?'),
];

/** f.u.c.k and сууука style dodges. Doubled letters stay: "суукка" is an ordinary Kyrgyz word. */
const squash = (s: string) => s.replace(/(\p{L})\1{2,}/gu, '$1');

export function maskText(text: string): string {
  let out = squash(text) !== text && isCrude(squash(text)) ? squash(text) : text;
  for (const re of PATTERNS) out = out.replace(re, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));
  return out;
}

export function isCrude(text: string): boolean {
  return PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

export const hasLink = (text: string) =>
  /https?:\/\/|www\.|(?<![\p{L}\p{N}])[a-z0-9-]+\.(?:com|ru|kg|net|org|io|me|xyz|info|top|link|online|site)(?![\p{L}\p{N}])/iu.test(text);

/** Drops control, zero-width and direction-flipping characters and stacked accents. */
export function cleanText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
