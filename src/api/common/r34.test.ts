import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { r34Client } from './r34';

const fixturesDir = join(__dirname, '..', '..', '..', '__mocks__', 'fixtures');
const loadFixture = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8');

jest.mock('@/lib/r34/detail-cache', () => ({
  rememberVideoDetail: jest.fn(),
  recalledVideoDetail: jest.fn(),
}));

jest.mock('@/lib/r34/scraper', () => {
  const actual = jest.requireActual('@/lib/r34/scraper');
  return { ...actual, fetchPage: jest.fn() };
});

const { fetchPage } = jest.requireMock('@/lib/r34/scraper') as { fetchPage: jest.Mock };
const { rememberVideoDetail } = jest.requireMock('@/lib/r34/detail-cache') as {
  rememberVideoDetail: jest.Mock;
};

beforeEach(() => {
  fetchPage.mockClear();
  rememberVideoDetail.mockClear();
});

describe('r34Client', () => {
  describe('search', () => {
    it('fetches the search URL and returns parsed videos', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-list-search.html'));
      const result = await r34Client.search({ query: 'zone' });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/search/zone/?temp_skip_items=tag:0'
      );
      expect(result.data.length).toBeGreaterThan(0);
      expect(result.data[0]).toEqual(expect.objectContaining({ id: '3064849' }));
    });

    it('encodes the query the way the site does', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-list-search.html'));
      await r34Client.search({ query: 'big breasts' });

      // A dash, not "%20": the site answers that with a 403.
      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/search/big-breasts/?temp_skip_items=tag:0'
      );
    });

    it('fetches numbered pages', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));
      const result = await r34Client.search({ query: 'zone', page: 2 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/search/zone/2/?temp_skip_items=tag:0'
      );
      expect(result.nextCursor).toBe(3);
    });

    // The site's pager replaces its forward link on the last page; the lists
    // used to run one page past their end and surface a 404.
    it.each([
      ['a page that links on', 'site-list.html', 2],
      ['the last page', 'site-list-single.html', undefined],
    ])('offers the next page only on %s', async (_name, fixture, nextCursor) => {
      const page = loadFixture(fixture);
      fetchPage.mockResolvedValueOnce(page).mockResolvedValueOnce(page);

      expect((await r34Client.search({ query: 'zone' })).nextCursor).toBe(nextCursor);
      expect((await r34Client.getByTag({ tag: '12345' })).nextCursor).toBe(nextCursor);
    });
  });

  describe('getByTag', () => {
    it('fetches the tag URL and returns parsed videos', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-list-tag.html'));
      const result = await r34Client.getByTag({ tag: '12345' });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/tags/12345/1/?temp_skip_items=tag:0'
      );
      expect(result.data[0]).toEqual(expect.objectContaining({ id: '4398873' }));
    });
  });

  describe('getVideoDetail', () => {
    it('parses id and slug from the canonical video URL', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-detail.html'));
      const result = await r34Client.getVideoDetail(
        'https://rule34video.com/video/4406161/starfire-quick-hot-encounter/'
      );

      expect(result.id).toBe('4406161');
      expect(result.slug).toBe('starfire-quick-hot-encounter');
    });

    it('returns parsed rich metadata', async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-detail.html'));
      const result = await r34Client.getVideoDetail(
        'https://rule34video.com/video/4406161/starfire-quick-hot-encounter/'
      );

      expect(result.uploader).toBe('TestUser');
      expect(result.uploaderMemberId).toBe('99999');
      expect(result.artists).toEqual([
        { name: 'Starfire', slug: 'starfire' },
        { name: 'OpenNSFW (VA)', slug: 'opennsfw' },
      ]);
      expect(result.formats.length).toBeGreaterThan(0);
    });

    it("remembers the page it loaded, for when the site's own is gone", async () => {
      fetchPage.mockResolvedValueOnce(loadFixture('video-detail.html'));
      const result = await r34Client.getVideoDetail(
        'https://rule34video.com/video/4406161/starfire-quick-hot-encounter/'
      );

      expect(rememberVideoDetail).toHaveBeenCalledTimes(1);
      expect(rememberVideoDetail).toHaveBeenCalledWith(result);
    });
  });
});
