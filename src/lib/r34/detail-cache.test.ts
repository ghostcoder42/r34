jest.mock('@/lib/storage', () => {
  const store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? JSON.parse(store[key]) : null),
    setItem: (key: string, value: unknown) => {
      store[key] = JSON.stringify(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    __store: store,
  };
});

const mockStorage: Record<string, string> = jest.requireMock('@/lib/storage').__store;

import { recalledVideoDetail, rememberVideoDetail } from './detail-cache';
import type { VideoDetail } from './types';

const page = (id: string): VideoDetail => ({
  id,
  slug: `slug-${id}`,
  title: `Video ${id}`,
  thumbnail: '',
  duration: '',
  views: '',
  rating: '',
  formats: [{ url: `https://cdn.example/${id}_720p.mp4`, quality: '720p', ext: 'mp4' }],
  tags: [{ id: 'tag', name: 'Tag' }],
  categories: ['Category'],
  artists: [],
});

beforeEach(() => {
  for (const key of Object.keys(mockStorage)) delete mockStorage[key];
});

describe('detail-cache', () => {
  it('has nothing for a video whose page was never loaded', () => {
    expect(recalledVideoDetail('1')).toBeNull();
  });

  it('gives back the page loaded for that video, stream addresses included', () => {
    rememberVideoDetail(page('1'));
    rememberVideoDetail(page('2'));

    expect(recalledVideoDetail('1')).toEqual(page('1'));
    expect(recalledVideoDetail('2')).toEqual(page('2'));
  });

  it("doesn't store a page without a video — it would wipe the addresses saved earlier", () => {
    rememberVideoDetail(page('1'));

    // What the site answers for a removed video: a title, no formats.
    rememberVideoDetail({ ...page('1'), title: 'Removed', formats: [] });

    expect(recalledVideoDetail('1')).toEqual(page('1'));
  });

  it('replaces the page of a video saved again', () => {
    rememberVideoDetail(page('1'));
    const reloaded: VideoDetail = {
      ...page('1'),
      formats: [{ url: 'https://cdn.example/1_360p.mp4', quality: '360p', ext: 'mp4' }],
    };

    rememberVideoDetail(reloaded);

    expect(recalledVideoDetail('1')).toEqual(reloaded);
  });

  it('forgets the oldest pages once more than the limit are kept', () => {
    for (let n = 1; n <= 200; n++) rememberVideoDetail(page(String(n)));
    rememberVideoDetail(page('201'));

    expect(recalledVideoDetail('1')).toBeNull();
    expect(recalledVideoDetail('2')).toEqual(page('2'));
    expect(recalledVideoDetail('201')).toEqual(page('201'));
  });

  it('counts a page saved again as the newest, so it outlives newer ones', () => {
    for (let n = 1; n <= 100; n++) rememberVideoDetail(page(String(n)));
    rememberVideoDetail(page('1'));
    for (let n = 101; n <= 201; n++) rememberVideoDetail(page(String(n)));

    expect(recalledVideoDetail('2')).toBeNull();
    expect(recalledVideoDetail('1')).toEqual(page('1'));
  });

  it('ignores an entry that is not a page', () => {
    mockStorage.video_detail_1 = '"not a page"';
    mockStorage.video_detail_2 = '{"id":"2","formats":"broken"}';

    expect(recalledVideoDetail('1')).toBeNull();
    expect(recalledVideoDetail('2')).toBeNull();
  });
});
