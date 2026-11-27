import type { APIRoute } from 'astro';

/** Read mode's project picker replaced the Proyectos page. Bookmarks still name `/projects`, so it answers with the same query. */
export const GET: APIRoute = ({ url, redirect }) => redirect(`/${url.search}`, 301);
