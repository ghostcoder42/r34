import { buildVideoUrl } from '@/lib/r34/scraper';

import { useShareMenu } from './use-share-menu';

// The entry ids belong to the shared menu; still exported here for the
// callers that dispatch them.
export { SHARE_COPY_LINK, SHARE_TO_APPS } from './use-share-menu';

/** Minimum tile fields needed to share a video's page. */
export type ShareableItem = { id: string; slug: string; title: string };

/**
 * Share menu for a video page. Used by the post screen (its Share pill) and
 * by the tile long-press menu (a "Share" submenu), so both list the same two
 * ways out.
 */
export function useVideoShare(item: ShareableItem) {
  return useShareMenu(buildVideoUrl(item.id, item.slug), item.title);
}
