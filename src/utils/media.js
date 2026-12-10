/**
 * Extract Google Drive file ID from any common Drive sharing URL:
 *  - https://drive.google.com/file/d/<ID>/view?usp=sharing
 *  - https://drive.google.com/file/d/<ID>/preview
 *  - https://drive.google.com/open?id=<ID>
 *  - https://drive.google.com/uc?export=download&id=<ID>
 *  - https://drive.usercontent.google.com/download?id=<ID>&export=download
 */
export function extractGoogleDriveId(url) {
  const s = String(url || '').trim();
  if (!s || !/drive\.(?:google|usercontent\.google)\.com/i.test(s)) return null;

  const byPath = s.match(/\/file\/d\/([a-zA-Z0-9_-]{10,80})/);
  if (byPath?.[1]) return byPath[1];

  try {
    const parsed = new URL(s);
    const id = parsed.searchParams.get('id');
    if (id && /^[a-zA-Z0-9_-]{10,80}$/.test(id)) return id;
  } catch {
    // ignore malformed URL
  }
  return null;
}

export function isGoogleDriveUrl(url) {
  return Boolean(extractGoogleDriveId(url));
}

/**
 * Convert a Google Drive share link to our same-origin HTTP Range streaming proxy
 * so HTML5 <audio> plays reliably with seeking, volume, speed, and zero CORS issues.
 */
export function resolveAudioPlaybackUrl(url) {
  const id = extractGoogleDriveId(url);
  if (id) return `/api/media/gdrive/${id}`;
  return String(url || '').trim();
}

/**
 * Convert a Google Drive PDF link to Google's official embeddable preview URL (fallback iframe).
 */
export function resolvePdfEmbedUrl(url) {
  const id = extractGoogleDriveId(url);
  if (id) return `https://drive.google.com/file/d/${id}/preview`;
  const clean = String(url || '').trim();
  if (!clean) return '';
  return clean.includes('#') ? clean : `${clean}#toolbar=1&navpanes=0`;
}

/**
 * Convert a Google Drive PDF link to our same-origin HTTP Range streaming proxy
 * so pdf.js can render selectable text + interactive highlights on Google Drive PDFs too!
 */
export function resolvePdfStreamUrl(url) {
  const id = extractGoogleDriveId(url);
  if (id) return `/api/media/gdrive/${id}?type=pdf`;
  return String(url || '').trim();
}

/**
 * Convert a Google Drive image link to our same-origin proxy (?raw=1 -> HTTP 200)
 * so <img> tags & PDF exports render full-res Drive images reliably with zero CORS/cookie blocks.
 */
export function resolveImageUrl(url) {
  const id = extractGoogleDriveId(url);
  if (id) return `/api/media/gdrive/${id}?raw=1`;
  return String(url || '').trim();
}

/**
 * Convert a Google Drive link to a direct download URL (downloads straight from Google Drive).
 */
export function resolveDirectDownloadUrl(url) {
  const id = extractGoogleDriveId(url);
  if (id) return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  return String(url || '').trim();
}
