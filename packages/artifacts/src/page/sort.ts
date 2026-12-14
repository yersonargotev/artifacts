const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/**
 * The first figure in a cell, in Spanish (1.234,5) or English (1,234.5) notation. A lone mark before exactly three digits groups them, as in 120.000, and a space groups only three digits.
 * A run that is not a figure, such as the version 1.2.10, reads as no number.
 */
export function figure(text: string): number {
  const match = /[-−]?\d+(?:[.,]\d+|\s\d{3}(?!\d))*/.exec(text.replace(/([-−])\s*\p{Sc}\s*/u, '$1'));
  if (!match) return Number.NaN;
  const token = match[0].replace(/\s/g, '').replace('−', '-');
  const marks = new Set(token.match(/[.,]/g));
  const last = token.search(/[.,]\d*$/);
  const single = token.indexOf(token[last]!) === last;
  const decimal = last !== -1 && (marks.size === 2 || (single && token.length - last - 1 !== 3)) ? last : -1;
  const groups = (decimal === -1 ? token : token.slice(0, decimal)).split(/[.,]/);
  if (groups.slice(1).some((group) => group.length !== 3)) return Number.NaN;
  return Number(groups.join('') + (decimal === -1 ? '' : '.' + token.slice(decimal + 1)));
}

const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthOf = (word: string) => {
  const index = word.length < 3 ? -1 : monthNames.findIndex((name) => name.startsWith(word));
  return index === -1 ? Number.NaN : (index % 12) + 1;
};

function day(year: string | number, month: string | number, date: string | number = 1, hours: string | number = 0, minutes: string | number = 0) {
  const [y, m, d] = [Number(year), Number(month), Number(date)];
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return Number.NaN;
  return Date.UTC(y, m - 1, d, Number(hours), Number(minutes));
}

/** A cell's date as a timestamp: ISO, day first with slashes, dots or dashes, a Spanish or English month name, or a quarter such as Q1 2024. */
export function dateOf(text: string): number {
  const cell = folded(text);
  let match = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?(?:[t\s]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:z|[+-]\d{2}:?\d{2})?)?$/.exec(cell);
  if (match) return day(match[1]!, match[2]!, match[3], match[4], match[5]);
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(cell);
  if (match) return day(match[3]!, match[2]!, match[1]!);
  match = /^(\d{1,2})[/.-](\d{4})$/.exec(cell);
  if (match) return day(match[2]!, match[1]!);
  match = /^(?:(\d{1,2})\s+(?:de\s+)?)?([a-z]{3,})\.?(?:\s+(\d{1,2}))?,?\s+(?:del?\s+)?(\d{4})$/.exec(cell);
  if (match && !(match[1] && match[3])) return day(match[4]!, monthOf(match[2]!), match[1] ?? match[3]);
  match = /^[qt]([1-4])[\s-]*(\d{4})$/.exec(cell);
  if (match) return day(match[2]!, Number(match[1]) * 3 - 2);
  match = /^(\d{4})[\s-]*[qt]([1-4])$/.exec(cell);
  if (match) return day(match[1]!, Number(match[2]) * 3 - 2);
  return Number.NaN;
}

const blank = (cell: string) => !/[\p{L}\p{N}]/u.test(cell);

/**
 * The order of a column's rows, from the type that every one of its filled cells has: dates sort by time, figures by value, and anything else as text with its numbers read as numbers.
 * Cells with no letter or digit, such as a dash, stay last either way, and equal cells keep their order.
 */
export function sortOrder(cells: readonly string[], direction: 1 | -1): number[] {
  const filled = cells.filter((cell) => !blank(cell));
  const read = [dateOf, figure].find((parse) => filled.length && filled.every((cell) => Number.isFinite(parse(cell))));
  const keys = read ? cells.map(read) : [];
  const compare = read ? (a: number, b: number) => keys[a]! - keys[b]! : (a: number, b: number) => collator.compare(cells[a]!, cells[b]!);
  return cells.map((_, index) => index).sort((a, b) => Number(blank(cells[a]!)) - Number(blank(cells[b]!)) || direction * compare(a, b));
}
