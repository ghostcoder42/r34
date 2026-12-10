import { create } from 'zustand';

import {
  clearAllDownloads,
  deleteDownload,
  pruneDanglingDownloads,
  reconcileDownloads,
  saveDownloadDetail,
} from '@/lib/download';
import type { DownloadDetail, DownloadMetadata } from '@/lib/download';
import { restoreUnfinishedDownloads, useActiveDownloadsStore } from './active-downloads-store';

/**
 * Composite download keys are `${baseId}_${quality}` (e.g. `12345_720p`), built
 * in `useVideoDownload`. Strip the trailing `_<quality>` segment to get back the
 * raw video id — matches the `videoId.split('_').pop()` convention used there.
 */
export function baseIdOf(composite: string): string {
  const i = composite.lastIndexOf('_');
  return i > -1 ? composite.slice(0, i) : composite;
}

type DownloadedState = {
  /** Base video ids (one entry per video that has >= 1 downloaded quality). */
  downloadedBaseIds: Set<string>;
  /** Full metadata entries, for the Downloads list. */
  entries: DownloadMetadata[];
  loaded: boolean;
  hydrate: () => Promise<void>;
  register: (meta: DownloadMetadata) => void;
  /**
   * Keeps what the video's page said next to this video's downloads — those
   * made before pages were kept with them, while their page can still be had.
   */
  keepDetail: (baseId: string, detail: DownloadDetail) => Promise<void>;
  remove: (compositeVideoId: string) => Promise<void>;
  clearAll: () => Promise<void>;
};

export const useDownloadedStore = create<DownloadedState>((set) => ({
  downloadedBaseIds: new Set(),
  entries: [],
  loaded: false,

  hydrate: async () => {
    // Tasks persisted as in-flight died with the previous process — mark them
    // retryable first, so the orphan cleanup below spares their partial files
    // (those are the resume points).
    restoreUnfinishedDownloads();
    const activeFiles = new Set(
      Object.values(useActiveDownloadsStore.getState().tasks)
        .filter((task) => task.videoId)
        .map((task) => `${task.videoId}.mp4`)
    );
    await reconcileDownloads('videos', activeFiles);
    // Only the records whose file is there: a record without one would have
    // the player open what is not there, as if the video were downloaded.
    const all = await pruneDanglingDownloads();
    set({
      entries: all,
      downloadedBaseIds: new Set(all.map((d) => baseIdOf(d.videoId))),
      loaded: true,
    });
  },

  register: (meta) => {
    set((s) => {
      const entries = [meta, ...s.entries.filter((e) => e.videoId !== meta.videoId)];
      const downloadedBaseIds = new Set(s.downloadedBaseIds);
      downloadedBaseIds.add(baseIdOf(meta.videoId));
      return { entries, downloadedBaseIds };
    });
  },

  keepDetail: async (baseId, detail) => {
    const targets = useDownloadedStore
      .getState()
      .entries.filter((e) => baseIdOf(e.videoId) === baseId && !e.detail)
      .map((e) => e.videoId);
    if (targets.length === 0) return;
    const stored = await saveDownloadDetail(targets, detail);
    if (stored.length === 0) return;
    // In place: the list keeps its order.
    set((s) => ({
      entries: s.entries.map((e) => stored.find((u) => u.videoId === e.videoId) ?? e),
    }));
  },

  remove: async (compositeVideoId) => {
    await deleteDownload(compositeVideoId);
    set((s) => {
      const entries = s.entries.filter((e) => e.videoId !== compositeVideoId);
      const downloadedBaseIds = new Set(entries.map((e) => baseIdOf(e.videoId)));
      return { entries, downloadedBaseIds };
    });
  },

  clearAll: async () => {
    await clearAllDownloads();
    set({ entries: [], downloadedBaseIds: new Set(), loaded: true });
  },
}));
