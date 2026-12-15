import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { validatePage } from '../packages/artifacts/src/page/index.ts';
import { vocabulary } from '../packages/artifacts/src/page/vocabulary.ts';
import { pageThemes, shapes, snapshotSchema, themeNames } from '../packages/contracts/src/index.ts';
import { pageComponents } from '../packages/contracts/src/page.ts';

const skill = await readFile(new URL('../skills/artifacts-design/SKILL.md', import.meta.url), 'utf8');
// The skill sends an agent to its chart reference only for a chart with several series, area, stacked or scatter, so the examples and errors of both are checked.
const charts = await readFile(new URL('../skills/artifacts-design/references/charts.md', import.meta.url), 'utf8');
const examples = [skill, charts].flatMap((markdown) => [...markdown.matchAll(/```html\n([\s\S]*?)```/g)].map(([, source]) => source!));
const photo = { path: 'photo.jpg', mediaType: 'image/jpeg', encoding: 'base64' as const, data: '/9j/4AAQ' };

function section(heading: string) {
  const start = skill.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, `missing section ${heading}`);
  const end = skill.indexOf('\n## ', start + 1);
  return skill.slice(start, end === -1 ? undefined : end);
}

const tableRows = (markdown: string) => markdown.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| ---')).slice(1)
  .map((line) => line.slice(2, -2).split(' | ').map((cell) => [...cell.matchAll(/`([^`]+)`/g)].map(([, code]) => code!)));

test('every page example in the design skill passes the page validator', () => {
  assert.ok(examples.length > 10);
  for (const source of examples) assert.deepEqual(validatePage(source, [photo]), [], source);
});

test('the design skill shows every page component', () => {
  const missing = Object.keys(pageComponents).filter((name) => !examples.some((source) => new RegExp(`<${name}[\\s>]`).test(source)));
  assert.deepEqual(missing, []);
});

test('the design skill lists every plain HTML element a page takes', () => {
  const write = section('Write the page');
  const listed = new Set([...write.slice(0, write.indexOf('### Components')).matchAll(/^- .*$/gm)].flatMap(([line]) => [...line.matchAll(/`([a-z0-9]+)`/g)].map(([, name]) => name!)));
  const drawing = ['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'title', 'desc'];
  const html = Object.keys(vocabulary).filter((name) => !Object.hasOwn(pageComponents, name) && !drawing.includes(name));
  assert.deepEqual(html.filter((name) => !listed.has(name)), []);
});

test('the design skill lists exactly the theme fields of the contract', () => {
  const fields: Record<string, readonly string[]> = { name: themeNames, accent: [...new Set(pageThemes.flatMap(({ accents }) => accents))], shape: shapes };
  const listed = Object.fromEntries(tableRows(section('Choose the theme')).map(([[field], values]) => [field!, [...new Set(values!)].sort()]));
  assert.deepEqual(listed, Object.fromEntries(Object.entries(fields).map(([field, values]) => [field, [...values].sort()])));
});

test('each validation error the design skill lists is what saving reports', () => {
  const rows = [...tableRows(section('Fix a rejected page')), ...tableRows(charts)];
  assert.ok(rows.length > 15);
  for (const [[source], [message]] of rows) {
    const messages = validatePage(source!, []).map((issue) => issue.message);
    assert.ok(messages.some((text) => text.includes(message!)), `${source} reports ${JSON.stringify(messages)}, not ${message}`);
  }
});

test('the page snapshots in the MCP and CLI references save as written', async () => {
  for (const path of ['../skills/artifacts/references/tool-contract.md', '../skills/artifacts-cli/references/commands.md']) {
    const reference = await readFile(new URL(path, import.meta.url), 'utf8');
    const pages = [...reference.matchAll(/```json\n([\s\S]*?)```/g)].map(([, json]) => JSON.parse(json!)).filter((value) => value.content?.kind === 'page');
    assert.equal(pages.length, 1, path);
    const snapshot = snapshotSchema.parse(pages[0]);
    assert.deepEqual(validatePage(snapshot.content.text, snapshot.files), [], path);
  }
});
