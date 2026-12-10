import { renderHook } from '@testing-library/react-native';

import { saveDownloadMetadata } from '@/lib/download';

import { useVideoDownload } from './use-video-download';

const WRITTEN = 'file:///documents/downloads/test.mp4';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  // The file a transfer wrote is there, with its bytes; no folder or older file is.
  getInfoAsync: jest
    .fn()
    .mockImplementation((uri: string) =>
      Promise.resolve(uri === WRITTEN ? { exists: true, size: 1024 } : { exists: false })
    ),
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  createDownloadResumable: jest.fn().mockReturnValue({
    downloadAsync: jest.fn().mockResolvedValue({
      uri: WRITTEN,
    }),
  }),
}));

jest.mock('./use-download-settings', () => ({
  useDownloadSettings: () => ({ downloadPath: 'downloads' }),
}));

jest.mock('@/lib/download', () => ({
  saveDownloadMetadata: jest.fn().mockResolvedValue(undefined),
}));

describe('useVideoDownload', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns initial state', async () => {
    const { result } = await renderHook(() =>
      useVideoDownload({
        videoUrl: 'https://example.com/video.mp4',
        videoId: '123',
      })
    );

    expect(result.current.isDownloading).toBe(false);
    expect(result.current.downloadProgress).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it('does not download when videoUrl is empty', async () => {
    const { result } = await renderHook(() =>
      useVideoDownload({
        videoUrl: '',
        videoId: '123',
      })
    );

    await result.current.handleDownload();

    expect(result.current.isDownloading).toBe(false);
  });

  it('persists uploader info in the saved metadata', async () => {
    const { result } = await renderHook(() =>
      useVideoDownload({
        videoUrl: 'https://example.com/video.mp4',
        videoId: '123_720p',
        videoTitle: 'My Video',
        videoUploader: 'TestUser',
        videoUploaderMemberId: '99999',
      })
    );

    await result.current.handleDownload();

    expect(saveDownloadMetadata).toHaveBeenCalledTimes(1);
    const saved = (saveDownloadMetadata as jest.Mock).mock.calls[0][0];
    expect(saved.videoId).toBe('123_720p');
    expect(saved.uploader).toBe('TestUser');
    expect(saved.uploaderMemberId).toBe('99999');
  });

  it('keeps what the page says with the download', async () => {
    const { result } = await renderHook(() =>
      useVideoDownload({
        videoUrl: 'https://example.com/video.mp4',
        videoId: '123_720p',
        videoTitle: 'My Video',
        videoDetail: {
          id: '123',
          slug: 'my-video',
          title: 'My Video',
          thumbnail: '',
          duration: '1:00',
          views: '10',
          rating: '4.5',
          formats: [{ quality: '720p', url: 'https://example.com/video.mp4', ext: 'mp4' }],
          tags: [{ id: '7', name: 'tag' }],
          categories: ['3D'],
          artists: [],
          uploader: 'TestUser',
          description: 'From the page.',
        },
      })
    );

    await result.current.handleDownload();

    const saved = (saveDownloadMetadata as jest.Mock).mock.calls[0][0];
    // Not the addresses (the file is what was downloaded) nor what the record
    // already holds (its title, its uploader).
    expect(saved.detail).toEqual({
      duration: '1:00',
      views: '10',
      rating: '4.5',
      previewUrl: undefined,
      tags: [{ id: '7', name: 'tag' }],
      categories: ['3D'],
      artists: [],
      description: 'From the page.',
    });
  });
});
