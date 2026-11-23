import type { APIRoute } from 'astro';
import { getRuntime } from '../../../../runtime.ts';
import { artifactErrorResponse, previewReadSchema, publicationServiceAuthorized } from '../../../../publication.ts';

export const POST: APIRoute = async ({ request }) => {
  if (!publicationServiceAuthorized(request, process.env.PUBLICATION_SERVICE_SECRET)) return new Response('Access denied', { status: 403, headers: { 'cache-control': 'private, no-store' } });
  try {
    const { viewer } = previewReadSchema.parse(await request.json());
    return Response.json(await (await getRuntime()).artifacts.readPreview(viewer));
  } catch (error) { return artifactErrorResponse(error); }
};
