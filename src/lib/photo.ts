// Phones write where a photo was taken into the file itself, and the photo bucket
// is public: a photo taken at a stay would give away the spot the database hides.
// So a photo is copied part by part, keeping only what is needed to draw it.
// Kept free of React and the DOM, so it works on phones too and can be tested.

export type CleanPhoto = { bytes: ArrayBuffer; type: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' };

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** How a camera was held (1 to 8), from the data of an Exif segment. 1, upright, if it doesn't say. */
function orientation(exif: Uint8Array): number {
  const v = new DataView(exif.buffer, exif.byteOffset + 6, exif.length - 6); // after "Exif\0\0"
  try {
    const little = v.getUint16(0) === 0x4949;
    const dir = v.getUint32(4, little);
    for (let i = 0; i < v.getUint16(dir, little); i++) {
      const entry = dir + 2 + i * 12;
      if (v.getUint16(entry, little) !== 0x0112) continue;
      const o = v.getUint16(entry + 8, little);
      return o >= 1 && o <= 8 ? o : 1;
    }
  } catch {
    // Cut short or damaged.
  }
  return 1;
}

/** An Exif segment that says how the photo is turned and nothing else. */
const turned = (o: number) => Uint8Array.from([
  0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, // marker, length, "Exif\0\0"
  0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, // big-endian TIFF with one entry
  0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0,
]);

function cleanJpeg(b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = [b.subarray(0, 2)];
  let turn = 1;
  let at = 2;
  while (at < b.length) {
    if (b[at] !== 0xff) throw new Error('damaged');
    const marker = b[at + 1];
    if (marker === 0xff) { // padding
      at++;
      continue;
    }
    if (marker === 0xd9) {
      // The end. Phones can append more pictures after it, each with its own Exif.
      out.push(b.subarray(at, at + 2));
      if (turn !== 1) out.splice(1, 0, turned(turn));
      return join(out);
    }
    const end = at + 2 + b[at + 2] * 256 + b[at + 3];
    if (!(end >= at + 4 && end <= b.length)) throw new Error('damaged');
    const data = at + 4;
    // Of the application segments only colour information is needed: JFIF, an ICC profile, Adobe's.
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const keep = isApp
      ? (marker === 0xe0 && ascii(b, data, 5) === 'JFIF\0') || (marker === 0xe2 && ascii(b, data, 12) === 'ICC_PROFILE\0') || (marker === 0xee && ascii(b, data, 5) === 'Adobe')
      : marker !== 0xfe; // a comment
    if (marker === 0xe1 && ascii(b, data, 6) === 'Exif\0\0') turn = orientation(b.subarray(data, end));
    let next = end;
    if (marker === 0xda) {
      // The picture itself, up to the next marker that is not part of it.
      while (next < b.length && !(b[next] === 0xff && b[next + 1] !== 0 && !(b[next + 1] >= 0xd0 && b[next + 1] <= 0xd7))) next++;
    }
    if (keep) out.push(b.subarray(at, next));
    at = next;
  }
  throw new Error('damaged');
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);

function cleanPng(b: Uint8Array): Uint8Array<ArrayBuffer> {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const out = [b.subarray(0, 8)];
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + v.getUint32(at);
    if (end > b.length) break;
    const name = ascii(b, at + 4, 4);
    if (PNG_KEEP.has(name)) out.push(b.subarray(at, end));
    if (name === 'IEND') return join(out);
    at = end;
  }
  throw new Error('damaged');
}

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

function cleanWebp(b: Uint8Array): Uint8Array<ArrayBuffer> {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const size = Math.min(b.length, 8 + v.getUint32(4, true));
  const out = [b.subarray(0, 12)];
  let drawn = false;
  for (let at = 12; at + 8 <= size;) {
    const length = v.getUint32(at + 4, true);
    const end = at + 8 + length + (length % 2);
    if (at + 8 + length > size) throw new Error('damaged');
    const name = ascii(b, at, 4);
    if (WEBP_KEEP.has(name)) {
      const chunk = b.slice(at, end);
      if (name === 'VP8X') chunk[8] &= ~0x0c; // no longer has Exif or XMP
      if (name === 'VP8 ' || name === 'VP8L' || name === 'ANMF') drawn = true;
      out.push(chunk);
    }
    at = end;
  }
  if (!drawn) throw new Error('damaged');
  const clean = join(out);
  new DataView(clean.buffer).setUint32(4, clean.length - 8, true);
  return clean;
}

/**
 * The same photo without its location, camera, date and other notes. What a file
 * is comes from its contents, not its name. Refuses one it can't read, rather than
 * let it through uncleaned.
 */
export function cleanPhoto(file: ArrayBuffer): CleanPhoto {
  const b = new Uint8Array(file);
  try {
    if (b[0] === 0xff && b[1] === 0xd8) return { bytes: cleanJpeg(b).buffer, type: 'image/jpeg', ext: 'jpg' };
    if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return { bytes: cleanPng(b).buffer, type: 'image/png', ext: 'png' };
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { bytes: cleanWebp(b).buffer, type: 'image/webp', ext: 'webp' };
  } catch {
    throw new Error('This photo looks damaged. Try another one.');
  }
  throw new Error('Use a JPEG, PNG or WebP photo.');
}
