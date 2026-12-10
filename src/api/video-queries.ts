import { rememberVideoDetail } from '@/lib/r34/detail-cache';
import {
  buildListUrl,
  buildVideoUrl,
  fetchPage,
  hasNextListPage,
  parseListTotal,
  parseMemberVideoList,
  parseVideoDetail,
  parseVideoList,
} from '@/lib/r34/scraper';
import type { VideoDetail, VideoListItem, VideoListParams } from '@/lib/r34/types';
import { createInfiniteQuery, createQuery } from 'react-query-kit';

type UseVideosVariables = VideoListParams;

export const useVideos = createInfiniteQuery<
  { data: VideoListItem[]; nextCursor?: number },
  UseVideosVariables,
  Error
>({
  queryKey: ['videos'],
  initialPageParam: 1,
  fetcher: async (variables, { pageParam }) => {
    const page = pageParam as number;
    const url = buildListUrl({
      page,
      search: variables.search,
      model: variables.model,
      tags: variables.tags,
      category: variables.category,
    });

    // null URL => this page has no fetchable address.
    if (!url) {
      return { data: [], nextCursor: undefined };
    }

    try {
      const html = await fetchPage(url);
      const videos = parseVideoList(html);
      // Only offer a next page if the site exposes a URL for page+1 and this
      // page links on to it (rel="next").
      const nextUrl = buildListUrl({
        page: page + 1,
        search: variables.search,
        model: variables.model,
        tags: variables.tags,
        category: variables.category,
      });
      return {
        data: videos,
        nextCursor: nextUrl && hasNextListPage(html) ? page + 1 : undefined,
      };
    } catch (e) {
      console.warn('[useVideos] fetch failed:', url, (e as Error)?.message ?? e);
      throw e;
    }
  },
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

export const useVideoDetail = createQuery<VideoDetail, { id: string; slug: string }, Error>({
  queryKey: ['video'],
  fetcher: async (variables) => {
    const url = buildVideoUrl(variables.id, variables.slug);
    const html = await fetchPage(url);
    const detail = parseVideoDetail(html, variables.id, variables.slug);
    // For when this page is gone later: it is the only place the stream
    // addresses are published (see detail-cache).
    rememberVideoDetail(detail);
    return detail;
  },
  // The fetcher already times out after 12s; with the default 3 retries a
  // dead network keeps the post screen spinning for ~48s+ before the error
  // state appears, which reads as a freeze. Fail once, let the user retry.
  retry: 0,
});

export const useModelVideos = createInfiniteQuery<
  // `total` is the site's count for the whole list (see parseListTotal), so the
  // header need not show how much of it happens to be loaded.
  { data: VideoListItem[]; nextCursor?: number; total?: number },
  { modelSlug: string },
  Error
>({
  queryKey: ['modelVideos'],
  initialPageParam: 1,
  fetcher: async (variables, { pageParam }) => {
    const page = pageParam as number;
    const url = buildListUrl({ page, model: variables.modelSlug });
    if (!url) return { data: [], nextCursor: undefined };

    const html = await fetchPage(url);
    const videos = parseVideoList(html);

    return {
      data: videos,
      nextCursor: hasNextListPage(html) ? page + 1 : undefined,
      total: parseListTotal(html),
    };
  },
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});

export const useMemberVideos = createInfiniteQuery<
  { data: VideoListItem[]; nextCursor?: number },
  { memberId: string },
  Error
>({
  queryKey: ['memberVideos'],
  initialPageParam: 1,
  fetcher: async (variables, { pageParam }) => {
    const page = pageParam as number;
    const url = buildListUrl({ member: variables.memberId, page });
    if (!url) return { data: [], nextCursor: undefined };

    // The profile page is a different template from the other lists, and it
    // stacks the member's favourites under their uploads — only the uploads
    // block is this author's work.
    const html = await fetchPage(url);
    const { videos, hasNextPage } = parseMemberVideoList(html);

    return { data: videos, nextCursor: hasNextPage ? page + 1 : undefined };
  },
  getNextPageParam: (lastPage) => lastPage.nextCursor,
});
