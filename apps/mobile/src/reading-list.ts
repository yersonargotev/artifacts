import { projectTones, type ProjectTone } from '@artifacts/palette';
import type { LibraryInput, LibraryResult } from '@yargote/artifacts-client';
import { projectParam } from './library.ts';
import type { Page } from './pages.ts';
import { unreachable, type ClientError } from './screen.ts';

export type LibraryItem = LibraryResult['items'][number];
export type LibraryStatus = keyof LibraryResult['counts'];
export type Scope = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'project'; name: string };
export type Filters = { status: LibraryStatus; scope: Scope; q: string };

type Param = string | string[] | undefined;
export type FilterParams = { status?: Param; project?: Param; unfiled?: Param; q?: Param };

const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export const debounceMs = 300;

const maxQuery = 256;

// A deep link can carry any text, so the query is trimmed and cut to what the API accepts instead of failing.
export function queryParam(value: Param): string {
  return (first(value) ?? '').trim().slice(0, maxQuery).trim();
}

/** The route holds the filters as the panel's /read URL does, so a deep link and a tap land on the same list. */
export function filtersOf(params: FilterParams): Filters {
  const status = statusTabs.find((tab) => tab.value === first(params.status))?.value ?? 'all';
  const project = projectParam(params.project);
  const scope: Scope = project !== undefined ? { kind: 'project', name: project } : first(params.unfiled) === '1' ? { kind: 'unfiled' } : { kind: 'all' };
  return { status, scope, q: queryParam(params.q) };
}

export function paramsOf({ status, scope, q }: Filters): Record<keyof FilterParams, string | undefined> {
  return { status: status === 'all' ? undefined : status, project: scope.kind === 'project' ? scope.name : undefined, unfiled: scope.kind === 'unfiled' ? '1' : undefined, q: q === '' ? undefined : q };
}

export function libraryQuery({ status, scope, q }: Filters): LibraryInput {
  if (scope.kind === 'project') return { status, q, project: scope.name };
  return scope.kind === 'unfiled' ? { status, q, unfiled: true } : { status, q };
}

export const statusTabs: readonly { value: LibraryStatus; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'published', label: 'Publicados' },
  { value: 'unpublished', label: 'Sin publicar' },
  { value: 'pending', label: 'Pendientes' },
];

export const kindLabels: Record<LibraryItem['kind'], string> = { html: 'HTML', markdown: 'Markdown', text: 'Texto', design: 'Diseño', page: 'Página' };

const projectKey = (name: string) => name.toLowerCase();

export const sameScope = (left: Scope, right: Scope) =>
  left.kind === right.kind && (left.kind !== 'project' || (right.kind === 'project' && projectKey(left.name) === projectKey(right.name)));

export const scopeLabel = (scope: Scope) => (scope.kind === 'all' ? 'Todos los proyectos' : scope.kind === 'unfiled' ? 'Sin proyecto' : scope.name);

export type ScopeChoice = { scope: Scope; label: string; count: number; tone?: ProjectTone };

export function scopeChoices(page: Pick<LibraryResult, 'total' | 'unfiled' | 'projects'>): ScopeChoice[] {
  const tone = projectTones(page.projects);
  return [
    { scope: { kind: 'all' }, label: scopeLabel({ kind: 'all' }), count: page.total.count },
    { scope: { kind: 'unfiled' }, label: scopeLabel({ kind: 'unfiled' }), count: page.unfiled.count },
    ...page.projects.map(({ name, count }): ScopeChoice => ({ scope: { kind: 'project', name }, label: name, count, tone: tone(name) })),
  ];
}

/** undefined: the scope names one project or Sin proyecto, so the rows need no header. null: Sin proyecto inside the whole library. */
export type Section = { project: string | null | undefined; data: readonly LibraryItem[] };

/** Mirrors the panel's groupCards for one page; a test holds the two equal. */
export function sectionPage(page: Pick<LibraryResult, 'items' | 'projects' | 'nextCursor'>, scope: Scope): Page<Section> {
  if (scope.kind !== 'all') return { items: page.items.length ? [{ project: undefined, data: page.items }] : [], nextCursor: page.nextCursor };
  const named = new Map(page.projects.map(({ name }) => [projectKey(name), { project: name, data: [] as LibraryItem[] }]));
  const unfiled: LibraryItem[] = [];
  for (const item of page.items) {
    if (item.project === null) { unfiled.push(item); continue; }
    const key = projectKey(item.project);
    if (!named.has(key)) named.set(key, { project: item.project, data: [] });
    named.get(key)!.data.push(item);
  }
  return { items: [...named.values(), { project: null, data: unfiled }].filter((section) => section.data.length > 0), nextCursor: page.nextCursor };
}

/** Pages append in order, so a project that ends one page and starts the next shows one header. */
export function joinSections(sections: readonly Section[]): Section[] {
  const joined: Section[] = [];
  for (const section of sections) {
    const last = joined.at(-1);
    if (last && last.project === section.project) joined[joined.length - 1] = { project: last.project, data: [...last.data, ...section.data] };
    else joined.push(section);
  }
  return joined;
}

export const moreArtifactsFailure = (error: ClientError) =>
  unreachable(error) ? 'Sin conexión. No se pudieron cargar más artefactos.' : `No se pudieron cargar más artefactos: ${error.message}`;

export type Shown = { filters: Filters; page: LibraryResult };

/** The status counts belong to one scope and search, so a page loaded for another one shows none. */
export const tabCounts = (shown: Shown | undefined, filters: Filters) =>
  shown && sameScope(shown.filters.scope, filters.scope) && shown.filters.q === filters.q ? shown.page.counts : undefined;

const units = { minute: ['minuto', 'minutos'], hour: ['hora', 'horas'], day: ['día', 'días'] } as const;
const named: Readonly<Record<string, string>> = { 'minute:0': 'este minuto', 'day:-2': 'anteayer', 'day:-1': 'ayer', 'day:1': 'mañana', 'day:2': 'pasado mañana' };

function phrase(value: number, unit: keyof typeof units): string {
  const fixed = named[`${unit}:${value}`];
  if (fixed) return fixed;
  const size = Math.abs(value);
  const word = units[unit][size === 1 ? 0 : 1];
  return value < 0 ? `hace ${size} ${word}` : `dentro de ${size} ${word}`;
}

/** The panel's relativeTime without Intl.RelativeTimeFormat, which Hermes lacks. */
export function relativeTime(at: Date, now: Date): string {
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (Math.abs(minutes) < 60) return phrase(minutes, 'minute');
  if (Math.abs(minutes) < 1_440) return phrase(Math.round(minutes / 60), 'hour');
  return phrase(Math.round(minutes / 1_440), 'day');
}
