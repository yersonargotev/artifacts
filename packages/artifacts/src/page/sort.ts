const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

type Mark = '.' | ',';
const other = (mark: Mark): Mark => (mark === '.' ? ',' : '.');

/** A cell that is one figure and nothing else: a sign, a currency symbol or ISO 4217 code before or after it, digits grouped by dots, commas or spaces, and at most one unit word such as %, kg or COP. */
const amount = /^([-−+]?)\s*(?:[A-Z]{0,3}\p{Sc}|([A-Z]{3})(?=\s))?\s*([-−+]?)\s*(\d+(?:[.,]\d+|\s\d{3}(?!\d))*)\s*[\p{L}\p{Sc}%‰°²³/.]*$/u;

/** The ISO 4217 codes the engine knows, or the common ones where it cannot list them, so a label such as API 2 is no amount. */
const currencies = new Set(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['ARS', 'BRL', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'EUR', 'GBP', 'JPY', 'MXN', 'PEN', 'USD', 'UYU']);

/** The decimal mark a figure's own digits prove, if any: both marks, a repeated mark, or a lone mark that cannot group thousands because fewer or more than three digits follow it, or the digits before it are 0 or more than three. */
function provenMark(digits: string): Mark | undefined {
  const marks = digits.replace(/\d/g, '');
  if (!marks) return undefined;
  const last = marks.at(-1) as Mark;
  if (marks.includes('.') && marks.includes(',')) return last;
  if (marks.length > 1) return other(last);
  const at = digits.indexOf(last);
  return digits.length - at - 1 !== 3 || at > 3 || digits.startsWith('0' + last) ? last : undefined;
}

function valueOf(digits: string, decimal: Mark): number {
  const at = digits.indexOf(decimal);
  const [whole, fraction] = at === -1 ? [digits, ''] : [digits.slice(0, at), digits.slice(at + 1)];
  const groups = whole.split(other(decimal));
  if (/\D/.test(fraction) || (groups.length > 1 && (groups[0]!.length > 3 || groups.slice(1).some((group) => group.length !== 3)))) return Number.NaN;
  return Number(groups.join('') + '.' + fraction);
}

function languageMark(lang: string | undefined): Mark | undefined {
  if (!lang) return undefined;
  try {
    const mark = new Intl.NumberFormat(lang).formatToParts(0.5).find((part) => part.type === 'decimal')?.value;
    return mark === '.' || mark === ',' ? mark : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The value of each cell that is a figure, and NaN for any other cell.
 * A column has one decimal mark: the one its cells prove, as in 0,750 or 2.5, else the page language's. Without either, or when its cells prove different marks, each cell reads by its own proof, and a lone mark before exactly three digits groups them, as in 120.000.
 */
export function figures(cells: readonly string[], lang?: string): number[] {
  const found = cells.map((cell) => amount.exec(cell.trim())).map((match) => (match?.[2] && !currencies.has(match[2]) ? null : match));
  const digits = found.map((match) => match?.[4]!.replace(/\s/g, ''));
  const proven = [...new Set(digits.map((figure) => (figure === undefined ? undefined : provenMark(figure))).filter((mark) => mark !== undefined))];
  const column = proven.length > 1 ? undefined : proven[0] ?? languageMark(lang);
  return found.map((match, index) => {
    if (!match) return Number.NaN;
    const figure = digits[index]!;
    const sign = /[-−]/.test(match[1]! + match[3]!) ? -1 : 1;
    return sign * valueOf(figure, column ?? provenMark(figure) ?? (figure.includes('.') ? ',' : '.'));
  });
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

/** Cell text that stands for a missing value. */
const placeholders = new Set(['n/a', 'n/d', 's/d', 'na', 'nd', 'sd', 'sin datos', 'sin dato', 'no aplica', 'no disponible']);
const blank = (cell: string) => !/[\p{L}\p{N}]/u.test(cell) || placeholders.has(folded(cell).replace(/\./g, ''));

/**
 * The order of a column's rows, from the type that every one of its filled cells has: dates sort by time, figures by value, and anything else as text with its numbers read as numbers.
 * Blank cells, with no letter or digit such as a dash or holding a placeholder such as N/D, stay last either way, and equal cells keep their order.
 */
export function sortOrder(cells: readonly string[], direction: 1 | -1, lang?: string): number[] {
  const keys = [cells.map(dateOf), figures(cells, lang)].find((values) => cells.some((cell) => !blank(cell)) && cells.every((cell, index) => blank(cell) || Number.isFinite(values[index])));
  const compare = keys ? (a: number, b: number) => keys[a]! - keys[b]! : (a: number, b: number) => collator.compare(cells[a]!, cells[b]!);
  return cells.map((_, index) => index).sort((a, b) => Number(blank(cells[a]!)) - Number(blank(cells[b]!)) || direction * compare(a, b));
}
