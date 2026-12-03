export function correction(asset: any): string | null {
  const exif = asset.exifInfo;
  if (asset.isTrashed || asset.type !== 'IMAGE' || !exif) return null;
  const make = typeof exif.make === 'string' ? exif.make.trim().toUpperCase() : '';
  const missingZone = exif.timeZone == null || (typeof exif.timeZone === 'string' && exif.timeZone.trim() === '');
  const dji = make === 'DJI' && exif.model === 'PP-041' && (missingZone || ['UTC', 'UTC+0', 'UTC+0:00', 'UTC+00:00'].includes(exif.timeZone));
  const canonOrNikon = ['CANON', 'NIKON', 'NIKON CORPORATION'].includes(make) && missingZone;
  if (!dji && !canonOrNikon) return null;
  // localDateTime is Immich's wall clock encoded with Z, not an instant to convert.
  const value = asset.localDateTime;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('Invalid localDateTime');
  return value.slice(0, -1) + '+05:30';
}

export function assetId(event: any): string | null {
  if (event?.type !== 'AssetV1' || event?.trigger !== 'AssetMetadataExtraction') return null;
  const id = event.data?.asset?.id;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid asset ID');
  return id;
}
