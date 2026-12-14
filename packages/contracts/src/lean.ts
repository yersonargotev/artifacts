import { z } from 'zod';
import { decodeBase64, utf8Bytes } from './bytes.ts';
import { sha256Hex } from './serialization.ts';

export const elisionThreshold = 1024;

const markerPattern = () => /elided:sha256:([a-f0-9]{64}):(0|[1-9]\d{0,7})/g;
// A data: URI ends at whitespace, a quote, a bracket, or a backslash, which is where HTML attributes, CSS url() and Markdown links end it.
const dataUriPattern = () => /(?<![\w-])data:[^\s"'()<>\\`]+/g;

export type Marker = { marker: string; sha256: string; size: number };

export function formatMarker(sha256: string, size: number): string {
  return `elided:sha256:${sha256}:${size}`;
}

export function parseMarkers(text: string): Marker[] {
  return [...text.matchAll(markerPattern())].map(([marker, sha256, size]) => ({ marker, sha256: sha256!, size: Number(size) }));
}

export function hasMarkers(text: string): boolean {
  return markerPattern().test(text);
}

export function replaceMarkers(text: string, resolve: (marker: Marker) => string): string {
  return text.replace(markerPattern(), (marker, sha256: string, size: string) => resolve({ marker, sha256, size: Number(size) }));
}

export function dataUris(text: string): string[] {
  return [...text.matchAll(dataUriPattern())].map(([uri]) => uri);
}

export function elideDataUris(text: string): string {
  return text.replace(dataUriPattern(), (uri) => {
    const size = utf8Bytes(uri).length;
    return size > elisionThreshold ? formatMarker(sha256Hex(uri), size) : uri;
  });
}

export function restoredTextBytes(text: string): number {
  return parseMarkers(text).reduce((total, { marker, size }) => total - marker.length + size, utf8Bytes(text).length);
}

const fileIdentity = {
  // oxlint-disable-next-line no-control-regex -- rejecting control characters is the point of this pattern
  path: z.string().min(1).max(240).refine((path) => path === path.normalize('NFC') && !/[:\\%\x00-\x1f\x7f]/.test(path) && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'), 'Use a normalized relative file path'),
  mediaType: z.string().max(128).regex(/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/),
  encoding: z.enum(['utf8', 'base64']),
};

export const fileSchema = z.strictObject({
  ...fileIdentity,
  data: z.string().max(1_398_104).refine((data) => data.isWellFormed(), 'File text must contain well-formed Unicode'),
}).superRefine((file, context) => {
  if (file.encoding === 'base64' && decodeBase64(file.data) === undefined) context.addIssue({ code: 'custom', path: ['data'], message: 'Use canonical padded base64' });
});

export const elidedFileSchema = z.strictObject({
  ...fileIdentity,
  sha256: z.string().regex(/^[a-f0-9]{64}$/, 'Use the lowercase hex SHA-256 of the decoded file bytes'),
  size: z.number().int().nonnegative().max(1_048_576),
}).meta({ description: 'A file without data, whose bytes a write takes from the previous revision by the SHA-256 and size of its decoded bytes' });

export const snapshotFileSchema = z.union([fileSchema, elidedFileSchema]);
export type ElidedFile = z.infer<typeof elidedFileSchema>;
export type SnapshotFile = z.infer<typeof snapshotFileSchema>;
