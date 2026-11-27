import type { APIRoute } from 'astro';

/** Read mode lives at `/`. Bookmarks and links inside HTML artifacts still name `/read`, so it answers with the same query. */
export const GET: APIRoute = ({ url, redirect }) => redirect(`/${url.search}`, 301);
