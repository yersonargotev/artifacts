import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { projectKey } from '@artifacts/artifacts/panel/model';
import type { MoveForm as MoveFields } from '../../move.ts';
import { Input } from '../ui/input.tsx';
import Icon from '../Icon.tsx';
import { matchProjects, matchSegments } from './match.ts';

/** A destination the list offers, with its artifact count and its color. */
export type MoveProject = Readonly<{ name: string; count: number; tone?: string | undefined }>;
/** `current` is the project of a single artifact being moved, `null` when it has none, and `undefined` for several artifacts. */
type Props = { form: MoveFields; projects: readonly MoveProject[]; current: string | null | undefined; canRemove: boolean; invalid: boolean; cancel?: ReactNode };
type Option = { kind: 'project'; project: MoveProject } | { kind: 'none' } | { kind: 'create'; name: string };
/** `undefined` until a destination is chosen; `null` is Sin proyecto. */
type Choice = string | null | undefined;

const same = (a: Choice, b: Choice) => a === b || (typeof a === 'string' && typeof b === 'string' && projectKey(a) === projectKey(b));

export function MoveForm({ form, projects, current, canRemove, invalid, cancel }: Props) {
  const id = useId();
  const native = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const restoredSelection = useRef<{ start: number | null; end: number | null } | null>(null);
  // The server and hydration render a native field, so the form works before and without JavaScript. A name typed there before hydration becomes the search and the marked destination.
  const [interactive, setInteractive] = useState(false);
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<Choice>(undefined);
  useEffect(() => {
    const field = native.current;
    if (field && field.value !== (form.project ?? '')) {
      const typed = field.value;
      const { create } = matchProjects([], typed);
      setQuery(typed);
      setChoice(projects.find(({ name }) => same(name, typed.trim()))?.name ?? create ?? undefined);
      if (document.activeElement === field) restoredSelection.current = { start: field.selectionStart, end: field.selectionEnd };
    }
    setInteractive(true);
  }, []);
  useLayoutEffect(() => {
    if (interactive && restoredSelection.current && search.current) {
      search.current.focus();
      search.current.setSelectionRange(restoredSelection.current.start, restoredSelection.current.end);
      restoredSelection.current = null;
    }
  }, [interactive]);
  const known = (name: string) => projects.some((project) => same(project.name, name));
  const unchanged = choice === undefined || (current !== undefined && same(choice, current));
  const label = choice === undefined ? 'Mover' : choice === null ? 'Quitar del proyecto' : unchanged ? 'Ya está aquí' : known(choice) ? `Mover a ${choice}` : `Crear «${choice}» y mover`;
  const help = invalid
    ? <p id={`${id}-help`} className="field-error" role="alert">Escribe un nombre de proyecto de 1 a 80 caracteres, sin caracteres de control.</p>
    : <p id={`${id}-help`} className="field-help">{interactive ? 'Elige un proyecto o escribe uno nuevo. Enter lo marca y Enter otra vez mueve.' : 'Elige un proyecto existente o escribe uno nuevo.'}</p>;
  return <form className="move-form" method="post" action="/move">
    {form.artifactIds.map((artifactId) => <input key={artifactId} type="hidden" name="artifactId" value={artifactId} />)}
    <input type="hidden" name="requestId" value={form.requestId} />
    <label htmlFor={id}>Proyecto</label>
    {interactive ? <>
      <input type="hidden" name="project" value={choice ?? ''} />
      <input type="hidden" name="intent" value={choice === null ? 'remove' : 'move'} />
      <ProjectList id={id} input={search} query={query} onQuery={setQuery} projects={projects} current={current} canRemove={canRemove} invalid={invalid} choice={choice} onChoose={setChoice} />
      {help}
      <div className="move-actions">
        <button data-variant="primary" type="submit" disabled={unchanged}>{label}</button>
        {cancel ?? <a className="button secondary" href="/">Cancelar</a>}
      </div>
    </> : <>
      <Input id={id} ref={native} name="project" defaultValue={form.project ?? ''} list={`${id}-options`} autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={`${id}-help`} />
      <datalist id={`${id}-options`}>{projects.map(({ name }) => <option key={name} value={name} />)}</datalist>
      {help}
      <div className="move-actions">
        <button data-variant="primary" type="submit" name="intent" value="move">{cancel ? 'Mover' : 'Mover al proyecto'}</button>
        {cancel ?? <a className="button secondary" href="/">Cancelar</a>}
        {canRemove && <button className="move-remove" type="submit" name="intent" value="remove">Quitar del proyecto</button>}
      </div>
    </>}
  </form>;
}

type ListProps = { id: string; input: RefObject<HTMLInputElement | null>; query: string; onQuery: (query: string) => void; projects: readonly MoveProject[]; current: string | null | undefined; canRemove: boolean; invalid: boolean; choice: Choice; onChoose: (choice: Choice) => void };

/** The search filters the list below it, inside the dialog, so nothing floats over the buttons. Enter marks the highlighted option, and Enter on the marked one submits. */
function ProjectList({ id, input, query, onQuery, projects, current, canRemove, invalid, choice, onChoose }: ListProps) {
  const [highlight, setHighlight] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { matches, create } = matchProjects(projects.map(({ name }) => name), query);
  const options: Option[] = [
    ...matches.map((name) => ({ kind: 'project' as const, project: projects.find((project) => project.name === name)! })),
    ...(canRemove && !query.trim() ? [{ kind: 'none' as const }] : []),
    ...(create === null ? [] : [{ kind: 'create' as const, name: create }]),
  ];
  const at = Math.min(highlight, options.length - 1);
  const valueOf = (option: Option): Choice => option.kind === 'none' ? null : option.kind === 'create' ? option.name : option.project.name;
  const optionId = (index: number) => `${id}-option-${index}`;
  const move = (index: number) => {
    setHighlight(index);
    list.current?.querySelector(`#${CSS.escape(optionId(index))}`)?.scrollIntoView({ block: 'nearest' });
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(Math.min(at + 1, options.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(Math.max(at - 1, 0)); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[at];
      if (!option) return;
      const value = valueOf(option);
      if (value === choice) event.currentTarget.form?.requestSubmit();
      else onChoose(value);
    }
  };
  return <div className="move-picker">
    <div className="move-search">
      <Icon name="search" size={15} />
      <input id={id} ref={input} role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={options[at] ? optionId(at) : undefined} aria-invalid={invalid || undefined} aria-describedby={`${id}-help`} autoComplete="off" placeholder="Buscar o crear un proyecto…" value={query} onChange={(event) => { onQuery(event.target.value); setHighlight(0); onChoose(undefined); }} onKeyDown={key} />
    </div>
    <div className="move-list" role="listbox" id={`${id}-list`} aria-label="Proyectos" ref={list}>
      {options.map((option, index) => {
        const value = valueOf(option);
        const selected = value === choice;
        return <div key={option.kind === 'project' ? option.project.name : option.kind} id={optionId(index)} role="option" aria-selected={selected} data-highlighted={index === at ? '' : undefined} onMouseMove={() => setHighlight(index)} onClick={() => onChoose(value)} onDoubleClick={(event) => { onChoose(value); queueMicrotask(() => (event.target as HTMLElement).closest('form')?.requestSubmit()); }}>
          {option.kind === 'project' && <>
            <span className="project-dot" data-tone={option.project.tone} aria-hidden="true" />
            <span className="move-option-name">{matchSegments(option.project.name, query).map((part, i) => part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>)}</span>
            {current !== undefined && same(option.project.name, current) && <span className="move-option-current">Actual</span>}
            <span className="move-option-count" aria-hidden="true">{option.project.count}</span>
          </>}
          {option.kind === 'none' && <><span className="project-dot" data-kind="unfiled" aria-hidden="true" /><span className="move-option-name">Sin proyecto</span></>}
          {option.kind === 'create' && <><span className="move-option-plus" aria-hidden="true">+</span><span className="move-option-name">Crear proyecto «{option.name}»</span></>}
          <span className="move-option-check">{selected && <Icon name="circle-check" size={16} />}</span>
        </div>;
      })}
      {options.length === 0 && <p className="move-list-empty">Escribe un nombre válido para crear un proyecto.</p>}
    </div>
  </div>;
}

export default function MovePageForm({ data }: { data: string }) {
  const [props] = useState<Props>(() => JSON.parse(data));
  return <MoveForm {...props} />;
}
