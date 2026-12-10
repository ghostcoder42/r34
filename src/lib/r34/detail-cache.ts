import { getItem, removeItem, setItem } from '@/lib/storage';

import type { VideoDetail } from './types';

/**
 * The last video page the app managed to load for a video, kept on disk.
 *
 * A video's stream addresses exist only on its own page. Once the site removes
 * that page — an HTTP 404, or a bare "shell" page with a title and no video —
 * there is nowhere left to look them up, though the addresses themselves stay
 * valid for as long as the site keeps the files. Remembering the page is what
 * lets such a video go on playing from a history / favourites / list entry.
 */
const ENTRY_PREFIX = 'video_detail_';
const ORDER_KEY = 'video_detail_recent';
/** A page is a few KB; as many as the watch history keeps. */
const LIMIT = 200;

function entryKey(id: string): string {
  return `${ENTRY_PREFIX}${id}`;
}

/**
 * Keeps the page of a video that carries its video. One without it is not
 * stored: a removed video answers with such a page, and storing it would throw
 * away the addresses saved earlier. The oldest pages are dropped past the
 * limit; a page saved again counts as the newest.
 */
export function rememberVideoDetail(detail: VideoDetail): void {
  if (!detail.formats?.length) return;

  setItem(entryKey(detail.id), detail);
  const recent = (getItem<string[]>(ORDER_KEY) ?? []).filter((id) => id !== detail.id);
  recent.push(detail.id);
  while (recent.length > LIMIT) {
    const oldest = recent.shift();
    if (oldest !== undefined) removeItem(entryKey(oldest));
  }
  setItem(ORDER_KEY, recent);
}

/** The page remembered for this video, or null when the app never loaded one. */
export function recalledVideoDetail(id: string): VideoDetail | null {
  const detail = getItem<VideoDetail>(entryKey(id));
  return detail && Array.isArray(detail.formats) ? detail : null;
}
