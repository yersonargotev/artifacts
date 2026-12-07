// Unauthenticated dynamic registration accepts only redirects that keep the authorization code on the user's own device:
// an HTTP loopback listener (CLI, local MCP clients) or the mobile app's private-use scheme.
// Web clients identify themselves with an approved client metadata document instead.
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
export const mobileRedirectScheme = 'com.sparkydevs.artifacts:';

function parse(uri: unknown): URL | undefined {
  if (typeof uri !== 'string') return undefined;
  try {
    const parsed = new URL(uri);
    return parsed.username || parsed.password || parsed.hash ? undefined : parsed;
  } catch {
    return undefined;
  }
}

export function isLoopbackRedirect(uri: unknown): boolean {
  const parsed = parse(uri);
  return parsed?.protocol === 'http:' && loopbackHosts.includes(parsed.hostname);
}

export function isRegistrableRedirect(uri: unknown): boolean {
  return isLoopbackRedirect(uri) || parse(uri)?.protocol === mobileRedirectScheme;
}

// Where the consent page says the authorization code goes.
export function redirectDestination(uri: string | null): string {
  const parsed = parse(uri);
  if (!parsed) return 'un destino desconocido';
  if (isLoopbackRedirect(uri)) return `${parsed.host}, una aplicación en este equipo`;
  if (parsed.protocol === mobileRedirectScheme) return 'la app Artifacts en este dispositivo';
  return parsed.host || parsed.protocol;
}
