import assert from 'node:assert/strict';
import test from 'node:test';
import { matchRange, paletteGroups, type PaletteData } from '../apps/dashboard/src/components/palette/entries.ts';

const data: PaletteData = {
  artifacts: [
    { title: 'Informe de retención', project: 'Investigación', tone: 'teal', href: '/?artifact=a' },
    { title: 'Borrador: política de retención de datos', project: null, tone: undefined, href: '/?artifact=b' },
  ],
  projects: [{ name: 'Investigación', tone: 'teal', count: 4, href: '/?project=Investigaci%C3%B3n' }],
  reader: '/?project=Investigaci%C3%B3n',
};
const labels = (query: string, theme: 'dark' | 'light' = 'dark') => paletteGroups(data, query, theme).map((group) => [group.value, group.items.map((item) => item.label)]);

test('an empty query lists the page artifacts, the projects, and the actions, without a search', () => {
  assert.deepEqual(labels(''), [
    ['Artefactos', ['Informe de retención', 'Borrador: política de retención de datos']],
    ['Proyectos', ['Investigación']],
    ['Acciones', ['Abrir Modo lectura', 'Ir a Proyectos', 'Cambiar a tema claro', 'Conectar herramientas']],
  ]);
  assert.equal(labels('', 'light')[2]![1]![2], 'Cambiar a tema oscuro');
});

test('a query keeps only matching items, ignores case and accents, and always ends with the full search', () => {
  assert.deepEqual(labels('RETEN'), [['Artefactos', ['Informe de retención', 'Borrador: política de retención de datos']], ['Buscar', ['Buscar «RETEN» en todos tus artefactos']]]);
  assert.deepEqual(labels('investigacion'), [['Proyectos', ['Investigación']], ['Buscar', ['Buscar «investigacion» en todos tus artefactos']]]);
  assert.deepEqual(labels('nada'), [['Buscar', ['Buscar «nada» en todos tus artefactos']]]);
});

test('the full search goes to the read mode GET search with the trimmed query', () => {
  const search = paletteGroups(data, '  plan & co  ', 'dark').at(-1)!.items[0]!;
  assert.deepEqual(search.run, { kind: 'go', href: '/?q=plan+%26+co' });
  const long = paletteGroups(data, 'x'.repeat(300), 'dark').at(-1)!.items[0]!.run;
  assert.equal(long.kind === 'go' && new URL(long.href, 'http://panel.test').searchParams.get('q')!.length, 256, 'the query keeps the search field limit');
});

test('each item says where it goes and which key works on this page', () => {
  const items = paletteGroups(data, '', 'dark').flatMap((group) => group.items);
  assert.deepEqual(items.map((item) => [item.label, item.run, item.key ?? null]), [
    ['Informe de retención', { kind: 'go', href: '/?artifact=a' }, null],
    ['Borrador: política de retención de datos', { kind: 'go', href: '/?artifact=b' }, null],
    ['Investigación', { kind: 'go', href: '/?project=Investigaci%C3%B3n' }, null],
    ['Abrir Modo lectura', { kind: 'go', href: '/?project=Investigaci%C3%B3n' }, null],
    ['Ir a Proyectos', { kind: 'go', href: '/projects' }, null],
    ['Cambiar a tema claro', { kind: 'theme' }, 't'],
    ['Conectar herramientas', { kind: 'tools' }, null],
  ]);
  const { reader: _, ...inReadMode } = data;
  assert.equal(paletteGroups(inReadMode, '', 'dark').at(-1)!.items.some((item) => item.id === 'reader'), false, 'read mode offers no action that opens itself');
});

test('matchRange marks the original characters of an accent-insensitive match', () => {
  assert.deepEqual(matchRange('Informe de retención', 'RETENCION'), [11, 20]);
  assert.deepEqual(matchRange('Guía publicada', 'guia'), [0, 4]);
  assert.equal(matchRange('Guía publicada', 'zz'), undefined);
  assert.equal(matchRange('Guía publicada', '   '), undefined);
});
