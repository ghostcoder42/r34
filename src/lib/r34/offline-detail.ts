import type { DownloadDetail, DownloadMetadata } from '@/lib/download';

import type { VideoDetail } from './types';

type TextKey =
  | 'slug'
  | 'title'
  | 'thumbnail'
  | 'duration'
  | 'views'
  | 'rating'
  | 'description'
  | 'previewUrl';

type ListEntry = {
  slug?: string;
  title?: string;
  thumbnail?: string;
  duration?: string;
};

export type LocalVideoSources = {
  /** The page as the app last managed to load it (see detail-cache). */
  saved?: VideoDetail | null;
  /** A downloaded copy, with whatever was known about the video when it was made. */
  downloaded?: DownloadMetadata | null;
  /** The video's history and favourites entries. */
  entries?: ReadonlyArray<ListEntry | null | undefined>;
};

/** What a download keeps of a video's page, beyond what its record already holds. */
export function pageDetailOf(detail: VideoDetail): DownloadDetail {
  const { duration, views, rating, previewUrl, tags, categories, artists, description } = detail;
  return { duration, views, rating, previewUrl, tags, categories, artists, description };
}

/**
 * All the app still knows about a video once its page can't be had: the saved
 * page, the download record and the history / favourites entries, each field
 * taken from whichever has it — in the shape the post screen renders.
 *
 * A download owns `formats`: its file is what plays, whatever addresses the
 * saved page still lists. There is nothing to return without a saved page or
 * a download — a list entry alone has nothing to play, and the screen then
 * does better with its error and retry.
 */
export function toLocalDetail(id: string, sources: LocalVideoSources): VideoDetail | null {
  const { saved, downloaded, entries = [] } = sources;
  if (!saved && !downloaded) return null;

  // Both the saved page and the download's come from storage, where a list
  // may be missing altogether.
  const list = <T>(value: ReadonlyArray<T> | undefined): T[] =>
    Array.isArray(value) ? [...value] : [];

  const detail: VideoDetail = {
    id,
    slug: '',
    title: '',
    thumbnail: '',
    duration: '',
    views: '',
    rating: '',
    formats: [],
    ...saved,
    tags: list(saved?.tags),
    categories: list(saved?.categories),
    artists: list(saved?.artists),
  };
  // A field the app already has is kept: the sources are tried in order, and
  // each only fills what is still missing.
  const text = (key: TextKey, value: string | undefined) => {
    if (!detail[key] && value) detail[key] = value;
  };

  if (downloaded) {
    text('slug', downloaded.slug);
    text('title', downloaded.title);
    text('thumbnail', downloaded.thumbnail);
    detail.uploader = detail.uploader || downloaded.uploader || undefined;
    detail.uploaderMemberId = detail.uploaderMemberId || downloaded.uploaderMemberId || undefined;
    // What the page said when the download was made.
    const page = downloaded.detail;
    if (page) {
      text('duration', page.duration);
      text('views', page.views);
      text('rating', page.rating);
      text('previewUrl', page.previewUrl);
      text('description', page.description);
      const tags = list(page.tags);
      const categories = list(page.categories);
      const artists = list(page.artists);
      if (!detail.tags.length && tags.length) detail.tags = tags;
      if (!detail.categories.length && categories.length) detail.categories = categories;
      if (!detail.artists.length && artists.length) detail.artists = artists;
    }
    detail.formats = [{ url: downloaded.uri, quality: downloaded.quality, ext: 'mp4' }];
  }

  for (const entry of entries) {
    if (!entry) continue;
    text('slug', entry.slug);
    text('title', entry.title);
    text('thumbnail', entry.thumbnail);
    text('duration', entry.duration);
  }
  return detail;
}
