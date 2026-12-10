import * as FileSystem from 'expo-file-system/legacy';

import { r34Client } from '@/api/common/r34';
import { saveDownloadMetadata } from '@/lib/download';
import type { DownloadDetail, DownloadMetadata } from '@/lib/download';
import { getDownloadPath } from '@/lib/hooks/use-download-settings';
import { buildVideoUrl } from '@/lib/r34/scraper';
import { useActiveDownloadsStore } from '@/lib/stores/active-downloads-store';
import type { ActiveDownload } from '@/lib/stores/active-downloads-store';
import { baseIdOf, useDownloadedStore } from '@/lib/stores/downloaded-store';

export type DownloadVideoOptions = {
  videoUrl: string;
  /** Composite id, e.g. `${baseId}_${quality}`. */
  videoId: string;
  title: string;
  thumbnail: string;
  /** Folder under documentDirectory where the .mp4 is stored. */
  downloadPath: string;
  slug?: string;
  uploader?: string;
  uploaderMemberId?: string;
  /** What the video's page says, kept with the finished download. */
  detail?: DownloadDetail;
  /** Optional local progress callback (kept for the post-page button %). */
  onProgress?: (ratio: number) => void;
};

/**
 * Live resumables, keyed by baseId. Kept on FAILURE too — that is what makes
 * a retry resumable: `resumeAsync()` continues from the bytes already on
 * disk. Entries are dropped on success, cancel and app restart (resume state
 * is in-memory only; after a restart the partial file's size is the offset).
 */
type ActiveTransfer = {
  resumable: FileSystem.DownloadResumable;
  fileUri: string;
  opts: DownloadVideoOptions;
};

/**
 * Live resumables, keyed by baseId. Kept on FAILURE too — that is what makes
 * a retry resumable: the partial file stays, and a resume continues from the
 * bytes already on disk. Entries are dropped on success, cancel and app
 * restart (resume state is in-memory only; after a restart the partial file's
 * size is the offset).
 */
const activeResumables = new Map<string, ActiveTransfer>();

/**
 * The transfer running for a task — or winding down after a pause or a
 * cancel — keyed by baseId. It settles once the native side has stopped
 * writing for good, which is the moment the partial file's size is final.
 */
const inflight = new Map<string, Promise<FileSystem.FileSystemDownloadResult | undefined>>();

/** Per-baseId throttle state for progress updates (avoids a render storm). */
const progressTick = new Map<string, number>();
const PROGRESS_INTERVAL_MS = 200;

function reportProgress(baseId: string, written: number, expected: number) {
  const now = Date.now();
  const last = progressTick.get(baseId);
  if (last && now - last < PROGRESS_INTERVAL_MS) return;
  progressTick.set(baseId, now);
  useActiveDownloadsStore
    .getState()
    .setProgress(baseId, written / Math.max(1, expected), written, expected);
}

/** Runs a transfer and keeps it as the task's in-flight one (see `inflight`). */
async function runTransfer(
  baseId: string,
  start: () => Promise<FileSystem.FileSystemDownloadResult | undefined>
): Promise<FileSystem.FileSystemDownloadResult | undefined> {
  const transfer = start();
  inflight.set(baseId, transfer);
  try {
    return await transfer;
  } finally {
    if (inflight.get(baseId) === transfer) inflight.delete(baseId);
  }
}

/** Waits until nothing is written for the task any more. */
async function waitUntilStopped(baseId: string): Promise<void> {
  const running = inflight.get(baseId);
  if (running) await running.catch(() => {});
}

/** Shared success path for downloadAsync() and resumeAsync() results. */
async function finalizeDownload(
  opts: DownloadVideoOptions,
  result: FileSystem.FileSystemDownloadResult | undefined
): Promise<DownloadMetadata> {
  const { videoId, title, thumbnail, slug, uploader, uploaderMemberId } = opts;
  const baseId = baseIdOf(videoId);
  if (!result?.uri) {
    throw new Error('Download failed: no file produced');
  }
  // Cancelled during the final stretch — or removed meanwhile, which is what
  // cancelling while the task was still preparing amounts to: don't register;
  // drop the file.
  const current = useActiveDownloadsStore.getState().tasks[baseId];
  if (!current || current.status === 'cancelled') {
    try {
      await FileSystem.deleteAsync(result.uri);
    } catch {
      // ignore
    }
    throw new Error('Download cancelled');
  }

  const fileInfo = await FileSystem.getInfoAsync(result.uri);
  const size = (fileInfo as FileSystem.FileInfo & { size: number }).size || 0;
  // The native side writes whatever body comes back and resolves for any
  // status: an expired link (403 or 404 with nothing in it) or an error page
  // used to end up registered as the downloaded video. Keep only a real answer.
  const status = result.status;
  const answered = status === undefined || status === 200 || status === 206;
  if (!answered || size === 0) {
    try {
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
    } catch {
      // ignore
    }
    throw new Error(
      answered
        ? 'Download failed: the file is empty'
        : `Download failed: the server answered ${status}`
    );
  }
  const quality = videoId.split('_').pop() || 'unknown';

  const metadata: DownloadMetadata = {
    videoId,
    title,
    thumbnail,
    slug,
    uploader,
    uploaderMemberId,
    detail: opts.detail,
    uri: result.uri,
    size,
    quality,
    downloadedAt: Date.now(),
  };

  await saveDownloadMetadata(metadata);
  // Keep the reactive store in sync so badges light up across the app.
  useDownloadedStore.getState().register(metadata);
  useActiveDownloadsStore.getState().complete(baseId);
  return metadata;
}

/**
 * Downloads a single video to disk, persists its metadata, and keeps both the
 * reactive completed store and the active-downloads store in sync. Shared by the
 * post-page download button and the long-press context menu.
 *
 * Callers should add the task to the active-downloads store (start) BEFORE
 * calling this; downloadVideo then drives progress / complete / fail. This is
 * the from-scratch path — resume goes through retryDownload, which continues
 * from the bytes the failed/paused attempt left on disk.
 */
export async function downloadVideo(opts: DownloadVideoOptions): Promise<DownloadMetadata> {
  const { videoUrl, videoId, downloadPath, onProgress } = opts;
  const baseId = baseIdOf(videoId);

  const videosDir = `${FileSystem.documentDirectory}${downloadPath}/`;
  const fileUri = `${videosDir}${videoId}.mp4`;

  const dirInfo = await FileSystem.getInfoAsync(videosDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(videosDir, { intermediates: true });
  }
  // Drop any partial file from an earlier interrupted attempt so this always
  // starts clean — this is the from-scratch path, resume goes through the
  // resumable kept from the failed attempt instead.
  try {
    const stale = await FileSystem.getInfoAsync(fileUri);
    if (stale.exists) await FileSystem.deleteAsync(fileUri, { idempotent: true });
  } catch {
    // ignore — worst case the resumable overwrites it
  }

  const downloadResumable = FileSystem.createDownloadResumable(videoUrl, fileUri, {}, (dl) => {
    const written = dl.totalBytesWritten;
    const expected = dl.totalBytesExpectedToWrite;
    onProgress?.(expected > 0 ? written / expected : 0);
    reportProgress(baseId, written, expected);
  });
  activeResumables.set(baseId, { resumable: downloadResumable, fileUri, opts });

  try {
    useActiveDownloadsStore.getState().setStatus(baseId, 'downloading');
    // Remember where this task downloads from so it can be retried after a
    // failure (persisted with the task for retries across app restarts), and
    // what its page said, so the retry ends in a download that keeps it.
    useActiveDownloadsStore.getState().setSource(baseId, {
      videoUrl,
      videoId,
      quality: videoId.split('_').pop() || 'unknown',
      detail: opts.detail,
    });
    const result = await runTransfer(baseId, () => downloadResumable.downloadAsync());
    return await finalizeDownload(opts, result);
  } catch (error) {
    // If the task was already removed/marked cancelled/paused, this was user
    // action, not a failure — don't surface it as an error.
    const task = useActiveDownloadsStore.getState().tasks[baseId];
    if (task && task.status !== 'cancelled' && task.status !== 'paused') {
      useActiveDownloadsStore
        .getState()
        .fail(baseId, error instanceof Error ? error.message : 'Download failed');
    }
    throw error;
  } finally {
    // Keep the resumable (and its on-disk bytes) on failure AND pause so the
    // task can resume from where it stopped; drop it otherwise.
    const status = useActiveDownloadsStore.getState().tasks[baseId]?.status;
    if (status !== 'error' && status !== 'paused') activeResumables.delete(baseId);
    progressTick.delete(baseId);
  }
}

/**
 * Pauses an in-flight download (from the library row): the task stays in the
 * table as `paused` with its bytes kept for resuming. Returns once the native
 * side has stopped writing — the pauseAsync() call only cancels the request,
 * while its writer may land one more buffer.
 */
export async function pauseDownload(baseId: string): Promise<void> {
  const entry = activeResumables.get(baseId);
  const task = useActiveDownloadsStore.getState().tasks[baseId];
  if (!entry || !task || task.status !== 'downloading') return;

  // Mark first so the stopped transfer below is understood as a pause.
  useActiveDownloadsStore.getState().setStatus(baseId, 'paused');
  // Taken before the pause: this is the transfer to wait for.
  const stopped = waitUntilStopped(baseId);
  try {
    await entry.resumable.pauseAsync();
  } catch {
    // Pause failed (task already finishing, …) — the final stretch either
    // completes the download or the task stays paused for a disk-offset resume.
  }
  await stopped;
}

/**
 * Removes a leftover partial file so the next attempt starts clean. Returns
 * the file's on-disk size when it exists (0 otherwise) — after a restart that
 * size is the resume offset for rebuilding a resumable.
 */
async function partialFileInfo(fileUri: string): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(fileUri);
    return info.exists && 'size' in info ? info.size : 0;
  } catch {
    return 0;
  }
}

/**
 * Continue a failed OR paused download task (library row / watch button /
 * tile menu). Resumes from the bytes already on disk by rebuilding a resumable
 * from the partial file's size — for a task kept from this session and for one
 * restored after an app restart alike. Falls back to a fresh download with a
 * re-resolved source when resuming is not possible; returns false when no
 * source can be resolved — the task stays errored and the caller should offer
 * deletion instead.
 */
export async function retryDownload(baseId: string): Promise<boolean> {
  const task = useActiveDownloadsStore.getState().tasks[baseId];
  if (!task || (task.status !== 'error' && task.status !== 'paused')) return false;

  // A resumed task is no longer paused.
  if (task.status === 'paused') {
    useActiveDownloadsStore.getState().setStatus(baseId, 'downloading');
  }

  // 1) Resume where the earlier attempt stopped. The partial file IS the
  // resume point: its on-disk size is the byte offset (the native side sends
  // `Range: bytes=<size>-` and appends — an offset below the real size would
  // duplicate the bytes in between). A pause or a failure only leaves its
  // transfer once that has settled, but the task can be resumed from another
  // place the instant it is paused, so wait for whatever is still in flight
  // before measuring the file.
  await waitUntilStopped(baseId);
  const kept = activeResumables.get(baseId);
  const videoUrl = kept?.opts.videoUrl ?? task.videoUrl;
  const videoId = kept?.opts.videoId ?? task.videoId;
  let entry: ActiveTransfer | undefined;
  if (videoUrl && videoId) {
    const fileUri =
      kept?.fileUri ?? `${FileSystem.documentDirectory}${getDownloadPath()}/${videoId}.mp4`;
    const opts: DownloadVideoOptions = kept
      ? kept.opts
      : {
          videoUrl,
          videoId,
          title: task.title,
          thumbnail: task.thumbnail,
          downloadPath: getDownloadPath(),
          slug: task.slug,
          uploader: task.uploader,
          uploaderMemberId: task.uploaderMemberId,
          detail: task.detail,
        };
    const partial = await partialFileInfo(fileUri);
    if (partial > 0) {
      const resumable = new FileSystem.DownloadResumable(
        videoUrl,
        fileUri,
        {},
        (dl) => reportProgress(baseId, dl.totalBytesWritten, dl.totalBytesExpectedToWrite),
        String(partial)
      );
      entry = { resumable, fileUri, opts };
      activeResumables.set(baseId, entry);
    }
  }

  if (entry) {
    const { resumable, opts } = entry;
    useActiveDownloadsStore.getState().setStatus(baseId, 'downloading');
    try {
      const result = await runTransfer(baseId, () => resumable.resumeAsync());
      await finalizeDownload(opts, result);
      activeResumables.delete(baseId);
      return true;
    } catch (error) {
      // A pause or a cancel ends this transfer the same way a dead one ends
      // (the native side settles it without a result), but it is the user's
      // doing: the task stays as they left it, and nothing is restarted.
      const current = useActiveDownloadsStore.getState().tasks[baseId];
      if (!current || current.status === 'cancelled') {
        activeResumables.delete(baseId);
        return false;
      }
      if (current.status === 'paused') return true;
      // Resume didn't work (expired source URL, range rejected, …). Fall
      // through to a fresh download; mark the failure so the row stays
      // actionable if that path also dies immediately.
      useActiveDownloadsStore
        .getState()
        .fail(baseId, error instanceof Error ? error.message : 'Download failed');
      activeResumables.delete(baseId);
    }
  }

  // 2) Fresh download, preferring a newly resolved source URL. The task may
  // have been cancelled or removed while step 1 was running.
  if (!useActiveDownloadsStore.getState().tasks[baseId]) return false;
  const downloadPath = getDownloadPath();
  // Reset synchronously so a second tap (or the failure path below) always
  // sees a consistent task.
  useActiveDownloadsStore.getState().restart(baseId);
  try {
    const source = await resolveRetrySource(task);
    await downloadVideo({
      videoUrl: source.videoUrl,
      videoId: source.videoId,
      title: task.title,
      thumbnail: task.thumbnail,
      downloadPath,
      slug: task.slug,
      uploader: task.uploader,
      uploaderMemberId: task.uploaderMemberId,
      detail: task.detail,
    });
    return true;
  } catch (error) {
    // resolveRetrySource failures don't pass through downloadVideo's own
    // error handling — mark the task failed so the UI keeps offering retry.
    const current = useActiveDownloadsStore.getState().tasks[baseId];
    if (current && current.status !== 'cancelled' && current.status !== 'paused') {
      useActiveDownloadsStore
        .getState()
        .fail(baseId, error instanceof Error ? error.message : 'Download failed');
    }
    return false;
  }
}

/** The task's quality off the video's page: what the page offers in that quality, else 720p, else anything. */
async function sourceFromPage(
  task: Pick<ActiveDownload, 'baseId' | 'quality'> & { slug: string }
): Promise<{ videoUrl: string; videoId: string }> {
  const detail = await r34Client.getVideoDetail(buildVideoUrl(task.baseId, task.slug));
  const format =
    detail.formats.find((f) => f.quality === task.quality) ??
    detail.formats.find((f) => f.quality === '720p') ??
    detail.formats[0];
  if (!format) {
    throw new Error('No downloadable format');
  }
  return { videoUrl: format.url, videoId: `${task.baseId}_${format.quality}` };
}

/**
 * Resolves what a failed task should download. The direct link is signed and
 * expires, so when the video's page is known the link is taken fresh from
 * there; the stored one is only the fallback (the device is offline, the page
 * is gone). Returns the composite videoId to save under.
 */
async function resolveRetrySource(
  task: Pick<ActiveDownload, 'baseId' | 'slug' | 'quality' | 'videoUrl' | 'videoId'>
): Promise<{ videoUrl: string; videoId: string }> {
  if (task.slug) {
    try {
      return await sourceFromPage({
        baseId: task.baseId,
        slug: task.slug,
        quality: task.quality,
      });
    } catch (error) {
      if (!task.videoUrl || !task.videoId) throw error;
    }
  }
  if (task.videoUrl && task.videoId) {
    return { videoUrl: task.videoUrl, videoId: task.videoId };
  }
  throw new Error('No source info to retry this download');
}

/**
 * Cancels an in-flight download (from the active-downloads UI): cancels the
 * resumable, deletes the partial file, and removes the active task. When there
 * is no resumable (already errored/paused) the partial file is still deleted —
 * this is also the "remove failed/paused task" path.
 */
export async function cancelDownload(baseId: string): Promise<void> {
  const entry = activeResumables.get(baseId);
  // Signal cancellation first so the in-flight downloadVideo won't mark `fail`.
  useActiveDownloadsStore.getState().setStatus(baseId, 'cancelled');

  if (!entry) {
    // No resumable (task already errored/paused): still clear its partial file.
    const task = useActiveDownloadsStore.getState().tasks[baseId];
    if (task?.videoId) {
      const fileUri = `${FileSystem.documentDirectory}${getDownloadPath()}/${task.videoId}.mp4`;
      try {
        const info = await FileSystem.getInfoAsync(fileUri);
        if (info.exists) await FileSystem.deleteAsync(fileUri, { idempotent: true });
      } catch {
        // ignore
      }
    }
    useActiveDownloadsStore.getState().remove(baseId);
    return;
  }

  activeResumables.delete(baseId);
  progressTick.delete(baseId);
  try {
    await entry.resumable.cancelAsync();
  } catch {
    // ignore
  }
  try {
    const info = await FileSystem.getInfoAsync(entry.fileUri);
    if (info.exists) {
      await FileSystem.deleteAsync(entry.fileUri);
    }
  } catch {
    // ignore
  }
  useActiveDownloadsStore.getState().remove(baseId);
}
