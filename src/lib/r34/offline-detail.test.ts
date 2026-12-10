import type { DownloadDetail, DownloadMetadata } from '@/lib/download';
import type { VideoDetail } from '@/lib/r34/types';

import { pageDetailOf, toLocalDetail } from './offline-detail';

const LOCAL_720P = { url: 'file:///videos/123_720p.mp4', quality: '720p', ext: 'mp4' };
const SAVED_720P = 'https://cdn.example/123_720.mp4';

const page = (overrides: Partial<VideoDetail> = {}): VideoDetail => ({
  id: '123',
  slug: 'test-video',
  title: 'Test Video',
  thumbnail: 'https://example.com/t.jpg',
  duration: '10:00',
  views: '1000',
  rating: '4.5',
  previewUrl: 'https://example.com/p.mp4',
  formats: [{ quality: '720p', url: SAVED_720P, ext: 'mp4' }],
  tags: [{ id: '1', name: 'tag one' }],
  categories: ['3D'],
  artists: [{ name: 'Artist', slug: 'artist' }],
  uploader: 'Uploader',
  uploaderMemberId: '55',
  description: 'A description.',
  ...overrides,
});

const meta = (overrides: Partial<DownloadMetadata> = {}): DownloadMetadata => ({
  videoId: '123_720p',
  title: 'Test Video',
  thumbnail: 'https://example.com/t.jpg',
  uri: LOCAL_720P.url,
  size: 1024,
  quality: '720p',
  downloadedAt: 1000,
  slug: 'test-video',
  ...overrides,
});

describe('pageDetailOf', () => {
  it('keeps what the page says beyond the fields the download record already holds', () => {
    const kept: DownloadDetail = pageDetailOf(page());

    expect(kept).toEqual({
      duration: '10:00',
      views: '1000',
      rating: '4.5',
      previewUrl: 'https://example.com/p.mp4',
      tags: [{ id: '1', name: 'tag one' }],
      categories: ['3D'],
      artists: [{ name: 'Artist', slug: 'artist' }],
      description: 'A description.',
    });
  });
});

describe('toLocalDetail', () => {
  it('has nothing to give without a saved page or a download', () => {
    expect(toLocalDetail('123', {})).toBeNull();
    // A list entry alone has nothing to play.
    expect(
      toLocalDetail('123', { entries: [{ slug: 'test-video', title: 'Test Video' }] })
    ).toBeNull();
  });

  it('builds the page from a download made before pages were kept with them', () => {
    const detail = toLocalDetail('123', {
      downloaded: meta({ uploader: 'Uploader', uploaderMemberId: '55' }),
    });

    expect(detail).toEqual({
      id: '123',
      slug: 'test-video',
      title: 'Test Video',
      thumbnail: 'https://example.com/t.jpg',
      duration: '',
      views: '',
      rating: '',
      formats: [LOCAL_720P],
      tags: [],
      categories: [],
      artists: [],
      uploader: 'Uploader',
      uploaderMemberId: '55',
    });
  });

  it('shows what the page said when the download was made', () => {
    const detail = toLocalDetail('123', {
      downloaded: meta({ detail: pageDetailOf(page({ tags: [], description: undefined })) }),
    });

    expect(detail?.tags).toEqual([]);
    expect(detail?.categories).toEqual(['3D']);
    expect(detail?.artists).toEqual([{ name: 'Artist', slug: 'artist' }]);
    expect(detail?.views).toBe('1000');
    expect(detail?.duration).toBe('10:00');
    expect(detail?.description).toBeUndefined();
    expect(detail?.formats).toEqual([LOCAL_720P]);
  });

  it("takes the saved page as it is, and from the download only what it doesn't say", () => {
    const detail = toLocalDetail('123', {
      saved: page({ tags: [], uploader: undefined, uploaderMemberId: undefined }),
      downloaded: meta({
        uploader: 'Uploader',
        uploaderMemberId: '55',
        detail: pageDetailOf(page()),
      }),
    });

    // The saved page has no tags; the download's page does.
    expect(detail?.tags).toEqual([{ id: '1', name: 'tag one' }]);
    expect(detail?.categories).toEqual(['3D']);
    expect(detail?.uploader).toBe('Uploader');
    expect(detail?.uploaderMemberId).toBe('55');
    expect(detail?.formats).toEqual([LOCAL_720P]);
  });

  it("keeps the saved page's own values ahead of the download's", () => {
    const detail = toLocalDetail('123', {
      saved: page({ title: 'Newer title', tags: [{ id: '2', name: 'saved tag' }] }),
      downloaded: meta({ title: 'Older title', detail: pageDetailOf(page()) }),
    });

    expect(detail?.title).toBe('Newer title');
    expect(detail?.tags).toEqual([{ id: '2', name: 'saved tag' }]);
  });

  it("plays the saved page's stream when there is no download", () => {
    const detail = toLocalDetail('123', { saved: page() });

    expect(detail?.formats).toEqual([{ quality: '720p', url: SAVED_720P, ext: 'mp4' }]);
  });

  it("fills what's missing from the history and favourites entries", () => {
    const detail = toLocalDetail('123', {
      downloaded: meta({ slug: undefined, thumbnail: '' }),
      entries: [
        null,
        {
          slug: 'from-history',
          title: 'History title',
          thumbnail: 'https://example.com/h.jpg',
          duration: '5:00',
        },
      ],
    });

    expect(detail).toMatchObject({
      slug: 'from-history',
      thumbnail: 'https://example.com/h.jpg',
      duration: '5:00',
      // The record's own title is kept.
      title: 'Test Video',
    });
  });

  it('leaves the saved page as it was', () => {
    const saved = page({ tags: [] });

    toLocalDetail('123', { saved, downloaded: meta({ detail: pageDetailOf(page()) }) });

    expect(saved.tags).toEqual([]);
  });
});
