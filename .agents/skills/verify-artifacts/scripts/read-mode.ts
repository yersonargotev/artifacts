import type { Page } from 'playwright';

export const readingList = (page: Page) => page.getByRole('region', { name: 'Lista de lectura', exact: true });

/** Each row's title and the project group it sits under; only Todos los proyectos groups rows, so inside a scope the group is null. */
export const readRows = (page: Page) => readingList(page).locator('[data-reader-item]').evaluateAll((items) => items.map((item) => [item.querySelector('.reader-item-title')?.textContent ?? '', item.closest('.reader-group')?.querySelector('h2 > span:nth-of-type(2)')?.textContent ?? null] as const));

export const readRow = (page: Page, title: string) => readingList(page).locator('[data-reader-item]').filter({ has: page.locator(`.reader-item-title[title=${JSON.stringify(title)}]`) });

/** Opens read mode's project picker and reads its choices in the order it lists them. */
export async function openProjectPicker(page: Page) {
  await readingList(page).getByRole('button', { name: /^Proyecto: .*\. Cambiar de proyecto$/ }).click();
  const popup = page.getByRole('dialog', { name: 'Elegir proyecto', exact: true });
  await popup.waitFor();
  const choices = await popup.getByRole('option').evaluateAll((options) => options.map((option) => ({ name: option.querySelector('.project-picker-name')?.textContent ?? '', count: Number(option.querySelector('.project-picker-count')?.textContent), current: option.hasAttribute('data-current') })));
  const choose = (name: string) => popup.getByRole('option').filter({ has: page.locator('.project-picker-name').getByText(name, { exact: true }) }).click();
  return { popup, choices, choose };
}
