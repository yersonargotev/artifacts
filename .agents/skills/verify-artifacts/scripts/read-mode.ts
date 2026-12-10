import type { Page } from 'playwright';

export const readingList = (page: Page) => page.getByRole('region', { name: 'Lista de lectura', exact: true });

/** Waits for the reading list to show. On a phone with an artifact selected the list is a sheet, so this opens it with the dock's Lista. */
export async function showReadingList(page: Page) {
  await page.locator('#reader-list').waitFor({ state: 'attached' });
  const lista = page.locator('[data-reader-part=dock]').getByRole('button', { name: /^Lista/ });
  if (await lista.isVisible() && await lista.getAttribute('aria-expanded') === 'false') await lista.click();
  await readingList(page).waitFor();
}

/** Each row's title and the project group it sits under; only Todos los proyectos groups rows, so inside a scope the group is null. */
export const readRows = (page: Page) => readingList(page).locator('[data-reader-item]').evaluateAll((items) => items.map((item) => [item.querySelector('.reader-item-title')?.textContent ?? '', item.closest('.reader-group')?.querySelector('h2 > span:nth-of-type(2)')?.textContent ?? null] as const));

/** The reading strip's segment titles in order, and the title of the current one. */
export const readStrip = (page: Page) => page.getByRole('navigation', { name: 'Tira de lectura', exact: true }).locator('a').evaluateAll((links) => ({ titles: links.map((link) => link.getAttribute('aria-label')), current: links.find((link) => link.getAttribute('aria-current') === 'page')?.getAttribute('aria-label') ?? null }));

export const readRow = (page: Page, title: string) => readingList(page).locator('[data-reader-item]').filter({ has: page.locator(`.reader-item-title[title=${JSON.stringify(title)}]`) });

/** Opens the actions menu of the artifact that read mode shows in the top bar: its title is the menu's button. A row click swaps in a fresh copy of the menu's island, so the click waits for it to hydrate. */
export async function openArtifactMenu(page: Page, title: string) {
  const bar = page.getByRole('banner');
  await bar.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-reader-part="title"] astro-island[ssr]'));
  await bar.getByRole('heading', { level: 1 }).getByRole('button', { name: title, exact: true }).click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  return menu;
}

/** Opens the project picker in read mode's top bar and reads its choices in the order it lists them. */
export async function openProjectPicker(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: /^Proyecto: .*\. Cambiar de proyecto$/ }).click();
  const popup = page.getByRole('dialog', { name: 'Elegir proyecto', exact: true });
  await popup.waitFor();
  const choices = await popup.getByRole('option').evaluateAll((options) => options.map((option) => ({ name: option.querySelector('.project-picker-name')?.textContent ?? '', count: Number(option.querySelector('.project-picker-count')?.textContent), current: option.hasAttribute('data-current') })));
  const choose = (name: string) => popup.getByRole('option').filter({ has: page.locator('.project-picker-name').getByText(name, { exact: true }) }).click();
  return { popup, choices, choose };
}

/** Searches every artifact the way the owner does: Buscar artefactos at the top of the reading list opens the palette, whose last option is the full search. */
export async function searchArtifacts(page: Page, query: string) {
  await showReadingList(page);
  await readingList(page).getByRole('button', { name: /^Buscar artefactos/ }).click();
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos', exact: true });
  await palette.getByRole('combobox', { name: 'Buscar en la paleta', exact: true }).fill(query);
  await palette.getByRole('option', { name: `Buscar «${query}» en todos tus artefactos`, exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/' && url.searchParams.get('q') === query);
}
