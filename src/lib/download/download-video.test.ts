// Holder prefixed with `mock` so the jest.mock factory can reference it.
const mockFS = {
  progressCallback: null as
    | ((d: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void)
    | null,
  /** Settles the transfer that is in flight (see `pendingTransfer`). */
  settle: null as ((value?: { uri: string }) => void) | null,
  rejectDownload: null as ((e: unknown) => void) | null,
  downloadAsyncResult: { uri: 'file:///doc/videos/1_720p.mp4' } as { uri: string } | undefined,
  shouldThrow: false,
  lastResumeOffset: null as string | undefined | null,
  /** The offset pauseAsync() reports: the file's length at the instant of the pause. */
  lastPauseOffset: null as string | undefined | null,
  /** What is on disk (getInfoAsync's size). */
  fileSize: 100,
  /** Bytes the native writer lands after the pause read the file's length. */
  lateWrite: 0,
  /** Leave the transfer running past pauseAsync() (it settles only through `settle`). */
  pauseKeepsRunning: false,
};

jest.mock('expo-file-system/legacy', () => {
  const FILE = 'file:///doc/videos/1_720p.mp4';
  // One native transfer: it settles with a result once the whole body is
  // written, with nothing (`undefined`) when it is cancelled — which is also
  // what a pause does — or rejects when it dies.
  const pendingTransfer = () =>
    new Promise<{ uri: string } | undefined>((resolve, reject) => {
      mockFS.settle = resolve;
      mockFS.rejectDownload = reject;
      if (mockFS.shouldThrow) {
        reject(new Error('network down'));
        return;
      }
      if (mockFS.downloadAsyncResult) {
        resolve(mockFS.downloadAsyncResult);
      }
      // else: stays pending until it is paused or cancelled, or the test settles it
    });
  // pauseAsync() cancels the request and reports the file's length right then;
  // the writer may still land a buffer before the transfer's promise settles.
  const pause = () => {
    mockFS.lastPauseOffset = String(mockFS.fileSize);
    if (!mockFS.pauseKeepsRunning) mockFS.settle?.(undefined);
    mockFS.fileSize += mockFS.lateWrite;
    return Promise.resolve({
      fileUri: FILE,
      options: {},
      url: '',
      resumeData: mockFS.lastPauseOffset,
    });
  };
  return {
    documentDirectory: 'file:///doc/',
    getInfoAsync: jest
      .fn()
      .mockImplementation(() =>
        Promise.resolve({ exists: mockFS.fileSize > 0, uri: FILE, size: mockFS.fileSize })
      ),
    makeDirectoryAsync: jest.fn(),
    deleteAsync: jest.fn(),
    createDownloadResumable: jest.fn((_url, _uri, _opts, cb) => {
      mockFS.progressCallback = cb;
      return {
        downloadAsync: jest.fn(() => pendingTransfer()),
        pauseAsync: jest.fn(() => pause()),
        cancelAsync: jest.fn(() => mockFS.settle?.(undefined)),
      };
    }),
    // Rebuilt by retryDownload to resume from the bytes already on disk (the
    // 5th arg is the resume offset).
    DownloadResumable: class {
      readonly resumeAsync: jest.Mock;
      readonly pauseAsync: jest.Mock;
      readonly cancelAsync: jest.Mock;
      constructor(
        _url: string,
        _uri: string,
        _opts: unknown,
        cb: (d: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void,
        resumeOffset?: string
      ) {
        mockFS.progressCallback = cb;
        mockFS.lastResumeOffset = resumeOffset;
        this.resumeAsync = jest.fn(() => pendingTransfer());
        this.pauseAsync = jest.fn(() => pause());
        this.cancelAsync = jest.fn(() => mockFS.settle?.(undefined));
      }
    },
  };
});

jest.mock('@/lib/download', () => ({
  saveDownloadMetadata: jest.fn().mockResolvedValue(undefined),
}));

// A retry takes a fresh link from the video's page; the page itself is not fetched here.
jest.mock('@/api/common/r34', () => ({
  r34Client: { getVideoDetail: jest.fn() },
}));

// In-memory MMKV stand-in (active-downloads-store persists failures through it,
// and getDownloadPath reads the raw MMKV storage).
jest.mock('@/lib/storage', () => {
  const store: Record<string, string> = {};
  return {
    __esModule: true,
    storage: {
      getString: (key: string) => (key in store ? store[key] : undefined),
      set: (key: string, value: string) => {
        store[key] = value;
      },
    },
    getItem: <T>(key: string): T | null => (key in store ? JSON.parse(store[key]) : null),
    setItem: (key: string, value: unknown) => {
      store[key] = JSON.stringify(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
  };
});

import {
  cancelDownload,
  downloadVideo,
  pauseDownload,
  retryDownload,
} from '@/lib/download/download-video';
import {
  restoreUnfinishedDownloads,
  useActiveDownloadsStore,
} from '@/lib/stores/active-downloads-store';
import { useDownloadedStore } from '@/lib/stores/downloaded-store';

const opts = {
  videoUrl: 'https://example.com/v.mp4',
  videoId: '1_720p',
  title: 'My Video',
  thumbnail: '',
  downloadPath: 'videos',
};

/** What the video's page said when the download was made. */
const KEPT_PAGE = {
  duration: '1:00',
  views: '10',
  rating: '',
  tags: [{ id: '7', name: 'tag' }],
  categories: ['3D'],
  artists: [],
  description: 'From the page.',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFS.progressCallback = null;
  mockFS.rejectDownload = null;
  mockFS.settle = null;
  mockFS.downloadAsyncResult = { uri: 'file:///doc/videos/1_720p.mp4' };
  mockFS.shouldThrow = false;
  mockFS.lastResumeOffset = null;
  mockFS.lastPauseOffset = null;
  mockFS.fileSize = 100;
  mockFS.lateWrite = 0;
  mockFS.pauseKeepsRunning = false;
  useActiveDownloadsStore.setState({ tasks: {} });
  useDownloadedStore.setState({
    entries: [],
    downloadedBaseIds: new Set(),
    loaded: true,
  });
});

describe('downloadVideo', () => {
  it('drives the active store through downloading -> complete and registers metadata', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });

    await downloadVideo(opts);

    // Completed: active task removed, completed store has the entry.
    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    expect(useDownloadedStore.getState().entries.some((e) => e.videoId === '1_720p')).toBe(true);
  });

  it('marks the active task as error when the download throws', async () => {
    mockFS.shouldThrow = true;
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });

    await expect(downloadVideo(opts)).rejects.toThrow('network down');

    const task = useActiveDownloadsStore.getState().tasks['1'];
    expect(task?.status).toBe('error');
    expect(task?.error).toBe('network down');
  });

  it('keeps what the page says with the finished download, and with the task until then', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    // The transfer stays in flight, to see what the task keeps for a retry.
    mockFS.downloadAsyncResult = undefined;
    const pending = downloadVideo({ ...opts, detail: KEPT_PAGE });
    await new Promise((r) => setTimeout(r, 50));
    expect(useActiveDownloadsStore.getState().tasks['1']?.detail).toEqual(KEPT_PAGE);

    await cancelDownload('1');
    // A cancel stops the transfer the same way a pause does: it settles
    // without a result, which downloadVideo reports as a failure to the caller.
    await expect(pending).rejects.toThrow('Download failed: no file produced');

    mockFS.downloadAsyncResult = { uri: 'file:///doc/videos/1_720p.mp4' };
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    await downloadVideo({ ...opts, detail: KEPT_PAGE });

    expect(useDownloadedStore.getState().entries[0]?.detail).toEqual(KEPT_PAGE);
  }, 15000);
});

describe('cancelDownload', () => {
  it('cancels the in-flight download, deletes the partial file and removes the task', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    // downloadAsync hangs (pending) until cancel rejects it.
    mockFS.downloadAsyncResult = undefined; // force the pending branch
    const pending = downloadVideo(opts);
    // Let downloadVideo reach the hanging downloadAsync (registers the resumable).
    await new Promise((r) => setTimeout(r, 50));

    await cancelDownload('1');

    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    // The in-flight download stops without a result and registers nothing.
    await expect(pending).rejects.toThrow('Download failed: no file produced');
    expect(useDownloadedStore.getState().entries).toHaveLength(0);
  }, 15000);
});

describe('retryDownload', () => {
  const failedTaskWithSource = () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    useActiveDownloadsStore.getState().setSource('1', {
      videoUrl: 'https://example.com/v.mp4',
      videoId: '1_720p',
      quality: '720p',
    });
    useActiveDownloadsStore.getState().fail('1', 'network down');
  };

  it('resumes a failed task from its stored source and completes', async () => {
    failedTaskWithSource();

    await retryDownload('1');

    // Completed: task removed and metadata registered again.
    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    expect(useDownloadedStore.getState().entries.some((e) => e.videoId === '1_720p')).toBe(true);
  });

  it('resumes from the partial file on disk instead of restarting from zero', async () => {
    failedTaskWithSource();
    const { getInfoAsync } = jest.requireMock('expo-file-system/legacy');
    // The mocked getInfoAsync reports a 100-byte partial file for the task.

    const restarted = await retryDownload('1');

    // A resumable was rebuilt with the on-disk size as the resume offset.
    expect(getInfoAsync).toHaveBeenCalledWith('file:///doc/videos/1_720p.mp4');
    expect(mockFS.lastResumeOffset).toBe('100');
    expect(restarted).toBe(true);
  });

  it('pauses an in-flight download and keeps the task paused (not failed)', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined; // keep the transfer in flight
    // A pause settles the stopped transfer without a result; that rejection
    // belongs to the caller and must not relabel the task.
    const pending = downloadVideo(opts);
    const stopped = pending.catch((e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 50));
    useActiveDownloadsStore.getState().setProgress('1', 0.5, 50, 100);

    await pauseDownload('1');
    await expect(stopped).resolves.toBe('Download failed: no file produced');

    const task = useActiveDownloadsStore.getState().tasks['1'];
    expect(task?.status).toBe('paused');
    // The pause kept the progress so the row/bar resume where they stopped.
    expect(task?.progress).toBe(0.5);

    // Drop the kept resumable so it does not leak into the tests that follow.
    await cancelDownload('1');
  });

  it('pauseDownload is a no-op for tasks that are not downloading', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    useActiveDownloadsStore.getState().fail('1', 'network down');

    await expect(pauseDownload('1')).resolves.toBeUndefined();

    expect(useActiveDownloadsStore.getState().tasks['1']?.status).toBe('error');
  });

  it('is a no-op unless the task is in the error state', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });

    await retryDownload('1');

    const task = useActiveDownloadsStore.getState().tasks['1'];
    expect(task?.status).toBe('preparing'); // untouched, not restarted
  });

  it('marks the task failed again when no source can be resolved', async () => {
    // Failure happened before the source was captured and there is no slug to
    // re-scrape — retry can't proceed, so the task stays retry-able/dismissable.
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    useActiveDownloadsStore.getState().fail('1', 'network down');

    await retryDownload('1');

    const task = useActiveDownloadsStore.getState().tasks['1'];
    expect(task?.status).toBe('error');
    expect(task?.error).toBe('No source info to retry this download');
  });
});

describe('pause and resume, the way the native side behaves', () => {
  const FILE = 'file:///doc/videos/1_720p.mp4';
  const { getInfoAsync, deleteAsync, createDownloadResumable } =
    jest.requireMock('expo-file-system/legacy');
  const tick = () => new Promise((r) => setTimeout(r, 50));

  /** An error task with its source, as a failed first attempt leaves it. */
  const erroredWithSource = () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    useActiveDownloadsStore.getState().setSource('1', {
      videoUrl: 'https://example.com/v.mp4',
      videoId: '1_720p',
      quality: '720p',
    });
    useActiveDownloadsStore.getState().fail('1', 'network down');
  };

  const statuses = () => useActiveDownloadsStore.getState().tasks['1']?.status;

  it('resumes from what is on disk, not from the offset the pause reported', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined;
    mockFS.fileSize = 1000;
    mockFS.lateWrite = 700;
    downloadVideo(opts).catch(() => {});
    await tick();

    await pauseDownload('1');
    expect(mockFS.lastPauseOffset).toBe('1000');

    const resuming = retryDownload('1');
    await tick();

    // One more buffer landed after the pause read the length; resuming from
    // 1000 would write those 700 bytes twice.
    expect(mockFS.fileSize).toBe(1700);
    expect(mockFS.lastResumeOffset).toBe('1700');
    expect(getInfoAsync).toHaveBeenCalledWith(FILE);

    await cancelDownload('1');
    await expect(resuming).resolves.toBe(false);
  });

  it('is not done while the transfer is still stopping', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined;
    mockFS.pauseKeepsRunning = true;
    downloadVideo(opts).catch(() => {});
    await tick();

    let paused = false;
    const pausing = pauseDownload('1').then(() => {
      paused = true;
    });
    await tick();
    expect(statuses()).toBe('paused');
    expect(paused).toBe(false);

    mockFS.settle?.(undefined); // the native side has stopped writing
    await pausing;
    expect(paused).toBe(true);
    await cancelDownload('1');
  });

  it('stays paused while the progress events of the stopped transfer arrive', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined;
    downloadVideo(opts).catch(() => {});
    await tick();

    await pauseDownload('1');
    // Events emitted before the cancel reach the store after the pause did.
    mockFS.progressCallback?.({ totalBytesWritten: 600, totalBytesExpectedToWrite: 1000 });
    useActiveDownloadsStore.getState().setProgress('1', 0.6, 600, 1000);

    expect(statuses()).toBe('paused');
    await cancelDownload('1');
  });

  it('carries a resumed download on from the paused bytes to the end', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined;
    mockFS.fileSize = 1000;
    mockFS.lateWrite = 700;
    downloadVideo(opts).catch(() => {});
    await tick();
    await pauseDownload('1');

    const resuming = retryDownload('1');
    await tick();
    expect(statuses()).toBe('downloading');
    expect(mockFS.lastResumeOffset).toBe('1700');
    mockFS.fileSize = 4000;
    mockFS.settle?.({ uri: FILE });

    await expect(resuming).resolves.toBe(true);
    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    const entry = useDownloadedStore.getState().entries.find((e) => e.videoId === '1_720p');
    expect(entry?.size).toBe(4000);
  });

  it('leaves the task paused, with its bytes, when a resumed download is paused again', async () => {
    erroredWithSource();
    mockFS.fileSize = 1000;
    mockFS.downloadAsyncResult = undefined;
    const resuming = retryDownload('1');
    await tick();
    expect(statuses()).toBe('downloading');

    await pauseDownload('1');

    // The stopped transfer is the user's pause, not a resume that failed:
    // nothing is restarted from zero and the partial file stays.
    await expect(resuming).resolves.toBe(true);
    expect(statuses()).toBe('paused');
    expect(mockFS.fileSize).toBe(1000);
    expect(deleteAsync).not.toHaveBeenCalled();
    expect(createDownloadResumable).not.toHaveBeenCalled();
    await cancelDownload('1');
  });

  it('does not start over when a resumed download is cancelled', async () => {
    erroredWithSource();
    mockFS.fileSize = 1000;
    mockFS.downloadAsyncResult = undefined;
    const resuming = retryDownload('1');
    await tick();
    expect(statuses()).toBe('downloading');

    await cancelDownload('1');

    await expect(resuming).resolves.toBe(false);
    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    expect(useDownloadedStore.getState().entries).toHaveLength(0);
    // Only the resumed transfer was ever built: no fresh download behind it.
    expect(createDownloadResumable).not.toHaveBeenCalled();
    expect(mockFS.lastResumeOffset).toBe('1000');
  });

  it('does not register a download whose task was removed while it ran', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = undefined;
    const pending = downloadVideo(opts);
    const outcome = pending.catch((e: Error) => e.message);
    await tick();

    // What a cancel amounts to while the task is not in the store's table.
    useActiveDownloadsStore.getState().remove('1');
    mockFS.settle?.({ uri: FILE });

    await expect(outcome).resolves.toBe('Download cancelled');
    expect(useDownloadedStore.getState().entries).toHaveLength(0);
    expect(deleteAsync).toHaveBeenCalledWith(FILE);
  });
});

describe('interrupted downloads (app killed mid-transfer)', () => {
  it('restores an interrupted task and retries it to completion', async () => {
    // A download was in flight when the app died.
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    useActiveDownloadsStore.getState().setSource('1', {
      videoUrl: 'https://example.com/v.mp4',
      videoId: '1_720p',
      quality: '720p',
      detail: KEPT_PAGE,
    });
    useActiveDownloadsStore.getState().setProgress('1', 0.4, 40, 100);
    useActiveDownloadsStore.setState({ tasks: {} }); // app restart

    restoreUnfinishedDownloads();
    const task = useActiveDownloadsStore.getState().tasks['1'];
    expect(task?.status).toBe('error');
    expect(task?.error).toBe('Interrupted');

    await retryDownload('1');

    expect(useActiveDownloadsStore.getState().tasks['1']).toBeUndefined();
    const entry = useDownloadedStore.getState().entries.find((e) => e.videoId === '1_720p');
    expect(entry).toBeTruthy();
    // The page the task started with is still what the finished download keeps.
    expect(entry?.detail).toEqual(KEPT_PAGE);
  });
});

describe('what a finished transfer may be registered as', () => {
  const FILE = 'file:///doc/videos/1_720p.mp4';
  const { getInfoAsync, deleteAsync, createDownloadResumable } =
    jest.requireMock('expo-file-system/legacy');
  const { getVideoDetail } = jest.requireMock('@/api/common/r34').r34Client;
  const STORED = 'https://example.com/stored.mp4';
  const FRESH = 'https://example.com/fresh.mp4';
  const page = (url: string) => ({ formats: [{ quality: '720p', url }] });
  /** What is on disk while a test runs — the default mock always says 100 bytes. */
  let onDisk = 100;

  /** A failed task that knows both a stored link and the video's page. */
  const failedWithBoth = () => {
    useActiveDownloadsStore.getState().start({
      baseId: '1',
      title: 'My Video',
      thumbnail: '',
      slug: 'my-video',
    });
    useActiveDownloadsStore
      .getState()
      .setSource('1', { videoUrl: STORED, videoId: '1_720p', quality: '720p' });
    useActiveDownloadsStore.getState().fail('1', 'Download failed: the server answered 403');
  };

  beforeEach(() => {
    onDisk = 100;
    getInfoAsync.mockImplementation(() => Promise.resolve({ exists: onDisk > 0, size: onDisk }));
    getVideoDetail.mockReset();
  });

  afterEach(() => {
    getInfoAsync.mockImplementation(() => Promise.resolve({ exists: true, size: 100 }));
    useActiveDownloadsStore.setState({ tasks: {} });
  });

  const activeTask = () => useActiveDownloadsStore.getState().tasks['1'];

  it('does not register what an expired link brings back', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = { uri: FILE, status: 403 } as { uri: string };
    onDisk = 0;

    await expect(downloadVideo(opts)).rejects.toThrow('Download failed: the server answered 403');

    expect(activeTask()).toMatchObject({
      status: 'error',
      error: 'Download failed: the server answered 403',
    });
    expect(useDownloadedStore.getState().entries).toHaveLength(0);
    expect(deleteAsync).toHaveBeenCalledWith(FILE, { idempotent: true });
  });

  it('does not register an error page that was saved as the video', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = { uri: FILE, status: 404 } as { uri: string };
    onDisk = 312; // the body is there, it just is not a video

    await expect(downloadVideo(opts)).rejects.toThrow('Download failed: the server answered 404');

    expect(useDownloadedStore.getState().entries).toHaveLength(0);
    expect(deleteAsync).toHaveBeenCalledWith(FILE, { idempotent: true });
  });

  it('does not register an empty file', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    mockFS.downloadAsyncResult = { uri: FILE, status: 200 } as { uri: string };
    onDisk = 0;

    await expect(downloadVideo(opts)).rejects.toThrow('Download failed: the file is empty');

    expect(useDownloadedStore.getState().entries).toHaveLength(0);
  });

  /** A transfer that writes `bytes` and ends with the given answer. */
  const transfer = (status: number, bytes = 100) => {
    createDownloadResumable.mockImplementationOnce(() => {
      onDisk = bytes;
      return {
        downloadAsync: jest.fn().mockResolvedValue({ uri: FILE, status }),
        pauseAsync: jest.fn(),
        cancelAsync: jest.fn(),
      };
    });
  };

  it('registers a partial-content answer, which is what a resumed download ends with', async () => {
    useActiveDownloadsStore.getState().start({ baseId: '1', title: 'My Video', thumbnail: '' });
    onDisk = 0;
    transfer(206);

    await expect(downloadVideo(opts)).resolves.toMatchObject({ uri: FILE, size: 100 });

    expect(useDownloadedStore.getState().entries).toHaveLength(1);
    expect(deleteAsync).not.toHaveBeenCalled();
  });

  it('retries a dead link with a fresh one taken from the video page', async () => {
    failedWithBoth();
    getVideoDetail.mockResolvedValue(page(FRESH));
    // Resuming from the stored link is what the dead link answers; only the
    // fresh download that follows gets the video.
    mockFS.downloadAsyncResult = { uri: FILE, status: 403 } as { uri: string };
    onDisk = 0;
    transfer(200);

    await expect(retryDownload('1')).resolves.toBe(true);

    expect(getVideoDetail).toHaveBeenCalledWith('https://rule34video.com/video/1/my-video/');
    expect(createDownloadResumable).toHaveBeenCalledWith(
      FRESH,
      FILE,
      expect.anything(),
      expect.anything()
    );
    expect(useDownloadedStore.getState().entries[0]).toMatchObject({
      videoId: '1_720p',
      size: 100,
    });
  });

  it('falls back to the stored link when the page cannot be fetched', async () => {
    failedWithBoth();
    getVideoDetail.mockRejectedValue(new Error('offline'));
    onDisk = 0; // nothing to resume: this is the fresh download itself
    transfer(200);

    await expect(retryDownload('1')).resolves.toBe(true);

    expect(createDownloadResumable).toHaveBeenCalledWith(
      STORED,
      FILE,
      expect.anything(),
      expect.anything()
    );
    expect(useDownloadedStore.getState().entries).toHaveLength(1);
  });

  it('stays failed with the page’s error when there is no stored link either', async () => {
    useActiveDownloadsStore.getState().start({
      baseId: '1',
      title: 'My Video',
      thumbnail: '',
      slug: 'my-video',
    });
    useActiveDownloadsStore.getState().fail('1', 'network down');
    getVideoDetail.mockRejectedValue(new Error('offline'));
    onDisk = 0;

    await expect(retryDownload('1')).resolves.toBe(false);

    expect(activeTask()).toMatchObject({ status: 'error', error: 'offline' });
  });
});
