import { Buffer } from 'buffer';

declare global {
  var Buffer: typeof import('buffer').Buffer;
}

// @yargote/artifacts-contracts calls Node's Buffer to validate and decode base64 files. Hermes has none.
globalThis.Buffer ??= Buffer;
