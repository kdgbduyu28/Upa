import { describe, expect, it } from 'vitest';
import { cleanPhoto } from './photo';

const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const clean = (...parts: number[][]) => {
  const r = cleanPhoto(Uint8Array.from(parts.flat()).buffer);
  return { ...r, bytes: [...new Uint8Array(r.bytes)] };
};
const has = (bytes: number[], s: string) => String.fromCharCode(...bytes).includes(s);

describe('JPEG', () => {
  const segment = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
  const start = [0xff, 0xd8];
  const end = [0xff, 0xd9];
  const jfif = segment(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const icc = segment(0xe2, [...text('ICC_PROFILE\0'), 1, 1, 7, 7]);
  const table = segment(0xdb, [0, 1, 2, 3]);
  // A stuffed FF 00 and a restart marker are part of the picture.
  const scan = [...segment(0xda, [1, 1, 0]), 10, 0xff, 0, 20, 0xff, 0xd0, 30];
  const exif = (turn: number, little = false) => {
    const n = (v: number, size: number) => {
      const big = Array.from({ length: size }, (_, i) => (v >> (8 * (size - 1 - i))) & 255);
      return little ? big.reverse() : big;
    };
    return segment(0xe1, [
      ...text('Exif\0\0'), ...text(little ? 'II' : 'MM'), ...n(42, 2), ...n(8, 4), ...n(2, 2),
      ...n(0x010f, 2), ...n(2, 2), ...n(4, 4), ...text('Cam\0'),
      ...n(0x0112, 2), ...n(3, 2), ...n(1, 4), ...n(turn, 2), 0, 0,
      ...n(0, 4), ...text('GPS 14.5547 121.0244'),
    ]);
  };

  it('loses location, notes and appended pictures, and keeps the picture and its colours', () => {
    const r = clean(
      start, jfif, exif(1), segment(0xe1, text('http://ns.adobe.com/xap/1.0/\0GPS')), icc, segment(0xe2, text('MPF\0GPS')),
      segment(0xed, text('Photoshop GPS')), segment(0xfe, text('GPS')), table, scan, table, scan, end, start, exif(1), end,
    );
    expect(r.bytes).toEqual([start, jfif, icc, table, scan, table, scan, end].flat());
    expect([r.type, r.ext]).toEqual(['image/jpeg', 'jpg']);
  });

  it.each([true, false])('stays the right way up (little-endian: %s)', (little) => {
    const once = clean(start, exif(6, little), table, scan, end);
    expect(has(once.bytes, 'GPS')).toBe(false);
    expect(has(once.bytes, 'Cam')).toBe(false);
    expect(once.bytes.slice(2, 12)).toEqual([0xff, 0xe1, 0, 34, ...text('Exif\0\0')]);
    // The small Exif it writes reads back as the same turn.
    expect(clean(once.bytes).bytes).toEqual(once.bytes);
    expect(once.bytes[2 + 10 + 10 + 9]).toBe(6);
  });

  it('is refused when cut short', () => {
    expect(() => clean(start, exif(1), table, scan)).toThrow(/damaged/);
    expect(() => clean(start, exif(1).slice(0, 20))).toThrow(/damaged/);
  });
});

it('PNG loses text and Exif', () => {
  const chunk = (name: string, data: number[]) => [0, 0, 0, data.length, ...text(name), ...data, 9, 9, 9, 9];
  const signature = [0x89, ...text('PNG\r\n\x1a\n')];
  const r = clean(signature, chunk('IHDR', [1, 2]), chunk('eXIf', text('GPS')), chunk('iTXt', text('GPS')), chunk('IDAT', [3]), chunk('IEND', []), text('GPS'));
  expect(r.bytes).toEqual([signature, chunk('IHDR', [1, 2]), chunk('IDAT', [3]), chunk('IEND', [])].flat());
  expect(r.type).toBe('image/png');
});

it('WebP loses Exif and XMP, and no longer says it has them', () => {
  const chunk = (name: string, data: number[]) => [...text(name), data.length, 0, 0, 0, ...data, ...(data.length % 2 ? [0] : [])];
  const file = (...chunks: number[][]) => {
    const body = [...text('WEBP'), ...chunks.flat()];
    return [...text('RIFF'), body.length, 0, 0, 0, ...body];
  };
  const header = (flags: number) => chunk('VP8X', [flags, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
  const picture = chunk('VP8 ', [1, 2, 3]);
  const r = clean(file(header(0x2c), picture, chunk('EXIF', text('GPS')), chunk('XMP ', text('GPS'))));
  expect(r.bytes).toEqual(file(header(0x20), picture));
  expect(r.type).toBe('image/webp');
});

it('refuses anything else', () => {
  expect(() => clean(text('GIF89a'))).toThrow(/JPEG, PNG or WebP/);
  expect(() => clean([])).toThrow(/JPEG, PNG or WebP/);
});
