import { getInfoAsync } from 'expo-file-system/legacy';

import {
  clearAllDownloads,
  deleteDownload,
  getAllDownloads,
  getDownloadByVideoId,
  pruneDanglingDownloads,
  saveDownloadDetail,
  saveDownloadMetadata,
} from './index';

jest.mock('@/lib/storage', () => {
  const store: Record<string, string> = {};
  return {
    getItem: (key: string) => {
      const value = store[key];
      return value ? JSON.parse(value) : null;
    },
    setItem: (key: string, value: unknown) => {
      store[key] = JSON.stringify(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    storage: {
      set: (key: string, value: string) => {
        store[key] = value;
      },
      getString: (key: string) => store[key],
      getAllKeys: () => Object.keys(store),
      remove: (key: string) => {
        delete store[key];
      },
    },
  };
});

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

const mockMetadata = {
  videoId: '123',
  title: 'Test Video',
  thumbnail: 'https://example.com/thumb.jpg',
  uri: 'file:///downloads/test.mp4',
  size: 1024,
  quality: '720p',
  downloadedAt: Date.now(),
  slug: 'test-video',
  uploader: 'TestUser',
  uploaderMemberId: '99999',
};

describe('download', () => {
  beforeEach(async () => {
    await clearAllDownloads();
  });

  describe('getAllDownloads', () => {
    it('returns empty array initially', async () => {
      const downloads = await getAllDownloads();

      expect(downloads).toEqual([]);
    });

    it('returns saved downloads sorted by date', async () => {
      await saveDownloadMetadata({ ...mockMetadata, downloadedAt: 1000 });
      await saveDownloadMetadata({
        ...mockMetadata,
        videoId: '456',
        downloadedAt: 2000,
      });

      const downloads = await getAllDownloads();

      expect(downloads.length).toBe(2);
      expect(downloads[0].videoId).toBe('456');
    });
  });

  describe('pruneDanglingDownloads', () => {
    /** What looking at each file answers; a file not listed is gone. */
    const onDisk = new Map<string, object>();
    const GONE = { exists: false, uri: 'file:///gone', isDirectory: false };
    const whole = (uri: string) => ({ exists: true, uri, size: 1024, isDirectory: false });

    beforeEach(() => {
      onDisk.clear();
      (getInfoAsync as jest.Mock).mockImplementation(async (uri: string) => {
        const answer = onDisk.get(uri);
        if (answer instanceof Error) throw answer;
        return answer ?? GONE;
      });
    });

    afterEach(() => {
      (getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
    });

    it('keeps every record while every file is there', async () => {
      const uri = 'file:///downloads/a_720p.mp4';
      onDisk.set(uri, whole(uri));
      await saveDownloadMetadata({ ...mockMetadata, videoId: 'a_720p', uri });

      const kept = await pruneDanglingDownloads();

      expect(kept.map((entry) => entry.videoId)).toEqual(['a_720p']);
      expect(await getAllDownloads()).toHaveLength(1);
    });

    it('drops a record whose file is gone, and keeps the others', async () => {
      const there = 'file:///downloads/there_720p.mp4';
      onDisk.set(there, whole(there));
      await saveDownloadMetadata({
        ...mockMetadata,
        videoId: 'gone_720p',
        uri: 'file:///downloads/gone_720p.mp4',
      });
      await saveDownloadMetadata({ ...mockMetadata, videoId: 'there_720p', uri: there });

      const kept = await pruneDanglingDownloads();

      expect(kept.map((entry) => entry.videoId)).toEqual(['there_720p']);
      expect(await getDownloadByVideoId('gone_720p')).toBeNull();
      expect(await getDownloadByVideoId('there_720p')).not.toBeNull();
    });

    it('drops a record whose file is empty', async () => {
      const uri = 'file:///downloads/empty_720p.mp4';
      // What a download answered with an error page can leave behind.
      onDisk.set(uri, { exists: true, uri, size: 0, isDirectory: false });
      await saveDownloadMetadata({ ...mockMetadata, videoId: 'empty_720p', uri });

      expect(await pruneDanglingDownloads()).toEqual([]);
      expect(await getAllDownloads()).toEqual([]);
    });

    it('keeps a record whose file cannot be looked at', async () => {
      const uri = 'file:///downloads/busy_720p.mp4';
      onDisk.set(uri, new Error('EACCES'));
      await saveDownloadMetadata({ ...mockMetadata, videoId: 'busy_720p', uri });

      expect((await pruneDanglingDownloads()).map((entry) => entry.videoId)).toEqual(['busy_720p']);
      expect(await getDownloadByVideoId('busy_720p')).not.toBeNull();
    });

    it('keeps a record added while the files were being checked', async () => {
      await saveDownloadMetadata({
        ...mockMetadata,
        videoId: 'gone_720p',
        uri: 'file:///downloads/gone_720p.mp4',
      });
      // A download finishing in the middle of the check.
      (getInfoAsync as jest.Mock).mockImplementationOnce(async () => {
        await saveDownloadMetadata({ ...mockMetadata, videoId: 'new_720p' });
        return GONE;
      });

      await pruneDanglingDownloads();

      expect((await getAllDownloads()).map((entry) => entry.videoId)).toEqual(['new_720p']);
    });
  });

  describe('saveDownloadMetadata', () => {
    it('saves metadata', async () => {
      await saveDownloadMetadata(mockMetadata);

      const download = await getDownloadByVideoId('123');

      expect(download).toEqual(mockMetadata);
    });
  });

  describe('saveDownloadDetail', () => {
    const detail = {
      duration: '1:00',
      views: '10',
      rating: '',
      tags: [{ id: '7', name: 'tag' }],
      categories: ['3D'],
      artists: [],
      description: 'From the page.',
    };

    it('keeps the page next to the given downloads, the rest of each record as it was', async () => {
      await saveDownloadMetadata(mockMetadata);
      await saveDownloadMetadata({
        ...mockMetadata,
        videoId: '123_480p',
        quality: '480p',
        uri: 'file:///downloads/test_480p.mp4',
      });

      const updated = await saveDownloadDetail(['123', '123_480p', '123_360p'], detail);

      expect(updated.map((m) => [m.videoId, m.detail])).toEqual([
        ['123', detail],
        ['123_480p', detail],
      ]);
      expect(await getDownloadByVideoId('123_480p')).toMatchObject({
        quality: '480p',
        uri: 'file:///downloads/test_480p.mp4',
        uploader: 'TestUser',
        detail,
      });
    });

    it('has nothing to store when there is no such download', async () => {
      expect(await saveDownloadDetail(['123'], detail)).toEqual([]);
    });
  });

  describe('getDownloadByVideoId', () => {
    it('returns null for unknown videoId', async () => {
      const download = await getDownloadByVideoId('unknown');

      expect(download).toBeNull();
    });
  });

  describe('deleteDownload', () => {
    it('deletes download metadata', async () => {
      await saveDownloadMetadata(mockMetadata);
      await deleteDownload('123');

      const download = await getDownloadByVideoId('123');

      expect(download).toBeNull();
    });
  });

  describe('clearAllDownloads', () => {
    it('clears all downloads', async () => {
      await saveDownloadMetadata(mockMetadata);
      await saveDownloadMetadata({ ...mockMetadata, videoId: '456' });
      await clearAllDownloads();

      const downloads = await getAllDownloads();

      expect(downloads).toEqual([]);
    });
  });
});
