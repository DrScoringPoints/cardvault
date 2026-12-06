/**
 * A fflate-compatible unzip used in place of the real `fflate` package (see vite.config.ts).
 *
 * Why: `read-excel-file` unpacks `.xlsx` (a zip of XML) with fflate's `inflt`. On Android
 * System WebView / Chrome 83 — the target of `build:android` and minSdk 26 — `inflt` throws
 * `Error: invalid distance` (code 3) on valid deflate streams. The same chrome83-bundled
 * fflate works in modern desktop Chrome, so this is a Chrome 83 / V8 8.3 incompatibility,
 * not a bad file. Small workbooks never even reach fflate's worker path (that only kicks in
 * for entries ≥ 512KB uncompressed); they still fail, which pins the bug on `inflt` itself.
 * Larger sheets in a real collection export would also use fflate's workerized inflate, which
 * is a second risk inside a WebView.
 *
 * This module uses pako's inflate (zlib/deflate), which is well-tested on older Chromium,
 * and a small central-directory ZIP reader. `unzip` / `unzipSync` match the fflate API that
 * read-excel-file calls.
 */
import { inflateRaw } from 'pako';

export type ZipFilterFile = {
  name: string;
  size: number;
  originalSize: number;
  compression: number;
};

export type UnzipOptions = {
  filter?: (file: ZipFilterFile) => boolean;
};

const asBytes = (v: Uint8Array): Uint8Array =>
  v.byteOffset === 0 && v.byteLength === v.buffer.byteLength ? v : v.slice();

const b2 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const b4 = (d: Uint8Array, o: number) =>
  (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

const zipErr = (code: number, msg: string): Error => {
  const e = new Error(msg) as Error & { code: number };
  e.code = code;
  return e;
};

const decodeName = (bytes: Uint8Array, utf8: boolean): string => {
  if (utf8 && typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
};

/** Locate the start of the End of Central Directory record (supports a zip comment). */
export function findEocd(data: Uint8Array): number {
  const min = Math.max(0, data.length - 22 - 65535);
  for (let e = data.length - 22; e >= min; --e) {
    if (b4(data, e) === 0x06054b50) return e;
  }
  throw zipErr(13, 'invalid zip data');
}

export function unzipSync(data: Uint8Array, opts?: UnzipOptions): Record<string, Uint8Array> {
  const buf = asBytes(data);
  const eocd = findEocd(buf);
  let count = b2(buf, eocd + 8);
  let offset = b4(buf, eocd + 16);
  // Basic ZIP64 locator / EOCD64 (only used if the classic fields are marked overflowed).
  if (b4(buf, eocd - 20) === 0x07064b50) {
    const ze = b4(buf, eocd - 12);
    if (b4(buf, ze) === 0x06064b50) {
      count = b4(buf, ze + 32);
      offset = b4(buf, ze + 48);
    }
  }
  const files: Record<string, Uint8Array> = {};
  const filter = opts?.filter;
  for (let i = 0; i < count; i++) {
    if (b4(buf, offset) !== 0x02014b50) throw zipErr(13, 'invalid zip data');
    const flags = b2(buf, offset + 8);
    const method = b2(buf, offset + 10);
    let compSize = b4(buf, offset + 20);
    let uncompSize = b4(buf, offset + 24);
    const nameLen = b2(buf, offset + 28);
    const extraLen = b2(buf, offset + 30);
    const commentLen = b2(buf, offset + 32);
    const localOff = b4(buf, offset + 42);
    const name = decodeName(buf.subarray(offset + 46, offset + 46 + nameLen), (flags & 0x800) !== 0);
    // ZIP64 extra field (id 1) when sizes or offset were 0xffffffff.
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOff === 0xffffffff) {
      throw zipErr(13, 'invalid zip data');
    }
    offset += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/')) continue;
    if (filter && !filter({ name, size: compSize, originalSize: uncompSize, compression: method })) continue;
    if (b4(buf, localOff) !== 0x04034b50) throw zipErr(13, 'invalid zip data');
    const locNameLen = b2(buf, localOff + 26);
    const locExtraLen = b2(buf, localOff + 28);
    const start = localOff + 30 + locNameLen + locExtraLen;
    const comp = buf.subarray(start, start + compSize);
    let out: Uint8Array;
    if (method === 0) {
      out = comp.slice();
    } else if (method === 8) {
      try {
        out = inflateRaw(comp) as Uint8Array;
      } catch (err) {
        throw zipErr(3, err instanceof Error ? err.message : 'invalid distance');
      }
    } else {
      throw zipErr(14, 'unknown compression type ' + method);
    }
    files[name] = out;
  }
  return files;
}

export function unzip(
  data: Uint8Array,
  opts?: UnzipOptions | ((err: Error | null, files: Record<string, Uint8Array> | null) => void),
  cb?: (err: Error | null, files: Record<string, Uint8Array> | null) => void,
): void {
  const fn = typeof opts === 'function' ? opts : cb;
  const options = typeof opts === 'function' ? undefined : opts;
  if (typeof fn !== 'function') throw zipErr(7, 'no callback');
  try {
    fn(null, unzipSync(data, options));
  } catch (err) {
    fn(err instanceof Error ? err : zipErr(13, String(err)), null);
  }
}


/** fflate-compatible UTF-8 / Latin-1 decoder used after unzip to turn XML bytes into strings. */
export function strFromU8(dat: Uint8Array, latin1?: boolean): string {
  if (latin1) {
    let r = '';
    for (let i = 0; i < dat.length; i++) r += String.fromCharCode(dat[i]);
    return r;
  }
  return new TextDecoder('utf-8').decode(dat);
}
