import type { MenuAction } from '@react-native-menu/menu';
import { showMessage } from 'react-native-flash-message';

import { useTranslate } from '@/lib/i18n';
import { buildVideoUrl } from '@/lib/r34/scraper';
import { copyLink, shareLink } from '@/lib/share-link';

/** Ids of the share menu entries, as MenuView dispatches them. */
export const SHARE_TO_APPS = 'share-to-apps';
export const SHARE_COPY_LINK = 'share-copy-link';

/** Minimum tile fields needed to share a video's page. */
export type ShareableItem = { id: string; slug: string; title: string };

/**
 * Share menu for a video page: the system share sheet (every app that accepts
 * links) or the page URL on the clipboard. Used by the post screen (its own
 * Share pill) and by the tile long-press menu (a "Share" submenu), so both
 * list the same two ways out.
 */
export function useVideoShare(item: ShareableItem) {
  const t = useTranslate();

  const actions: MenuAction[] = [
    { id: SHARE_TO_APPS, title: t('share.to_apps') },
    { id: SHARE_COPY_LINK, title: t('share.copy_link') },
  ];

  /** Runs a share menu entry; false when the id belongs to another menu. */
  const runAction = (event: string): boolean => {
    const url = buildVideoUrl(item.id, item.slug);
    switch (event) {
      case SHARE_TO_APPS: {
        void shareLink(url, item.title).then((shared) => {
          if (!shared) {
            showMessage({ message: t('share.failed'), type: 'danger', position: 'top' });
          }
        });
        return true;
      }
      case SHARE_COPY_LINK: {
        void copyLink(url).then((copied) => {
          showMessage({
            message: t(copied ? 'share.link_copied' : 'share.copy_failed'),
            type: copied ? 'success' : 'danger',
            position: 'top',
            duration: 1500,
          });
        });
        return true;
      }
      default:
        return false;
    }
  };

  return { title: t('share.title'), actions, runAction };
}
