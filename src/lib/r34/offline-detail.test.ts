import type { DownloadDetail, DownloadMetadata } from '@/lib/download';
import type { VideoDetail } from '@/lib/r34/types';

import { pageDetailOf, toOfflineDetail } from './offline-detail';

const page = (): VideoDetail => ({
  id: '123',
  slug: 'test-video',
  title: 'Test Video',
  thumbnail: 'https://example.com/t.jpg',
  duration: '10:00',
  views: '1000',
  rating: '4.5',
  previewUrl: 'https://example.com/p.mp4',
  formats: [{ quality: '720p', url: 'https://cdn.example/123_720.mp4', ext: 'mp4' }],
  tags: [{ id: '1', name: 'tag one' }],
  categories: ['3D'],
  artists: [{ name: 'Artist', slug: 'artist' }],
  uploader: 'Uploader',
  uploaderMemberId: '55',
  description: 'A description.',
});

const meta = (overrides: Partial<DownloadMetadata> = {}): DownloadMetadata => ({
  videoId: '123_720p',
  title: 'Test Video',
  thumbnail: 'https://example.com/t.jpg',
  uri: 'file:///videos/123_720p.mp4',
  size: 1024,
  quality: '720p',
  downloadedAt: 1000,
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

describe('toOfflineDetail', () => {
  it('maps the downloaded item onto a minimal VideoDetail', () => {
    const detail = toOfflineDetail(meta({ slug: 'test-video' }), '123');

    expect(detail.id).toBe('123');
    expect(detail.slug).toBe('test-video');
    expect(detail.title).toBe('Test Video');
    expect(detail.thumbnail).toBe('https://example.com/t.jpg');
    expect(detail.formats).toEqual([
      { url: 'file:///videos/123_720p.mp4', quality: '720p', ext: 'mp4' },
    ]);
  });

  it('falls back to an empty slug when the record has none (old downloads)', () => {
    const detail = toOfflineDetail(meta({ slug: undefined }), '123');

    expect(detail.slug).toBe('');
  });

  it('omits rich metadata that is unavailable offline', () => {
    const detail = toOfflineDetail(meta(), '123');

    expect(detail.tags).toEqual([]);
    expect(detail.categories).toEqual([]);
    expect(detail.artists).toEqual([]);
    expect(detail.uploader).toBeUndefined();
    expect(detail.description).toBeUndefined();
  });
});
