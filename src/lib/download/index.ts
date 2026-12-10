import * as FileSystem from 'expo-file-system/legacy';
import * as React from 'react';

import type { VideoDetail } from '@/lib/r34/types';
import { getItem, removeItem, setItem } from '@/lib/storage';

const DOWNLOAD_METADATA_KEY = 'download_metadata';

/**
 * What the video's page said when the download was made, beyond what the
 * record already holds. Kept with the file so the post screen can still show
 * it once the site's page is gone; downloads made before this was kept have
 * none.
 */
type DownloadDetail = Omit<
  VideoDetail,
  'id' | 'slug' | 'title' | 'thumbnail' | 'formats' | 'uploader' | 'uploaderMemberId'
>;

type DownloadMetadata = {
  videoId: string;
  title: string;
  thumbnail: string;
  uri: string;
  size: number;
  quality: string;
  downloadedAt: number;
  slug?: string;
  uploader?: string;
  uploaderMemberId?: string;
  detail?: DownloadDetail;
};

type DownloadStore = {
  [videoId: string]: DownloadMetadata;
};

function getDownloadStore(): DownloadStore {
  return getItem<DownloadStore>(DOWNLOAD_METADATA_KEY) || {};
}

async function saveDownloadStore(store: DownloadStore): Promise<void> {
  await setItem(DOWNLOAD_METADATA_KEY, store);
}

export async function getAllDownloads(): Promise<DownloadMetadata[]> {
  const store = getDownloadStore();
  return Object.values(store).sort((a, b) => b.downloadedAt - a.downloadedAt);
}

/**
 * The records whose file is still there, and drops the others from storage.
 *
 * A record can outlive its file: it was removed by hand, or a copy to another
 * device left the videos behind. Such a record has the post screen start the
 * player on a file that cannot be opened, as if the video were downloaded. An
 * empty file counts as gone — nothing can play it. A file that cannot be
 * looked at is left alone: dropping a good download costs more than keeping a
 * bad one.
 */
export async function pruneDanglingDownloads(): Promise<DownloadMetadata[]> {
  const kept: DownloadMetadata[] = [];
  const dropped: string[] = [];
  for (const entry of Object.values(getDownloadStore())) {
    let usable = true;
    try {
      const info = await FileSystem.getInfoAsync(entry.uri);
      usable = info.exists && (!('size' in info) || info.size > 0);
    } catch {
      // Not to be looked at right now — keep it.
    }
    if (usable) kept.push(entry);
    else dropped.push(entry.videoId);
  }
  if (dropped.length > 0) {
    // Read again: a download may have been added while the files were checked.
    const store = getDownloadStore();
    for (const videoId of dropped) delete store[videoId];
    await saveDownloadStore(store);
  }
  return kept.sort((a, b) => b.downloadedAt - a.downloadedAt);
}

/**
 * Deletes video files on disk that have no matching metadata entry ("orphans",
 * e.g. from past downloads whose metadata was reset). Partial files belonging
 * to an unfinished task are NOT orphans — they are the resume point, so their
 * names must be passed in `excludeFileNames`. Returns the number of files
 * removed. Best-effort: missing dir / unreadable files are ignored.
 */
export async function reconcileDownloads(
  downloadPath = 'videos',
  excludeFileNames: Set<string> = new Set()
): Promise<number> {
  const store = getDownloadStore();
  const entries = Object.values(store);
  const firstUri = entries[0]?.uri;
  const dir = firstUri
    ? firstUri.slice(0, firstUri.lastIndexOf('/') + 1)
    : `${FileSystem.documentDirectory}${downloadPath}/`;
  const expected = new Set(entries.map((e) => e.uri.split('/').pop()));

  let removed = 0;
  try {
    const files = await FileSystem.readDirectoryAsync(dir);
    for (const file of files) {
      if (expected.has(file) || excludeFileNames.has(file)) continue;
      try {
        await FileSystem.deleteAsync(`${dir}${file}`);
        removed += 1;
      } catch {
        // ignore individual file failures
      }
    }
  } catch {
    // directory missing / unreadable — nothing to reconcile
  }
  return removed;
}

export async function getDownloadByVideoId(videoId: string): Promise<DownloadMetadata | null> {
  const store = getDownloadStore();
  return store[videoId] || null;
}

export async function saveDownloadMetadata(metadata: DownloadMetadata): Promise<void> {
  const store = getDownloadStore();
  store[metadata.videoId] = metadata;
  await saveDownloadStore(store);
}

/**
 * Keeps what the video's page said next to the given downloads. Returns the
 * records as stored — empty when there was none to update.
 */
export async function saveDownloadDetail(
  videoIds: string[],
  detail: DownloadDetail
): Promise<DownloadMetadata[]> {
  const store = getDownloadStore();
  const updated: DownloadMetadata[] = [];
  for (const videoId of videoIds) {
    const metadata = store[videoId];
    if (!metadata) continue;
    store[videoId] = { ...metadata, detail };
    updated.push(store[videoId]);
  }
  if (updated.length > 0) await saveDownloadStore(store);
  return updated;
}

export async function deleteDownload(videoId: string): Promise<void> {
  const store = getDownloadStore();
  const metadata = store[videoId];

  if (metadata) {
    try {
      const fileInfo = await FileSystem.getInfoAsync(metadata.uri);
      if (fileInfo.exists) {
        await FileSystem.deleteAsync(metadata.uri);
      }
    } catch (error) {
      console.error('Error deleting file:', error);
    }

    delete store[videoId];
    await saveDownloadStore(store);
  }
}

export async function clearAllDownloads(): Promise<void> {
  const store = getDownloadStore();

  for (const metadata of Object.values(store)) {
    try {
      const fileInfo = await FileSystem.getInfoAsync(metadata.uri);
      if (fileInfo.exists) {
        await FileSystem.deleteAsync(metadata.uri);
      }
    } catch (error) {
      console.error('Error deleting file:', error);
    }
  }

  await removeItem(DOWNLOAD_METADATA_KEY);
}

export function useDownloads(): {
  downloads: DownloadMetadata[];
  isLoading: boolean;
  refresh: () => Promise<void>;
  removeDownload: (videoId: string) => Promise<void>;
  clearAll: () => Promise<void>;
} {
  const [downloads, setDownloads] = React.useState<DownloadMetadata[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const allDownloads = await getAllDownloads();
      setDownloads(allDownloads);
    } catch (error) {
      console.error('Error loading downloads:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const removeDownload = React.useCallback(
    async (videoId: string) => {
      await deleteDownload(videoId);
      await refresh();
    },
    [refresh]
  );

  const clearAll = React.useCallback(async () => {
    await clearAllDownloads();
    await refresh();
  }, [refresh]);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    downloads,
    isLoading,
    refresh,
    removeDownload,
    clearAll,
  };
}

export type { DownloadDetail, DownloadMetadata };
