export type PublicationState = 'published' | 'unpublished' | 'pending';
export type Kind = 'html' | 'markdown';
export type Section = { heading: string; paragraphs: string[]; table?: { head: string[]; rows: string[][] } };
export type MockArtifact = {
  id: string;
  title: string;
  description: string;
  project: string | null;
  state: PublicationState;
  revision: number;
  kind: Kind;
  minutesAgo: number;
  slug: string | null;
  shares: string[];
  sections: Section[];
};
export type Scope = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'project'; name: string };
export type StatusFilter = 'all' | PublicationState;
export type Filters = { status: StatusFilter; scope: Scope; q: string };

export const projectColors: Record<string, string> = {
  Ecommerce: '#2f6fed',
  Plataforma: '#8b5cf6',
  Investigación: '#0f9d8a',
};
export const unfiledColor = '#9ca3af';
export const projectColor = (project: string | null) => (project ? projectColors[project] ?? unfiledColor : unfiledColor);

export const stateLabels: Record<PublicationState, string> = { published: 'Publicado', unpublished: 'Sin publicar', pending: 'Pendiente' };
export const kindLabels: Record<Kind, string> = { html: 'HTML', markdown: 'Markdown' };
export const statusTabs: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'published', label: 'Publicados' },
  { id: 'unpublished', label: 'Sin publicar' },
  { id: 'pending', label: 'Pendientes' },
];

const lorem = [
  'Este documento resume el estado actual del trabajo y las decisiones que el equipo tomó durante la última iteración. Cada sección enlaza con la evidencia que la respalda.',
  'Los números provienen del tablero semanal. Donde un valor es una estimación, el texto lo dice. Las cifras se redondean al entero más cercano para facilitar la lectura en el teléfono.',
  'La siguiente revisión incorporará los comentarios del grupo de producto. Hasta entonces, este texto es la referencia para cualquier pregunta sobre alcance o fechas.',
  'Cuando algo cambie, se publicará una nueva revisión y el historial conservará la anterior. Nadie necesita volver a compartir el enlace.',
];
const section = (heading: string, rows: string[][], head = ['Elemento', 'Estado', 'Responsable']): Section[] => [
  { heading, paragraphs: [lorem[0]!, lorem[1]!] },
  { heading: 'Detalle', paragraphs: [lorem[2]!], table: { head, rows } },
  { heading: 'Próximos pasos', paragraphs: [lorem[3]!, lorem[0]!, lorem[1]!] },
];

export const mockArtifacts: MockArtifact[] = [
  { id: 'a1', title: 'Checkout en un paso: propuesta', description: 'Rediseño del flujo de pago', project: 'Ecommerce', state: 'published', revision: 7, kind: 'html', minutesAgo: 12, slug: 'checkout-un-paso', shares: ['ana@ejemplo.com', 'luis@ejemplo.com'],
    sections: section('Resumen', [['Carrito', 'Listo', 'Ana'], ['Pago', 'En curso', 'Luis'], ['Confirmación', 'Pendiente', 'Marta']]) },
  { id: 'a2', title: 'Catálogo: búsqueda por facetas', description: 'Filtros por talla, color y precio', project: 'Ecommerce', state: 'published', revision: 3, kind: 'markdown', minutesAgo: 95, slug: 'busqueda-facetas', shares: [],
    sections: section('Contexto', [['Talla', 'Listo', 'Pedro'], ['Color', 'Listo', 'Pedro'], ['Precio', 'En curso', 'Sara']], ['Faceta', 'Estado', 'Responsable']) },
  { id: 'a3', title: 'Informe de conversión de octubre', description: 'Embudo y abandono', project: 'Ecommerce', state: 'unpublished', revision: 2, kind: 'html', minutesAgo: 60 * 26, slug: null, shares: [],
    sections: section('Embudo', [['Visitas', '120 000', '—'], ['Carrito', '9 400', '—'], ['Compra', '3 100', '—']], ['Paso', 'Usuarios', 'Nota']) },
  { id: 'a4', title: 'Política de devoluciones 2027', description: 'Texto legal revisado', project: 'Ecommerce', state: 'published', revision: 11, kind: 'markdown', minutesAgo: 60 * 24 * 3, slug: 'devoluciones-2027', shares: ['legal@ejemplo.com'],
    sections: section('Cambios', [['Plazo', '30 días', 'Legal'], ['Reembolso', 'Tarjeta', 'Finanzas'], ['Excepciones', '3', 'Legal']], ['Regla', 'Valor', 'Área']) },
  { id: 'a5', title: 'Arquitectura del servicio de colas', description: 'Diseño y límites', project: 'Plataforma', state: 'published', revision: 5, kind: 'html', minutesAgo: 40, slug: 'servicio-colas', shares: ['infra@ejemplo.com', 'ana@ejemplo.com', 'pedro@ejemplo.com'],
    sections: section('Diseño', [['Productor', 'Listo', 'Infra'], ['Consumidor', 'Listo', 'Infra'], ['Reintentos', 'En curso', 'Sara']], ['Pieza', 'Estado', 'Equipo']) },
  { id: 'a6', title: 'Runbook: rotación de credenciales', description: 'Pasos para rotar secretos', project: 'Plataforma', state: 'published', revision: 9, kind: 'markdown', minutesAgo: 60 * 5, slug: 'rotacion-credenciales', shares: [],
    sections: section('Pasos', [['1', 'Generar', 'Guardia'], ['2', 'Desplegar', 'Guardia'], ['3', 'Revocar', 'Guardia']], ['Paso', 'Acción', 'Rol']) },
  { id: 'a7', title: 'Postmortem: caída del 14 de noviembre', description: 'Causa raíz y acciones', project: 'Plataforma', state: 'published', revision: 4, kind: 'html', minutesAgo: 60 * 24 * 8, slug: 'postmortem-14-nov', shares: ['equipo@ejemplo.com'],
    sections: section('Línea de tiempo', [['10:02', 'Alerta', 'Monitoreo'], ['10:15', 'Mitigación', 'Guardia'], ['11:40', 'Resuelto', 'Infra']], ['Hora', 'Evento', 'Quién']) },
  { id: 'a8', title: 'Entrevistas con usuarios: hallazgos', description: 'Doce entrevistas', project: 'Investigación', state: 'published', revision: 2, kind: 'markdown', minutesAgo: 60 * 24 * 2, slug: 'entrevistas-hallazgos', shares: [],
    sections: section('Hallazgos', [['Búsqueda', 'Alta', '8 de 12'], ['Compartir', 'Media', '5 de 12'], ['Móvil', 'Alta', '10 de 12']], ['Tema', 'Prioridad', 'Menciones']) },
  { id: 'a9', title: 'Notas de la reunión de planificación', description: 'Acuerdos del trimestre', project: null, state: 'unpublished', revision: 1, kind: 'markdown', minutesAgo: 8, slug: null, shares: [],
    sections: section('Acuerdos', [['Lanzar app', 'Q1', 'Producto'], ['Wiki', 'Q1', 'Docs'], ['Búsqueda', 'Q2', 'Plataforma']], ['Tema', 'Fecha', 'Dueño']) },
  { id: 'a10', title: 'Guía de estilo de escritura', description: 'Tono y formato', project: null, state: 'published', revision: 6, kind: 'html', minutesAgo: 60 * 24 * 14, slug: 'guia-estilo', shares: ['todos@ejemplo.com'],
    sections: section('Principios', [['Claridad', 'Siempre', '—'], ['Brevedad', 'Casi siempre', '—'], ['Tú', 'Siempre', '—']], ['Principio', 'Cuándo', 'Nota']) },
];

export function relativeTime(minutes: number) {
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 60 * 24) return `hace ${Math.round(minutes / 60)} h`;
  return `hace ${Math.round(minutes / 60 / 24)} d`;
}

const inScope = (scope: Scope) => (item: MockArtifact) =>
  scope.kind === 'all' || (scope.kind === 'unfiled' ? item.project === null : item.project === scope.name);

/** Counts follow the scope and the query, as the web status tabs do; the list also follows the status. */
export function applyFilters(filters: Filters) {
  const q = filters.q.trim().toLocaleLowerCase();
  const scoped = mockArtifacts.filter(inScope(filters.scope)).filter((item) => !q || item.title.toLocaleLowerCase().includes(q) || (item.slug ?? '').includes(q));
  const counts: Record<StatusFilter, number> = { all: scoped.length, published: 0, unpublished: 0, pending: 0 };
  for (const item of scoped) counts[item.state] += 1;
  const items = filters.status === 'all' ? scoped : scoped.filter((item) => item.state === filters.status);
  const groups = filters.scope.kind === 'all' ? groupByProject(items) : [{ project: undefined, items }];
  return { counts, items: groups.flatMap((group) => group.items), groups };
}

function groupByProject(items: MockArtifact[]) {
  const names = [...Object.keys(projectColors), null];
  return names.map((project) => ({ project, items: items.filter((item) => item.project === project) })).filter((group) => group.items.length);
}

export function scopeChoices() {
  return [
    { scope: { kind: 'all' } as const, label: 'Todos los proyectos', count: mockArtifacts.length, color: undefined },
    { scope: { kind: 'unfiled' } as const, label: 'Sin proyecto', count: mockArtifacts.filter((item) => item.project === null).length, color: unfiledColor },
    ...Object.entries(projectColors).map(([name, color]) => ({ scope: { kind: 'project' as const, name }, label: name, count: mockArtifacts.filter((item) => item.project === name).length, color })),
  ];
}

export const scopeLabel = (scope: Scope) => (scope.kind === 'all' ? 'Todos los proyectos' : scope.kind === 'unfiled' ? 'Sin proyecto' : scope.name);
export const sameScope = (left: Scope, right: Scope) => left.kind === right.kind && (left.kind !== 'project' || (right.kind === 'project' && left.name === right.name));

export const mockHistory = (item: MockArtifact) =>
  Array.from({ length: item.revision }, (_, index) => ({ sequence: item.revision - index, when: relativeTime(item.minutesAgo + index * 60 * 30), published: item.state !== 'unpublished' && index === 0 }));

export const publicationUrl = (item: MockArtifact) => (item.slug ? `https://artifacts-publication.example.workers.dev/${item.slug}` : undefined);

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Pads the body so overlaid chrome does not cover the top or bottom of the document. */
export function documentHtml(item: MockArtifact, pad: { top: number; bottom: number } = { top: 16, bottom: 16 }, footer = '') {
  const body = item.sections.map((part) => [
    `<h2>${escape(part.heading)}</h2>`,
    ...part.paragraphs.map((text) => `<p>${escape(text)}</p>`),
    part.table ? `<table><thead><tr>${part.table.head.map((cell) => `<th>${escape(cell)}</th>`).join('')}</tr></thead><tbody>${part.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '',
  ].join('')).join('');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
:root { color-scheme: light dark; }
body { font: 17px/1.55 -apple-system, system-ui, sans-serif; margin: 0; padding: ${pad.top}px 20px ${pad.bottom}px; overflow-x: hidden; color: #1c1c1e; background: #fff; }
h1 { font-size: 26px; line-height: 1.2; margin: 8px 0 4px; }
.lead { color: #6b7280; margin-top: 0; }
h2 { font-size: 20px; margin-top: 28px; }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #e5e7eb; }
th { font-weight: 600; }
@media (prefers-color-scheme: dark) { body { color: #f2f2f7; background: #000; } th, td { border-color: #3a3a3c; } .lead { color: #9ca3af; } }
</style></head><body><h1>${escape(item.title)}</h1><p class="lead">${escape(item.description)} · ${kindLabels[item.kind]}</p>${body}${body}${footer ? `<p class="lead" style="text-align:center;margin-top:40px">${escape(footer)}</p>` : ''}</body></html>`;
}
