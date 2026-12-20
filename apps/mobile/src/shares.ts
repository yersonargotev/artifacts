import type { ArtifactHttpClient, Share, ShareInput, UnshareInput } from '@yargote/artifacts-client';
import { shareSchema, type Notification } from '@yargote/artifacts-contracts';
import { failure } from './screen.ts';

export type ShareIntent = { kind: 'share'; requestId: string; email: string; notify: boolean };
export type UnshareIntent = { kind: 'unshare'; requestId: string; share: Share };
export type Intent = ShareIntent | UnshareIntent;

export type SendError =
  | { kind: 'offline' }
  | { kind: 'signed-out'; notice?: string }
  | { kind: 'exists' }
  | { kind: 'share-limit'; scope: 'artifact' | 'owner' }
  | { kind: 'request-conflict' }
  | { kind: 'rejected'; message: string };

// Each intent keeps its request ID until it is done, so a retried tap replays the stored result instead of applying twice.
// An intent whose outcome the app does not know stays in `unsettled` through other taps, an invalid address or a cancelled removal; a failed write holds its own intent and lists only the others.
export type ShareWrite = (
  | { kind: 'idle' }
  | { kind: 'confirming'; intent: UnshareIntent }
  | { kind: 'sending'; intent: Intent }
  | { kind: 'done'; intent: Intent; notification?: Notification }
  | { kind: 'failed'; error: { kind: 'invalid-email' } }
  | { kind: 'failed'; intent: Intent; error: SendError }
) & { unsettled?: readonly Intent[] };

// requestId is a fresh ID the reducer uses only when the tap starts a new intent.
export type ShareWriteEvent =
  | { kind: 'share'; email: string; notify: boolean; requestId: string }
  | { kind: 'ask'; share: Share; requestId: string }
  | { kind: 'cancel' }
  | { kind: 'confirm' }
  | { kind: 'sent'; notification?: Notification }
  | { kind: 'refused'; error: SendError };

// A lost answer or a server failure may hide a write the server applied; a refusal the server explained applied nothing.
const unknownOutcome = (error: SendError) => error.kind === 'offline' || error.kind === 'rejected';
const other = (intents: readonly Intent[], intent: Intent) => intents.filter((kept) => kept.requestId !== intent.requestId);

function unsettledOf(write: ShareWrite): readonly Intent[] {
  const kept = write.unsettled ?? [];
  return write.kind === 'failed' && 'intent' in write && unknownOutcome(write.error) ? [...other(kept, write.intent), write.intent] : kept;
}

const withUnsettled = <T extends ShareWrite>(write: T, unsettled: readonly Intent[]): ShareWrite => (unsettled.length ? { ...write, unsettled } : write);

export function next(write: ShareWrite, event: ShareWriteEvent): ShareWrite {
  const unsettled = unsettledOf(write);
  switch (event.kind) {
    case 'share': {
      if (busy(write)) return write;
      const email = shareSchema.shape.email.safeParse(event.email);
      if (!email.success) return withUnsettled({ kind: 'failed', error: { kind: 'invalid-email' } }, unsettled);
      const retried = unsettled.find((intent) => intent.kind === 'share' && intent.email === email.data && intent.notify === event.notify);
      const intent: Intent = { kind: 'share', requestId: retried?.requestId ?? event.requestId, email: email.data, notify: event.notify };
      return withUnsettled({ kind: 'sending', intent }, other(unsettled, intent));
    }
    case 'ask': {
      if (busy(write)) return write;
      const retried = unsettled.find((intent) => intent.kind === 'unshare' && intent.share.shareId === event.share.shareId);
      return withUnsettled({ kind: 'confirming', intent: { kind: 'unshare', requestId: retried?.requestId ?? event.requestId, share: event.share } }, unsettled);
    }
    case 'cancel': return write.kind === 'confirming' ? withUnsettled({ kind: 'idle' }, unsettled) : write;
    case 'confirm': return write.kind === 'confirming' ? withUnsettled({ kind: 'sending', intent: write.intent }, other(unsettled, write.intent)) : write;
    case 'sent':
      if (write.kind !== 'sending') return write;
      return withUnsettled(event.notification ? { kind: 'done', intent: write.intent, notification: event.notification } : { kind: 'done', intent: write.intent }, unsettled);
    case 'refused': return write.kind === 'sending' ? withUnsettled({ kind: 'failed', intent: write.intent, error: event.error }, unsettled) : write;
  }
}

// requireNew makes an address that already has access a visible refusal instead of a silent success that could send a second invitation.
const shareCommand = (artifactId: string, intent: ShareIntent): ShareInput => ({ requestId: intent.requestId, artifactId, email: intent.email, notify: intent.notify, requireNew: true });
const unshareCommand = (artifactId: string, intent: UnshareIntent): UnshareInput => ({ requestId: intent.requestId, artifactId, shareId: intent.share.shareId });

export type Settled = Extract<ShareWriteEvent, { kind: 'sent' | 'refused' }>;

export async function send(client: Pick<ArtifactHttpClient, 'share' | 'unshare'>, artifactId: string, intent: Intent): Promise<Settled> {
  try {
    if (intent.kind === 'unshare') {
      await client.unshare(unshareCommand(artifactId, intent));
      return { kind: 'sent' };
    }
    const { notification } = await client.share(shareCommand(artifactId, intent));
    return notification ? { kind: 'sent', notification } : { kind: 'sent' };
  } catch (error) {
    return settle(intent, error);
  }
}

export function settle(intent: Intent, error: unknown): Settled {
  const read = failure(error);
  if (read.kind === 'unreachable') return { kind: 'refused', error: { kind: 'offline' } };
  if (read.kind === 'unauthorized') return { kind: 'refused', error: read.notice === undefined ? { kind: 'signed-out' } : { kind: 'signed-out', notice: read.notice } };
  const { code, details, message } = read.error;
  // The detail proved the owner holds the artifact, so a missing share means another device already removed it.
  if (intent.kind === 'unshare' && code === 'not_found') return { kind: 'sent' };
  if (code === 'request_conflict') return { kind: 'refused', error: { kind: 'request-conflict' } };
  if (code === 'conflict' && details.reason === 'share_exists') return { kind: 'refused', error: { kind: 'exists' } };
  if (code === 'conflict' && details.reason === 'share_limit' && (details.scope === 'artifact' || details.scope === 'owner')) return { kind: 'refused', error: { kind: 'share-limit', scope: details.scope } };
  return { kind: 'refused', error: { kind: 'rejected', message } };
}

export type Message = { tone: 'status' | 'alert'; text: string };

const notificationText: Record<'requested' | 'disabled' | 'rate_limited', string> = {
  requested: 'Aviso por correo solicitado.',
  disabled: 'Los avisos por correo no están habilitados.',
  rate_limited: 'Alcanzaste el límite diario de avisos. Podrás solicitar otro a partir de las 00:00 UTC.',
};

const target = (intent: Intent) => (intent.kind === 'share' ? intent.email : intent.share.value);

export function message(write: ShareWrite): Message | undefined {
  if (write.kind === 'done') {
    if (write.intent.kind === 'unshare') return { tone: 'status', text: `Quitaste el acceso a ${write.intent.share.value}.` };
    const notice = write.notification && notificationText[write.notification.status === 'requested' ? 'requested' : write.notification.reason];
    return { tone: 'status', text: `Acceso concedido a ${write.intent.email}.${notice ? ` ${notice}` : ''}` };
  }
  if (write.kind !== 'failed') return undefined;
  if (!('intent' in write)) return { tone: 'alert', text: 'Escribe un correo electrónico válido.' };
  const action = write.intent.kind === 'share' ? 'dar acceso' : 'quitar el acceso';
  switch (write.error.kind) {
    case 'offline': return { tone: 'alert', text: `Sin conexión. No se pudo ${action} a ${target(write.intent)} y nada cambió. Conéctate e inténtalo de nuevo.` };
    case 'signed-out': return undefined;
    case 'exists': return { tone: 'alert', text: `${target(write.intent)} ya tiene acceso.` };
    case 'share-limit': return { tone: 'alert', text: `${write.error.scope === 'artifact' ? 'Este artefacto alcanzó el límite de 100 personas con acceso.' : 'Alcanzaste el límite de 1000 accesos compartidos en tu cuenta.'} Quita un acceso antes de añadir otro.` };
    case 'request-conflict': return { tone: 'alert', text: 'Esta solicitud ya se usó para otro cambio. Revisa el acceso actual antes de intentarlo de nuevo.' };
    case 'rejected': return { tone: 'alert', text: `No se pudo ${action}: ${write.error.message}` };
  }
}

export const busy = (write: ShareWrite) => write.kind === 'sending' || write.kind === 'confirming';
