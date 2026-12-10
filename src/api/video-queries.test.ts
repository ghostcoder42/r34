import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { useMemberVideos, useModelVideos, useVideoDetail, useVideos } from './video-queries';

const fixturesDir = join(__dirname, '..', '..', '__mocks__', 'fixtures');
const loadFixture = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8');

jest.mock('@/lib/r34/detail-cache', () => ({
  rememberVideoDetail: jest.fn(),
  recalledVideoDetail: jest.fn(),
}));

jest.mock('@/lib/r34/scraper', () => {
  const actual = jest.requireActual('@/lib/r34/scraper');
  return {
    ...actual,
    fetchPage: jest.fn(),
  };
});

type Page = { data: { id: string }[]; nextCursor?: number; total?: number };

const getFetchPage = () =>
  (jest.requireMock('@/lib/r34/scraper') as { fetchPage: jest.Mock }).fetchPage;

const getRemember = () =>
  (jest.requireMock('@/lib/r34/detail-cache') as { rememberVideoDetail: jest.Mock })
    .rememberVideoDetail;

describe('video-queries', () => {
  describe('useVideos fetcher', () => {
    const fetcher = useVideos.fetcher as (
      vars: unknown,
      context: { pageParam: unknown }
    ) => Promise<Page>;

    it('fetches and parses video list', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));

      const result = await fetcher({}, { pageParam: 1 });

      expect(fetchPage).toHaveBeenCalledWith('https://rule34video.com/?temp_skip_items=tag:0');
      expect(result).toEqual({
        data: expect.arrayContaining([expect.objectContaining({ id: '4757891' })]),
        nextCursor: 2,
      });
    });

    it('returns undefined nextCursor when no videos', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('empty.html'));

      const result = await fetcher({}, { pageParam: 1 });

      expect(result).toEqual({
        data: [],
        nextCursor: undefined,
      });
    });
  });

  describe('useVideos fetcher pagination', () => {
    const fetcher = useVideos.fetcher as (
      vars: unknown,
      context: { pageParam: unknown }
    ) => Promise<Page>;

    it('fetches numbered search pages', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));

      const result = await fetcher({ search: 'straight' }, { pageParam: 2 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/search/straight/2/?temp_skip_items=tag:0'
      );
      expect(result.data.length).toBeGreaterThan(0);
      expect(result.nextCursor).toBe(3);
    });

    it('offers the next page of a search only while the page links on', async () => {
      const fetchPage = getFetchPage();

      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));
      expect((await fetcher({ search: 'zone' }, { pageParam: 1 })).nextCursor).toBe(2);

      // The last page still has videos, but no forward link.
      fetchPage.mockResolvedValueOnce(loadFixture('site-list-single.html'));
      const last = await fetcher({ search: 'zone' }, { pageParam: 2 });

      expect(last.data.length).toBeGreaterThan(0);
      expect(last.nextCursor).toBeUndefined();
    });

    it('pages through a category (search-backed) under its slug', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));

      const result = await fetcher({ category: 'Ben 10' }, { pageParam: 2 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/search/ben-10/2/?temp_skip_items=tag:0'
      );
      expect(result.nextCursor).toBe(3);
    });
  });

  describe('useVideoDetail fetcher', () => {
    const fetcher = useVideoDetail.fetcher as (vars: unknown) => Promise<unknown>;

    beforeEach(() => getRemember().mockClear());

    it('fetches and parses video detail', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('video-detail.html'));

      const result = await fetcher({
        id: '4406161',
        slug: 'starfire-quick-hot-encounter',
      });

      expect(result).toEqual(
        expect.objectContaining({
          id: '4406161',
          slug: 'starfire-quick-hot-encounter',
        })
      );
    });

    it("remembers the page it loaded, for when the site's own is gone", async () => {
      getFetchPage().mockResolvedValueOnce(loadFixture('video-detail.html'));

      const result = await fetcher({
        id: '4406161',
        slug: 'starfire-quick-hot-encounter',
      });

      expect(getRemember()).toHaveBeenCalledTimes(1);
      expect(getRemember()).toHaveBeenCalledWith(result);
    });
  });

  describe('useModelVideos fetcher', () => {
    const fetcher = useModelVideos.fetcher as (
      vars: unknown,
      context: { pageParam: unknown }
    ) => Promise<Page>;

    it('fetches model videos', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));

      const result = await fetcher({ modelSlug: 'jackerman' }, { pageParam: 1 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/models/jackerman/1/?temp_skip_items=tag:0'
      );
      expect(result).toEqual({
        data: expect.arrayContaining([expect.objectContaining({ id: '4757891' })]),
        nextCursor: 2,
        total: 459,
      });
    });

    it('stops after the last page', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list-single.html'));

      const result = await fetcher({ modelSlug: 'jackerman' }, { pageParam: 2 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/models/jackerman/2/?temp_skip_items=tag:0'
      );
      expect(result.data.length).toBeGreaterThan(0);
      expect(result.nextCursor).toBeUndefined();
    });

    it('brings the count the site gives the whole list', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list.html'));

      const result = await fetcher({ modelSlug: 'jackerman' }, { pageParam: 1 });

      // 23 of them are on the page; the heading says how many there are.
      expect(result.data.length).toBeLessThan(result.total as number);
      expect(result.total).toBe(459);
    });
  });

  describe('useMemberVideos fetcher', () => {
    const fetcher = useMemberVideos.fetcher as (
      vars: unknown,
      context: { pageParam: unknown }
    ) => Promise<Page>;

    it("fetches a member's uploaded videos from their profile page", async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-member.html'));

      const result = await fetcher({ memberId: '26564' }, { pageParam: 1 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/members/26564/?temp_skip_items=tag:0'
      );
      expect(result).toEqual({
        // Only the uploads: the profile also lists the member's favourites.
        data: [
          expect.objectContaining({ id: '4759547' }),
          expect.objectContaining({ id: '4759529' }),
        ],
        nextCursor: 2,
      });
    });

    it('pages with ?from_videos=N and stops after the last uploads page', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-member-last.html'));

      const result = await fetcher({ memberId: '26564' }, { pageParam: 121 });

      expect(fetchPage).toHaveBeenCalledWith(
        'https://rule34video.com/members/26564/?from_videos=121&temp_skip_items=tag:0'
      );
      expect(result.data.map((v) => v.id)).toEqual(['3055385']);
      expect(result.nextCursor).toBeUndefined();
    });
  });
});
