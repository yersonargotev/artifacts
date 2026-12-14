import { sha256 as sha256Bytes } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { utf8Bytes } from './bytes.ts';

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
    return item;
  });
}

export function sha256Hex(value: string | Uint8Array): string {
  return bytesToHex(sha256Bytes(typeof value === 'string' ? utf8Bytes(value) : value));
}

export async function sha256(value: string | Uint8Array): Promise<string> {
  return sha256Hex(value);
}
