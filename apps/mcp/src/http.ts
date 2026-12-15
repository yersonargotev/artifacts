import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { identityScope, scopes, type mcpConfig } from '@artifacts/config';
import { createMcpAuthorizer, type ReportError } from './identity.ts';
import type { ArtifactStore, RequestKind } from '@artifacts/artifacts';
import { ArtifactError, batchSchema, createSchema, editSchema, exportSchema, historySchema, listSchema, listSharesSchema, moveSchema, pageThemes, publishSchema, readSchema, searchSchema, shareSchema, unshareSchema, updateSchema } from '@yargote/artifacts-contracts';
import { pageComponents, pagePaints } from '@yargote/artifacts-contracts/page';
import { artifactResponse, historyResponse } from '@yargote/artifacts-contracts/workflow';

const pageComponentList = Object.entries(pageComponents).map(([name, { attributes }]) => `<${name}${Object.entries(attributes).map(([attribute, spec]) => ` ${attribute}${'required' in spec ? '' : '?'}${'values' in spec ? `=${spec.values.join('|')}` : ''}`).join('')}>`).join(', ');

const defaultTheme = pageThemes[0];
const themeList = pageThemes.map(({ name, accents, shapes, accent, shape }) => `${name}, with accent ${accents.join('|')} (default ${accent}) and shape ${shapes.join('|')} (default ${shape})`).join('; ');
const theme = `A page or Markdown takes an optional content.theme { name, accent?, shape? } that sets its look. The themes are ${themeList}. The platform derives its light and dark colors, fonts, type scale, and component shapes from the theme, with contrast it guarantees. Leave the theme out, or use the default ${defaultTheme.name}, unless the user asks for another theme, accent, or shape. An accent or shape the theme does not take fails with invalid_input and lists the valid values. html, text, and design carry their own look and reject a theme. content.direction is a legacy read format: a revision that stored one keeps rendering with it, but a write that sends direction fails with invalid_input, names theme, and writes nothing.`;

export function createMcpApp(config: ReturnType<typeof mcpConfig>, artifacts?: ArtifactStore, { reportError = () => {} }: { reportError?: ReportError } = {}) {
  const authorize = createMcpAuthorizer(config, reportError);
  const resource = new URL(config.resource);
  const metadataPath = `/.well-known/oauth-protected-resource${resource.pathname}`;
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.host !== resource.host) return new Response('Invalid host', { status: 400 });
    if (url.pathname === metadataPath || url.pathname === '/.well-known/oauth-protected-resource') return Response.json({ resource: config.resource, authorization_servers: [config.issuer], ...(config.apiResource ? { artifacts_rest_resource: config.apiResource } : {}), scopes_supported: scopes, bearer_methods_supported: ['header'] });
    if (url.pathname === '/health') return Response.json({ status: 'ok' });
    if (url.pathname !== resource.pathname) return new Response('Not found', { status: 404 });
    if (request.headers.has('origin') && request.headers.get('origin') !== resource.origin) return new Response('Origin denied', { status: 403 });
    const decision = await authorize(request, [identityScope]);
    if (decision.kind !== 'authorized') {
      const status = decision.kind === 'unavailable' ? 503 : decision.kind === 'insufficient-scope' ? 403 : 401;
      const headers: Record<string, string> = { 'cache-control': 'no-store' };
      if (status !== 503) headers['www-authenticate'] = `Bearer resource_metadata="${resource.origin}${metadataPath}", ${decision.kind === 'insufficient-scope' ? `error="insufficient_scope", scope="${decision.required.join(' ')}"` : `scope="${identityScope}"`}`;
      return Response.json({ error: decision.kind }, { status, headers });
    }
    const { principal } = decision;
    const handler = createMcpHandler(() => {
      const server = new McpServer({ name: 'artifacts', version: '0.1.0' });
      server.registerTool('whoami', {
        title: 'Current identity', description: 'Return the verified Artifacts account, session, OAuth client, and granted scopes.',
        inputSchema: z.object({}), annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      }, async () => {
        const identity = { userId: principal.userId, sessionId: principal.sessionId, clientId: principal.clientId, scopes: principal.scopes };
        return { content: [{ type: 'text', text: JSON.stringify(identity) }], structuredContent: identity };
      });
      if (artifacts) {
        const execute = async (kind: RequestKind, operation: () => Promise<Record<string, unknown>>) => {
          try {
            await artifacts.throttle(principal, kind);
            const result = await operation();
            return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
          } catch (error) {
            if (!(error instanceof ArtifactError) && !(error instanceof z.ZodError)) reportError(error);
            const result = error instanceof ArtifactError
              ? { error: error.code, message: error.message, ...error.details }
              : error instanceof z.ZodError
                ? { error: 'invalid_input', message: 'Input does not match the command schema', issues: error.issues.map(({ code, path, message }) => ({ code, path, message })) }
                : { error: 'unavailable', message: 'Artifact service unavailable' };
            return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
          }
        };
        const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
        const mutation = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
        server.registerTool('artifacts_create', {
          title: 'Create artifact', description: `Create an immutable snapshot with metadata, HTML, Markdown, text, a design, or a page, and downloadable attachments. For a page, content.text is an HTML body fragment of the page vocabulary: h1-h6, p, ul, ol, li, dl, dt, dd, blockquote, figure, figcaption, summary, section, article, header, aside, div, hr, pre, caption, thead, tbody, tfoot, tr, th and td, a href (http, https, mailto, or #fragment), inline text elements, and <img src alt> whose src is the path of an attached image, plus the components ${pageComponentList}. A code with filename, lines, highlight or diff, or a lang that names a code language, or a lang that is not a language tag, such as cobol, which shows as plain text, is a code block that the server highlights in the theme's colors when it holds only text and stands among blocks, outside p and pre with no text or inline element beside it; elsewhere, or with a human language tag such as en as its lang and none of filename, lines, highlight or diff, it is inline code. A toc is written empty and lists the page's h2 headings, a tree holds indented text lines, and the title of a card, step, event or callout is its visible heading. A chart holds <data value=NUMBER>LABEL</data> children, or for several series <series name=NAME> children that each hold them, in a line, area, stacked or scatter chart; a scatter point also takes x=NUMBER. svg paint takes ${pagePaints.join(', ')}, currentColor or none. pageComponents in @yargote/artifacts-contracts/page describes each component and attribute. Authors write no scripts. In Chrome 152 and newer the platform's own enhancement script sorts a table with a thead row, filters one with six or more body rows, copies a code block, shows a chart's value on hover or keyboard focus, switches tabs, and marks the current toc section; other browsers get the complete static page. Every element takes id, title, and lang. Saving a page rejects <style>, <script>, the style attribute, event handlers, data: URIs, and any other element or attribute, with an issue that names each one and its line and column. The platform renders a page with its own CSS, fonts, and images. ${theme} A create that omits the theme of a page or Markdown stores the default theme { "name": "${defaultTheme.name}" } in the revision. A design is a canvas of HTML boards. Its content.text is the canvas index JSON {"v":1,"boards":{PATH:{x,y,w,h,title?,page?}},"order":[PATH],"notes"?:{ID:{x,y,text,w?,page?}},"pages"?:[{id,name}]}, and a field outside this shape is rejected at every level. A design has 1 to 32 boards, at most 200 notes, and at most 32 pages. order lists each board exactly once, from back to front. Each PATH is boards/NAME.html, where NAME starts with a letter, digit, or underscore and holds only letters, digits, underscores, dots, and hyphens, and each PATH needs a file with mediaType text/html and utf8 encoding. Note ids, page ids, and page references match [A-Za-z0-9_-]{1,40} and are not __proto__. Page ids are unique, and a board or note page must be declared in pages. x and y are -1000000 to 1000000, w and h are 40 to 8000, and a title or page name is 1 to 256 characters. Limit 1 MiB decoded total and 32 files, boards included. Published HTML and boards must be self-contained. Requires artifacts:write. Retry with the same requestId and arguments. Optional project files the artifact under a project name of up to 80 characters: an existing project with the same name in any letter case is reused with its stored spelling, otherwise the project is created. Optional slug names the artifact within its project, or within the unfiled namespace without a project, for reads by { project, slug }: 1 to 160 characters of lowercase kebab-case segments separated by /, such as concepts/rag, with no .md suffix. A slug already used in that project fails with slug_conflict and the artifactId that holds it. The slug lives outside the snapshot and never changes digests, exports, or publications. A create has no previous revision, so a marker from a lean read or a file without data fails it with unresolved_elision. Optional response is lean, the default, full, or compact, as in artifacts_read.`,
          inputSchema: createSchema, annotations: mutation,
        }, async (input) => execute('write', async () => artifactResponse(await artifacts.create(principal, input), input.response)));
        server.registerTool('artifacts_read', {
          title: 'Read artifact', description: 'Read an owned artifact head or an explicit retained revision. Address it by exactly one of artifactId or slug. A slug resolves within project, matched case-insensitively, or within the unfiled artifacts when project is omitted; project is accepted only with slug. An unknown ID or a locator with no artifact fails with not_found. Optional response is lean, full, or compact. lean, the default, returns the snapshot with each data: URI above 1 KB in content and design boards replaced by the marker elided:sha256:HEX:BYTES, where HEX is the SHA-256 of the exact URI text and BYTES its UTF-8 length, and every other file as { path, mediaType, encoding, sha256, size } without data, where sha256 and size describe the decoded bytes. full returns every byte. compact returns identity, metadata summary, content size, and attachment digests without payloads.',
          inputSchema: readSchema, annotations: readOnly,
        }, async (input) => execute('read', async () => artifactResponse(await artifacts.read(principal, input), input.response)));
        server.registerTool('artifacts_update', {
          title: 'Update artifact', description: `Replace the whole snapshot. Prefer artifacts_edit to change part of the content or metadata. Read the current head, preserve untouched metadata including custom, content, and files, then send the complete next snapshot with that head as expectedRevisionId. A snapshot may be lean: a marker or a file without data takes its bytes from the expectedRevisionId revision when its SHA-256 and size match one there, so an agent can send a lean read back with only its own changes. A page or Markdown that omits content.theme keeps the look of the expectedRevisionId revision, its theme or the direction it stored; one that turns another kind into a page or Markdown gets the default theme. A theme replaces a stored direction. The themes are ${themeList}. Leave content.direction out when sending a read back: the server keeps a stored direction, and a snapshot that sends direction fails with invalid_input, names theme, and writes nothing. A marker or file that matches nothing fails the whole write with unresolved_elision, naming the marker or path, and writes nothing. Requires artifacts:write. Retry transport failures with the same requestId and arguments. A conflict stops the update and requires a deliberate new operation. Optional response is lean, the default, full, or compact, as in artifacts_read; use a full read for byte verification.`,
          inputSchema: updateSchema, annotations: mutation,
        }, async (input) => execute('write', async () => artifactResponse(await artifacts.update(principal, input), input.response)));
        server.registerTool('artifacts_edit', {
          title: 'Edit artifact', description: `Change part of an owned artifact without sending its snapshot. This is the normal way to revise content. Address it by exactly one of artifactId or slug, with project only alongside slug, and pass the current head as expectedRevisionId. edits is an ordered list of up to 100 exact replacements { old, new, all? } on content.text, with the semantics of Claude Code's Edit tool: old is nonempty text that must appear exactly once in the text at that point, or at least once when all is true, which replaces every occurrence; new must differ from old. Matching is literal, case-sensitive, and whitespace-sensitive, and each replacement sees the result of the ones before it. Replacements apply to the text a lean read shows, so old and new may carry the elided:sha256:HEX:BYTES markers copied from it; a marker left in the result keeps its bytes, and a marker that matches no data: URI in the head fails with unresolved_elision and writes nothing. Optional metadata changes title, description, or custom; a field left out keeps its value. Optional theme { name, accent?, shape? } replaces the look of a page or Markdown, including a stored direction; html, text, and design reject it. The themes are ${themeList}. Sending direction fails with invalid_input and names theme. Give at least one edit, a metadata change, or a theme. Files and the content kind never change; use artifacts_update for those. If any replacement fails, nothing is written and the error is edit_mismatch with editIndex, the 0-based position of the failing replacement, reason not_found or ambiguous, and count, the number of matches. A head other than expectedRevisionId fails with conflict and currentRevisionId. The result must still fit the snapshot limits. The new revision gets the same receipt, history, and search indexing as artifacts_update. Requires artifacts:write. Retry with the same requestId and arguments. Optional response is lean, the default, full, or compact, as in artifacts_read.`,
          inputSchema: editSchema, annotations: mutation,
        }, async (input) => execute('write', async () => artifactResponse(await artifacts.edit(principal, input), input.response)));
        server.registerTool('artifacts_batch', {
          title: 'Apply artifact batch', description: 'Apply 1 to 25 create, update, edit, and move operations as one all-or-nothing command with one receipt. Each operation has op create, with the artifacts_create snapshot, project, and slug, op update, with a complete next snapshot, op edit, with the artifacts_edit edits, metadata, and theme, or op move, with the artifacts_move project and slug. An update or an edit addresses its artifact by exactly one of artifactId or slug, with project only alongside slug. An edit applies its replacements to the head at that point in the batch, including a page that an earlier operation created or updated, and a replacement that fails stops the batch with edit_mismatch, index, and editIndex. A move addresses its artifact by exactly one of artifactId or from { project, slug }, needs project, slug, or both, keeps an absent field, and clears a null one. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. expectedRevisionId must equal the head at that point in the batch. Omit it only for a page that an earlier operation in this batch created or updated; otherwise the update fails with conflict and currentRevisionId. The first failure commits nothing and returns its error, such as conflict, slug_conflict, or not_found, with index, the 0-based position of the failing operation. A snapshot may be lean, as in artifacts_update: an update or an edit takes the bytes of its markers and files without data from the head before it, including a head written earlier in the batch, and a create has none, so a marker fails it with unresolved_elision. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result lists { index, artifactId, revisionId } for every operation, and a move reports the head it left in place. Search reflects the batch when it commits. A batch never publishes. Requires artifacts:write. Retry with the same requestId and arguments.',
          inputSchema: batchSchema, annotations: mutation,
        }, async (input) => execute('write', () => artifacts.batch(principal, input)));
        server.registerTool('artifacts_publish', {
          title: 'Publish artifact revision', description: 'Select a retained revision at a stable protected URL. Requires artifacts:publish and the current expectedPublicationVersion, or zero if unpublished. Published HTML and design boards are self-contained, and every file, boards included, downloads as an attachment. Retry with the same requestId and arguments.',
          inputSchema: publishSchema, annotations: mutation,
        }, async (input) => execute('write', () => artifacts.publish(principal, input)));
        server.registerTool('artifacts_share', {
          title: 'Share artifact', description: 'Let one person view the published revision of an owned artifact and its attachments at the publication URL. The person signs in with an Artifacts account whose verified email equals the shared address. The address is trimmed and stored in lowercase. Sharing an address that already has a share returns the existing share. Optional notify=true requests one email attempt, subject to 100 invitations per owner per UTC day. A fresh request can notify existing access at most once every 24 hours; an exact retry never sends again. A requested result is not delivery confirmation, and a crash after commit may lose the email. Optional requireNew=true atomically refuses existing access with conflict. New grants are limited to 100 per artifact and 1000 per owner. On an unpublished artifact the share takes effect when a revision is published, and publishing another revision keeps every share. Viewers never get history, export, editing, the project, or the slug. Requires artifacts:publish. Retry with the same requestId and arguments.',
          inputSchema: shareSchema, annotations: { ...mutation, openWorldHint: true },
        }, async (input) => execute('write', () => artifacts.share(principal, input)));
        server.registerTool('artifacts_unshare', {
          title: 'Revoke artifact share', description: 'Remove one share of an owned artifact by the shareId from artifacts_share or artifacts_shares_list. The person loses access on their next request, including on an open publication page. Requires artifacts:publish. Retry with the same requestId and arguments. A new requestId for a share that is already removed fails with not_found.',
          inputSchema: unshareSchema, annotations: { ...mutation, destructiveHint: true },
        }, async (input) => execute('write', () => artifacts.unshare(principal, input)));
        server.registerTool('artifacts_shares_list', {
          title: 'List artifact shares', description: 'List the email shares of an owned artifact ordered by address, each with the shareId that artifacts_unshare takes. Requires artifacts:publish.',
          inputSchema: listSharesSchema, annotations: readOnly,
        }, async (input) => execute('read', () => artifacts.listShares(principal, input)));
        server.registerTool('artifacts_export', {
          title: 'Export artifact revision', description: 'Return a deterministic provider-neutral ZIP as base64, its filename, media type, and SHA-256. Includes artifact.json, content, and every attachment from the explicit retained revision. A page also includes index.html, the page rendered as the publication serves it to Chrome, enhancement script included, and artifact.json names its rendered.designVersion.',
          inputSchema: exportSchema, annotations: readOnly,
        }, async (input) => execute('read', () => artifacts.export(principal, input)));
        server.registerTool('artifacts_list', {
          title: 'List artifacts', description: 'List owned artifacts newest first by creation time, then by artifact ID, with bounded cursor pagination. Pass the opaque nextCursor unchanged as cursor for the next page. Each item includes its project name and slug, or null. Optional project returns only artifacts in that project, matched case-insensitively.',
          inputSchema: listSchema, annotations: readOnly,
        }, async (input) => execute('read', () => artifacts.list(principal, input)));
        server.registerTool('artifacts_search', {
          title: 'Search artifacts', description: 'Search owned artifacts at their head revision. Markdown and text match by title, description, and content, HTML and pages by title, description, and visible text, and design by title and description only. The query is plain text of up to 256 characters: every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation are treated as text. Attachments and artifacts shared with you are not searched. Results are ordered by relevance, best first, then by artifactId, and each item has artifactId, project, slug, title, a snippet with matches in **bold**, and rank, where lower is more relevant. Optional project limits results to that project, matched case-insensitively. limit is 1 to 25, default 10; pass nextCursor as cursor for the next page.',
          inputSchema: searchSchema, annotations: readOnly,
        }, async (input) => execute('read', () => artifacts.search(principal, input)));
        server.registerTool('artifacts_move', {
          title: 'Move or rename artifact', description: 'Set or clear the project and the slug of an owned artifact. Give project, slug, or both. An omitted field keeps its value, null clears it, and a value sets it. A project name is reused case-insensitively with its stored spelling, or created; a project disappears when its last artifact leaves. A move to another project keeps the slug. The move fails with slug_conflict, naming the holder, when the target project already uses the target slug, and then changes nothing. Moving never creates a revision and never changes the publication. Moving to the current project and slug succeeds without change. Requires artifacts:write. Retry with the same requestId and arguments.',
          inputSchema: moveSchema, annotations: mutation,
        }, async (input) => execute('write', () => artifacts.move(principal, input)));
        server.registerTool('projects_list', {
          title: 'List projects', description: 'List the owner\'s projects with their artifact counts, ordered by name without regard to letter case. Projects exist only while they contain artifacts. Use artifacts_list with project to list a project\'s artifacts.',
          inputSchema: z.object({}), annotations: readOnly,
        }, async () => execute('read', () => artifacts.projects(principal)));
        server.registerTool('artifacts_history', {
          title: 'Read artifact history', description: 'Read retained revisions newest first with bounded beforeSequence pagination. Optional response is lean, full, or summary. lean, the default, returns each snapshot as artifacts_read does. full returns every byte. summary omits content, custom metadata, and file data from each revision.',
          inputSchema: historySchema, annotations: readOnly,
        }, async (input) => execute('read', async () => historyResponse(await artifacts.history(principal, input), input.response)));
      }
      return server;
    }, { legacy: 'stateless' });
    if (!request.body) return handler.fetch(request);
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8_388_608) {
        await reader.cancel();
        return Response.json({ error: 'request_too_large' }, { status: 413 });
      }
      chunks.push(value);
    }
    // oxlint-disable-next-line unicorn/no-invalid-fetch-options -- the `!request.body` return above means this request is never GET or HEAD, and the copy keeps its method
    return handler.fetch(new Request(request, { body: Buffer.concat(chunks) }));
  };
}
