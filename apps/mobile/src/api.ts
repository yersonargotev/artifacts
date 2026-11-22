import { fetch as expoFetch } from 'expo/fetch';
import { createArtifactHttpClient } from '@yargote/artifacts-client';
import { accessToken, resource } from './session.ts';

// React Native's global fetch has no streaming body, and the client reads bounded bytes from response.body. expo/fetch provides it.
const fetcher: typeof globalThis.fetch = (input, init) => expoFetch(String(input instanceof Request ? input.url : input), init ?? undefined);

export const artifacts = createArtifactHttpClient({ resource, accessToken, fetch: fetcher });
