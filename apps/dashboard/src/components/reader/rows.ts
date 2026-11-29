import { projectKey, type ArtifactCard, type LibraryPage } from '@artifacts/artifacts/panel/model';
import type { ProjectTone } from '@artifacts/palette';

/** One artifact as read mode shows it: its own reader URL, its place in the whole filtered list, and the links to the artifacts before and after it. */
export type ReaderRow = { readonly card: ArtifactCard; readonly href: string; readonly position: string | undefined; readonly previous: string | undefined; readonly next: string | undefined };

/**
 * Numbers the page's rows in the order they are shown and links each to its neighbors.
 * At an edge of the page the link goes to the adjacent page only when a URL can name it, so `before` and `after` are undefined when it cannot.
 */
export function readerRows(cards: readonly ArtifactCard[], page: LibraryPage, offset: number | undefined, links: { row: (card: ArtifactCard) => string; before: string | undefined; after: string | undefined }): ReaderRow[] {
  const hrefs = cards.map(links.row);
  const total = page.counts[page.status];
  return cards.map((card, index) => ({
    card,
    href: hrefs[index]!,
    position: offset === undefined ? undefined : `${offset + index + 1} de ${total}`,
    previous: index > 0 ? hrefs[index - 1] : links.before,
    next: index < cards.length - 1 ? hrefs[index + 1] : links.after,
  }));
}

/** A selection from another page keeps its own URL but has no place on this page, so it shows no position and no neighbors. */
export const detachedRow = (card: ArtifactCard, href: string): ReaderRow => ({ card, href, position: undefined, previous: undefined, next: undefined });

const word = /[^\p{L}\p{N} ]/gu;

/** A row's favicon letters: the first letters of its first two words that are longer than two letters or capitalized, else its first letter, else `?`. */
export function initials(title: string): string {
  const words = title.replace(word, '').split(/\s+/).filter(Boolean);
  const picked = words.filter((item) => item.length > 2 || /^\p{Lu}/u.test(item)).slice(0, 2);
  const letters = (picked.length ? picked : words.slice(0, 1)).map((item) => [...item][0]).join('');
  return letters ? letters.toUpperCase() : '?';
}

/** One row of the page in the reading strip. `tone` is undefined for Sin proyecto, and `gap` marks a row whose project differs from the row before it. */
export type StripSegment = { readonly artifactId: string; readonly title: string; readonly href: string; readonly tone: ProjectTone | undefined; readonly gap: boolean };

const sameProject = (a: string | null, b: string | null) => a === null || b === null ? a === b : projectKey(a) === projectKey(b);

export const readingStrip = (rows: readonly ReaderRow[], tone: (project: string) => ProjectTone): StripSegment[] => rows.map(({ card, href }, index) => ({
  artifactId: card.artifactId,
  title: card.title,
  href,
  tone: card.project === null ? undefined : tone(card.project),
  gap: index > 0 && !sameProject(rows[index - 1]!.card.project, card.project),
}));
