import type { APIRoute } from 'astro';
import { renderPage } from '@artifacts/artifacts/page';
import { specimens } from '@artifacts/artifacts/page/specimen';
import { markdownPolicy, markdownPreviewSandbox } from '../../publication/src/document.ts';

const themes = ['light', 'dark'] as const;
const html = (body: string, headers: Record<string, string> = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers } });

function index() {
  const frames = specimens.map(({ name }) => `<section><h2>${name}</h2><div class="themes">${themes.map((theme) => {
    const path = `/specimen/${encodeURIComponent(name)}/${theme}`;
    return `<figure><figcaption><a href="${path}">${theme}</a></figcaption><iframe title="${name} ${theme}" sandbox="${markdownPreviewSandbox}" src="${path}"></iframe></figure>`;
  }).join('')}</div></section>`).join('');
  return html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Muestrario de páginas</title><style>body{margin:0;padding:24px;font:15px/1.5 system-ui,sans-serif;background:#e6e9ef;color:#4c4f69}h1{margin:0 0 4px}section{margin-top:24px}.themes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(560px,100%),1fr));gap:16px}figure{margin:0}iframe{display:block;width:100%;height:85vh;border:1px solid #ccd0da;border-radius:8px;background:#fff}</style></head><body><h1>Muestrario de páginas</h1><p>Cada componente en cada tema, el de por defecto primero, y en cada dirección heredada, en claro y en oscuro. Abre una muestra para verla a pantalla completa.</p>${frames}</body></html>`);
}

/** The specimen page of `pnpm dev`: every page component in each theme and each legacy direction, light and dark, rendered as the panel and the publication serve a page. */
export function specimenResponse(path: string) {
  if (!path) return index();
  const [name, theme, ...rest] = path.split('/');
  const found = specimens.find((candidate) => candidate.name === decodeURIComponent(name ?? ''));
  if (!found || rest.length || !themes.includes(theme as typeof themes[number])) return new Response('No existe esa muestra.', { status: 404 });
  return html(renderPage(found.snapshot, { theme: theme as typeof themes[number] }), { 'content-security-policy': markdownPolicy });
}

export const GET: APIRoute = ({ params }) => specimenResponse(params.path ?? '');
