import assert from 'node:assert/strict';
import test from 'node:test';
import { dateOf, figure, sortOrder } from '../packages/artifacts/src/page/sort.ts';

const sorted = (cells: string[], direction: 1 | -1 = 1) => sortOrder(cells, direction).map((index) => cells[index]);

test('a column of dates sorts by time, whatever the format', () => {
  assert.deepEqual(sorted(['15/03/2018', '01/12/2017', '30/01/2019', '09/09/2018', '02/11/2018', '28/02/2018']), ['01/12/2017', '28/02/2018', '15/03/2018', '09/09/2018', '02/11/2018', '30/01/2019'], 'day first with slashes');
  assert.deepEqual(sorted(['3 abr 2026', '5 mar 2026', '12 ene 2026', '15 dic 2025', '20 Aug 2025', '28 Feb 2026']), ['20 Aug 2025', '15 dic 2025', '12 ene 2026', '28 Feb 2026', '5 mar 2026', '3 abr 2026'], 'Spanish and English month abbreviations');
  assert.deepEqual(sorted(['5 de marzo de 2026', 'Mar 4, 2026', 'marzo 2026', 'sept. 2025']), ['sept. 2025', 'marzo 2026', 'Mar 4, 2026', '5 de marzo de 2026'], 'month names in full, after the day, or alone');
  assert.deepEqual(sorted(['Q1 2024', 'Q3 2024', 'Q1 2025', 'Q4 2023', '2024 Q2']), ['Q4 2023', 'Q1 2024', '2024 Q2', 'Q3 2024', 'Q1 2025'], 'quarters');
  assert.deepEqual(sorted(['2024-11-02', '2023-01-15', '2025-06-30', '2024-02-29T10:30', '2024-02-29']), ['2023-01-15', '2024-02-29', '2024-02-29T10:30', '2024-11-02', '2025-06-30'], 'ISO dates and times');
  assert.deepEqual(sorted(['01/12/2017', '30/01/2019', '28/02/2018'], -1), ['30/01/2019', '28/02/2018', '01/12/2017'], 'descending');
  assert.ok(Number.isNaN(dateOf('32/01/2020')) && Number.isNaN(dateOf('15/13/2020')) && Number.isNaN(dateOf('5 foo 2026')) && Number.isNaN(dateOf('Q5 2024')), 'an impossible day, month or quarter is no date');
});

test('a column of figures sorts by value in Spanish or English notation, with currency and signs', () => {
  assert.deepEqual(sorted(['120 000', '9 000', '85 000', '18 500']), ['9 000', '18 500', '85 000', '120 000']);
  assert.deepEqual(sorted(['$ 1.234,50', '$ 980,00', '$ 12.000,00', '−$ 50,00', '$ 7,25']), ['−$ 50,00', '$ 7,25', '$ 980,00', '$ 1.234,50', '$ 12.000,00']);
  assert.deepEqual(sorted(['1,234.5', '-3.25', '12', 'US$ 0.5']), ['-3.25', 'US$ 0.5', '12', '1,234.5']);
  assert.deepEqual(sorted(['+12 %', '−4,5 %', '0 %']), ['−4,5 %', '0 %', '+12 %']);
  assert.equal(figure('120.000'), 120000);
  assert.equal(figure('Q1 2024'), 1, 'digit runs across a space do not join');
});

test('a mixed or unknown column sorts as text with its numbers read as numbers, and blank cells stay last', () => {
  assert.deepEqual(sorted(['abc', '12', 'b2', 'a10', 'a9', 'Zeta']), ['12', 'a9', 'a10', 'abc', 'b2', 'Zeta']);
  assert.deepEqual(sorted(['1.2.10', '1.2.9', '1.10.0']), ['1.2.9', '1.2.10', '1.10.0'], 'versions');
  assert.deepEqual(sorted(['5 mar 2026', 'pendiente', '12 ene 2026']), ['5 mar 2026', '12 ene 2026', 'pendiente'], 'one cell that is no date makes the column text');
  assert.deepEqual(sorted(['30', '—', '4', '']), ['4', '30', '—', '']);
  assert.deepEqual(sorted(['30', '—', '4', ''], -1), ['30', '4', '—', ''], 'blank cells stay last in descending order too');
  assert.deepEqual(sorted(['b', 'a', 'B']), ['a', 'b', 'B'], 'equal cells keep their order');
});
