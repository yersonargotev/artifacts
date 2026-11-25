import { HttpError } from '@yargote/artifacts-client';
import { nameOf } from './account.ts';
import { cachedOf } from './screen.ts';
import { accessToken, provider } from './session.ts';
import { useRead } from './use-read.ts';

async function accountName(): Promise<string | null> {
  const { discovery } = await provider();
  if (!discovery.userInfoEndpoint) return null;
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch(discovery.userInfoEndpoint, { headers: { authorization: `Bearer ${token}` } });
  } catch (error) {
    throw new HttpError(0, 'network_error', 'The sign-in server could not be reached', {}, { cause: error });
  }
  if (!response.ok) throw new HttpError(response.status, 'invalid_response', `Userinfo failed with HTTP ${response.status}`);
  return nameOf(await response.json()) ?? null;
}

/** The signed-in user's name, last seen or fresh; undefined until one is known. */
export function useAccountName(): string | undefined {
  const { screen } = useRead(['account'], accountName);
  return cachedOf(screen)?.data ?? undefined;
}
