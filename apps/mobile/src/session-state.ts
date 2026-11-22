export type Session = { kind: 'checking' } | { kind: 'signed-in' } | { kind: 'signed-out'; notice?: string };

export class SessionEnded extends Error {
  readonly notice: string | undefined;

  constructor(notice?: string) {
    super(notice ?? 'Not signed in');
    this.name = 'SessionEnded';
    this.notice = notice;
  }
}

export const notices = {
  expired: 'Tu sesión terminó. Inicia sesión de nuevo.',
  refused: 'Artifacts es solo por invitación y esta dirección no tiene acceso. Pide a quien te invitó que comparta un artefacto con ella.',
  incomplete: 'No se completó el inicio de sesión. Artifacts es solo por invitación: si no te llegó el código, tu dirección no tiene acceso.',
  unreachable: 'No se pudo conectar con Artifacts. Revisa tu conexión e inténtalo de nuevo.',
  failed: 'No se pudo iniciar sesión. Inténtalo de nuevo.',
};

export type SignInFailure =
  | { kind: 'dismissed' }
  | { kind: 'unreachable' }
  | { kind: 'refused'; code: string; description?: string };

// The authorization server refuses an address that lost admission with invalid_grant and this description, at the code exchange and at refresh.
const accessDisabled = 'Account access is disabled';

export function signInNotice(failure: SignInFailure): string {
  if (failure.kind === 'dismissed') return notices.incomplete;
  if (failure.kind === 'unreachable') return notices.unreachable;
  if (failure.code === 'access_denied' || failure.description === accessDisabled) return notices.refused;
  return notices.failed;
}

export function refreshNotice(failure: { code: string; description?: string }): string {
  return failure.description === accessDisabled ? notices.refused : notices.expired;
}
