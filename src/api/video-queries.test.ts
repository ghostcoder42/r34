import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { useMemberVideos, useModelVideos, useVideoDetail, useVideos } from './video-queries';

const fixturesDir = join(__dirname, '..', '..', '__mocks__', 'fixtures');
const loadFixture = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8');

jest.mock('@/lib/r34/scraper', () => {
  const actual = jest.requireActual('@/lib/r34/scraper');
  return {
    ...actual,
    fetchPage: jest.fn(),
  };
});

type Page = { data: { id: string }[]; nextCursor?: number };

const getFetchPage = () =>
  (jest.requireMock('@/lib/r34/scraper') as { fetchPage: jest.Mock }).fetchPage;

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

      expect(fetchPage).toHaveBeenCalledWith('https://rule34video.com/');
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

    it('returns empty result without fetching for search page >1 (AJAX-only)', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockClear();

      const result = await fetcher({ search: 'straight' }, { pageParam: 2 });

      expect(fetchPage).not.toHaveBeenCalled();
      expect(result).toEqual({ data: [], nextCursor: undefined });
    });

    it('search page 1 parses results but exposes no nextCursor', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockClear();
      fetchPage.mockResolvedValueOnce(loadFixture('video-list-search.html'));

      const result = await fetcher({ search: 'zone' }, { pageParam: 1 });

      expect(fetchPage).toHaveBeenCalledTimes(1);
      expect(result.data.length).toBeGreaterThan(0);
      expect(result.nextCursor).toBeUndefined();
    });

    it('category (search-backed) page 1 returns no nextCursor', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockClear();
      fetchPage.mockResolvedValueOnce(loadFixture('video-list-search.html'));

      const result = await fetcher({ category: 'gay' }, { pageParam: 1 });

      expect(result.nextCursor).toBeUndefined();
    });
  });

  describe('useVideoDetail fetcher', () => {
    it('fetches and parses video detail', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('video-detail.html'));

      const fetcher = useVideoDetail.fetcher as (vars: unknown) => Promise<unknown>;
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

      expect(fetchPage).toHaveBeenCalledWith('https://rule34video.com/models/jackerman/1/');
      expect(result).toEqual({
        data: expect.arrayContaining([expect.objectContaining({ id: '4757891' })]),
        nextCursor: 2,
      });
    });

    it('stops after the last page', async () => {
      const fetchPage = getFetchPage();
      fetchPage.mockResolvedValueOnce(loadFixture('site-list-single.html'));

      const result = await fetcher({ modelSlug: 'jackerman' }, { pageParam: 2 });

      expect(fetchPage).toHaveBeenCalledWith('https://rule34video.com/models/jackerman/2/');
      expect(result.data.length).toBeGreaterThan(0);
      expect(result.nextCursor).toBeUndefined();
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

      expect(fetchPage).toHaveBeenCalledWith('https://rule34video.com/members/26564/');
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
        'https://rule34video.com/members/26564/?from_videos=121'
      );
      expect(result.data.map((v) => v.id)).toEqual(['3055385']);
      expect(result.nextCursor).toBeUndefined();
    });
  });
});
