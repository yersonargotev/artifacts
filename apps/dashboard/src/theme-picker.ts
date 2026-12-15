import { z } from 'zod';
import type { ArtifactStore } from '@artifacts/artifacts';
import { ArtifactError, editSchema, isDirectedKind, pageThemes, themeNames, themeSchema, type Actor, type ArtifactRead, type Theme } from '@yargote/artifacts-contracts';
import { readForm } from './form.ts';
import { localReturnPath } from './identity.ts';
import { detailHref, themeHref } from './urls.ts';
import { reportError } from '@artifacts/monitoring';

export type ThemeAxis = 'theme' | 'accent' | 'shape';
export type ThemeChoice = Readonly<{ axis: ThemeAxis; value: string }>;
export type ThemeCommand = Readonly<{ requestId: string; expectedRevisionId: string; choice: ThemeChoice; returnPath: string }>;
export type ThemeOption = Readonly<{ value: string; current: boolean; fallback: boolean }>;
/** What the picker shows for one revision. A revision with a legacy direction lists only the themes, none of them current. */
export type ThemeView = Readonly<{
  artifactId: string;
  title: string;
  sequence: number;
  legacy: boolean;
  action: string;
  requestId: string;
  expectedRevisionId: string;
  returnPath: string;
  groups: readonly Readonly<{ axis: ThemeAxis; label: string; options: readonly ThemeOption[] }>[];
}>;
export type ThemeOutcome = { kind: 'saved' | 'unchanged' | 'invalid' | 'conflict' | 'uncertain' };
type Store = Pick<ArtifactStore, 'read' | 'edit'>;
type Snapshot = ArtifactRead['revision']['snapshot'];

const axisLabels: Record<ThemeAxis, string> = { theme: 'Tema', accent: 'Acento', shape: 'Forma' };
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const entryOf = (name: Theme['name']) => pageThemes.find((entry) => entry.name === name)!;

/** The look a revision renders with: its theme with the theme's defaults filled in, Catppuccin when it stored neither a theme nor a direction, and `null` for a legacy direction. */
function currentTheme(content: Snapshot['content']): Required<Theme> | null {
  if (content.direction) return null;
  const entry = entryOf(content.theme?.name ?? 'catppuccin');
  return { name: entry.name, accent: content.theme?.accent ?? entry.accent, shape: content.theme?.shape ?? entry.shape } as Required<Theme>;
}

/** How the panel names a revision's look, with the theme's defaults filled in as the picker shows them, or `null` for a kind that takes no theme. */
export function lookLabel(content: Snapshot['content']): string | null {
  if (!isDirectedKind(content.kind)) return null;
  const current = currentTheme(content);
  if (!current) return `un aspecto heredado (${Object.values(content.direction!).join(', ')})`;
  return `${capitalize(current.name)} (acento ${capitalize(current.accent)}, forma ${capitalize(current.shape)})`;
}

/**
 * The theme a choice writes, `null` when the revision already looks that way, or `undefined` when the choice is not valid for it.
 * A theme writes its name alone, so it takes that theme's defaults. An accent or a shape keeps the theme and the other setting only when the revision stored it.
 */
export function chosenTheme(content: Snapshot['content'], choice: ThemeChoice): Theme | null | undefined {
  const current = currentTheme(content);
  if (choice.axis === 'theme') {
    const parsed = themeSchema.safeParse({ name: choice.value });
    return !parsed.success ? undefined : current?.name === parsed.data.name ? null : parsed.data;
  }
  if (!current) return undefined;
  const stored = content.theme;
  const next = choice.axis === 'accent'
    ? { name: current.name, accent: choice.value, ...(stored?.shape ? { shape: stored.shape } : {}) }
    : { name: current.name, ...(stored?.accent ? { accent: stored.accent } : {}), shape: choice.value };
  const parsed = themeSchema.safeParse(next);
  return !parsed.success ? undefined : current[choice.axis] === choice.value ? null : parsed.data;
}

export function themeView(read: Pick<ArtifactRead, 'artifactId'> & { revision: Pick<ArtifactRead['revision'], 'id' | 'sequence' | 'snapshot'> }, returnPath: string): ThemeView {
  const { snapshot } = read.revision;
  const current = currentTheme(snapshot.content);
  const entry = entryOf(current?.name ?? 'catppuccin');
  const group = (axis: ThemeAxis, values: readonly string[], fallback: string) => ({ axis, label: axisLabels[axis], options: values.map((value) => ({ value, current: current?.[axis === 'theme' ? 'name' : axis] === value, fallback: value === fallback })) });
  return {
    artifactId: read.artifactId,
    title: snapshot.metadata.title,
    sequence: read.revision.sequence,
    legacy: current === null,
    action: themeHref(read.artifactId),
    requestId: crypto.randomUUID(),
    expectedRevisionId: read.revision.id,
    returnPath,
    groups: [group('theme', themeNames, 'catppuccin'), ...(current ? [group('accent', entry.accents, entry.accent), group('shape', entry.shapes, entry.shape)] : [])],
  };
}

/** A return path the picker may redirect to: a local path, or the artifact's detail page when none or another is named. */
export function themeReturnPath(value: string | null | undefined, artifactId: string, origin: string) {
  try { if (value) return localReturnPath(value, origin); } catch {}
  return detailHref({ artifactId, tab: 'preview' });
}

const fieldsSchema = z.strictObject({ requestId: editSchema.shape.requestId, expectedRevisionId: editSchema.shape.expectedRevisionId, value: z.string().min(1).max(40) });

export async function parseThemeForm(request: Request, artifactId: string, origin: string): Promise<ThemeCommand> {
  const invalid = () => new Response('El formulario de tema no es válido.', { status: 400 });
  const fields = await readForm(request, { requestId: [1, 1], expectedRevisionId: [1, 1], return: [0, 1], theme: [0, 1], accent: [0, 1], shape: [0, 1] }, 4096);
  const axes = (['theme', 'accent', 'shape'] as const).filter((axis) => fields?.has(axis));
  if (!fields || axes.length !== 1) throw invalid();
  const axis = axes[0]!;
  const parsed = fieldsSchema.safeParse({ requestId: fields.get('requestId'), expectedRevisionId: fields.get('expectedRevisionId'), value: fields.get(axis) });
  if (!parsed.success) throw invalid();
  const { value, ...ids } = parsed.data;
  return { ...ids, choice: { axis, value }, returnPath: themeReturnPath(fields.get('return'), artifactId, origin) };
}

/** Reads the revision the picker showed and, when the choice changes its look, edits the head with only that theme. A head that moved since then fails the edit as a conflict. */
export async function submitTheme(store: Store, actor: Actor, artifactId: string, command: ThemeCommand): Promise<ThemeOutcome> {
  try {
    const shown = await store.read(actor, { artifactId, revisionId: command.expectedRevisionId });
    if (!isDirectedKind(shown.revision.snapshot.content.kind)) return { kind: 'invalid' };
    const theme = chosenTheme(shown.revision.snapshot.content, command.choice);
    if (theme === undefined) return { kind: 'invalid' };
    if (theme === null) return { kind: 'unchanged' };
    await store.edit(actor, { requestId: command.requestId, artifactId, expectedRevisionId: command.expectedRevisionId, theme });
    return { kind: 'saved' };
  } catch (error) {
    if (!(error instanceof ArtifactError)) {
      reportError(error);
      return { kind: 'uncertain' };
    }
    if (error.code === 'conflict' || error.code === 'request_conflict') return { kind: 'conflict' };
    throw error;
  }
}
