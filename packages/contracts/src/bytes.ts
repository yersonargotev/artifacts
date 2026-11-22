const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const sextets = new Map(Array.from(base64Alphabet, (character, value) => [character.charCodeAt(0), value]));

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function base64ByteLength(text: string): number {
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((text.length * 3) / 4) - padding);
}

/** Decodes canonical padded base64 and returns undefined for any other spelling of the same bytes. */
export function decodeBase64(text: string): Uint8Array | undefined {
  if (text.length % 4 !== 0) return undefined;
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(base64ByteLength(text));
  let pending = 0;
  let pendingBits = 0;
  let written = 0;
  for (let index = 0; index < text.length - padding; index += 1) {
    const sextet = sextets.get(text.charCodeAt(index));
    if (sextet === undefined) return undefined;
    pending = (pending << 6) | sextet;
    pendingBits += 6;
    if (pendingBits >= 8) {
      pendingBits -= 8;
      bytes[written++] = pending >> pendingBits;
      pending &= (1 << pendingBits) - 1;
    }
  }
  // Nonzero bits left over after the last byte would re-encode differently.
  return pending === 0 ? bytes : undefined;
}
