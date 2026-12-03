import { test, expect } from 'bun:test';
import { correction, assetId } from './correction';
const photo = (zone: string | null = 'UTC') => ({ type: 'IMAGE', localDateTime: '2026-12-03T12:08:39.100Z', exifInfo: { make: 'DJI', model: 'PP-041', timeZone: zone } });
test('assign IST preserving wall clock and panorama subseconds', () => {
  expect(correction(photo())).toBe('2026-12-03T12:08:39.100+05:30');
  expect(correction(photo(null))).toBe('2026-12-03T12:08:39.100+05:30');
  expect(Date.parse(correction(photo())!)).toBe(Date.parse('2026-12-03T06:38:39.100Z'));
});
test('exclude already corrected, other offsets, other cameras, videos and trashed files', () => {
  for (const zone of ['UTC+5:30', 'Asia/Kolkata', 'UTC+6:30']) expect(correction(photo(zone))).toBeNull();
  expect(correction({ ...photo(), type: 'VIDEO' })).toBeNull();
  expect(correction({ ...photo(), isTrashed: true })).toBeNull();
  expect(correction({ ...photo(), exifInfo: { make: 'Apple', model: 'iPhone' } })).toBeNull();
});
test('reject ambiguous timestamp formats', () => {
  for (const localDateTime of [null, 'yesterday', '2026-12-03T12:08:39+05:30']) expect(() => correction({ ...photo(), localDateTime })).toThrow();
});
test('Canon and Nikon missing timezone receive IST without changing the capture clock', () => {
  for (const make of ['Canon', 'CANON', 'Nikon', 'NIKON CORPORATION', ' Nikon Corporation ']) {
    for (const timeZone of [null, undefined, '', ' ']) {
      expect(correction({ ...photo(), exifInfo: { make, model: 'camera', timeZone } })).toBe('2026-12-03T12:08:39.100+05:30');
    }
    for (const timeZone of ['UTC', 'UTC+0:00', 'UTC+5:30', 'Asia/Kolkata', 'UTC+6:30']) {
      expect(correction({ ...photo(), exifInfo: { make, model: 'camera', timeZone } })).toBeNull();
    }
  }
});
test('expanded rule still excludes unknown cameras, videos, trash and other DJI models', () => {
  for (const make of ['Sony', 'Apple', '', undefined]) expect(correction({ ...photo(), exifInfo: { make, timeZone: null } })).toBeNull();
  for (const make of ['Canon', 'NIKON CORPORATION']) {
    const a = { ...photo(), exifInfo: { make, timeZone: null } };
    expect(correction({ ...a, type: 'VIDEO' })).toBeNull();
    expect(correction({ ...a, isTrashed: true })).toBeNull();
  }
  expect(correction({ ...photo(), exifInfo: { make: 'DJI', model: 'other', timeZone: null } })).toBeNull();
});
test('accept verified Immich envelope, ignore other triggers and reject invalid IDs', () => {
  const id = 'b6236b35-32ab-4f04-b883-5868d24072ba';
  expect(assetId({ type: 'AssetV1', trigger: 'AssetMetadataExtraction', data: { asset: { id } } })).toBe(id);
  expect(assetId({ type: 'AssetV1', trigger: 'AssetCreate' })).toBeNull();
  expect(() => assetId({ type: 'AssetV1', trigger: 'AssetMetadataExtraction', data: { asset: { id: '../users' } } })).toThrow();
});
