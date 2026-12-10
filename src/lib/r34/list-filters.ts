/**
 * The filters the site's own list pages take, in the form the app keeps them.
 *
 * Everything here mirrors the site's filter panel, parameter for parameter:
 * a video has one type and may have a source; a list can be narrowed by
 * quality, duration, upload date, uploader, category, tag or artist, and
 * ordered otherwise. The query built here is what every list request carries,
 * except a member's own page, which takes the skip list only.
 */

/** What the site files a video under. A video has exactly one of these. */
export const FILTER_TYPES = [
  { id: '2109', label: 'Straight' },
  { id: '192', label: 'Gay' },
  { id: '15', label: 'Futa' },
] as const;

/** Where a video comes from. Most videos have none, some have one. */
export const FILTER_SOURCES = [
  { id: '4747', label: 'Music' },
  { id: '1821', label: 'Iwara' },
] as const;

/** The site's `is_hd`: the least resolution a video must have. */
export const FILTER_QUALITIES = ['', '1', '2', '3'] as const;
/** The site's duration ranges, in seconds of the lower and upper bound. */
export const FILTER_DURATIONS = ['', '0-60', '60-300', '300-1200', '1200-'] as const;
/** The site's `post_date_from`: how far back a video may have been uploaded. */
export const FILTER_DATES = ['', '1', '2', '3', '4', '5', '6'] as const;
/** The site's `flag2`: by whether the uploader is verified. */
export const FILTER_UPLOADERS = ['', '1', '2'] as const;
/**
 * The site's `sort_by`. Empty is its own order (newest); the viewed and rated
 * orders each come for all time or a shorter period.
 */
export const FILTER_SORTS = [
  '',
  'video_viewed',
  'video_viewed_month',
  'video_viewed_week',
  'video_viewed_today',
  'rating',
  'rating_month',
  'rating_week',
  'rating_today',
  'duration',
  'pseudo_rand',
] as const;

/** A category, tag or artist a filter names, with the name the settings show. */
export type PickedItem = { id: string; name: string };

/** The lists of picked categories, tags and artists. */
export const PICKED_LISTS = [
  'categories',
  'blockedCategories',
  'blockedTags',
  'blockedArtists',
] as const;
export type PickedListKey = (typeof PICKED_LISTS)[number];

export type ListFilters = {
  /** Videos of any of these types pass. Empty: every type. */
  types: string[];
  /**
   * Videos from any of these sources pass. Both this and `types` chosen: a
   * video must satisfy each — that is how the site combines the two.
   */
  sources: string[];
  quality: (typeof FILTER_QUALITIES)[number];
  duration: (typeof FILTER_DURATIONS)[number];
  date: (typeof FILTER_DATES)[number];
  uploader: (typeof FILTER_UPLOADERS)[number];
  sort: (typeof FILTER_SORTS)[number];
  /** Only videos in one of these categories. Empty: every category. */
  categories: PickedItem[];
  /** Categories kept off the lists. */
  blockedCategories: PickedItem[];
  /** Tags and artists kept off the lists. */
  blockedTags: PickedItem[];
  blockedArtists: PickedItem[];
};

export const DEFAULT_LIST_FILTERS: ListFilters = {
  types: [],
  sources: [],
  quality: '',
  duration: '',
  date: '',
  uploader: '',
  sort: '',
  categories: [],
  blockedCategories: [],
  blockedTags: [],
  blockedArtists: [],
};

/** The ids of the types and sources that a video in any of them passes, as one `flag1` value. */
function groupIds(filters: ListFilters): string[] {
  return [...filters.types, ...filters.sources];
}

/** A skip list that matches nothing: the site has no tag with the id 0. */
const NO_SKIPS = 'tag:0';

/**
 * What the site is asked to leave out of its lists, as one `temp_skip_items`
 * value: the blocked categories, tags and artists as typed ids.
 *
 * The site answers a request carrying `temp_skip_items` by storing that list
 * as a cookie and applying it to every list asked for afterwards, with or
 * without the parameter. So the list is sent every time, never left out when
 * nothing is blocked: the last one sent would otherwise go on filtering, and
 * an empty value leaves it as it is. A list that matches nothing is what makes
 * the site drop the cookie again.
 */
export function skipListValue(filters: ListFilters): string {
  const skipped = [
    ...filters.blockedCategories.map((item) => `cat:${item.id}`),
    ...filters.blockedTags.map((item) => `tag:${item.id}`),
    ...filters.blockedArtists.map((item) => `model:${item.id}`),
  ];
  return skipped.length > 0 ? skipped.join(',') : NO_SKIPS;
}

/** The skip list as the parameter the site takes ("temp_skip_items=…"). */
export function skipListQuery(filters: ListFilters): string {
  return `temp_skip_items=${skipListValue(filters)}`;
}

/**
 * The query string the site's list pages take ("a=b&c=d"). The values are ids
 * and codes, so nothing in them needs escaping. It never comes out empty: the
 * skip list is always part of it.
 */
export function listFilterQuery(filters: ListFilters): string {
  const params: [string, string][] = [];

  const groups = groupIds(filters);
  if (groups.length > 0) params.push(['flag1', groups.join(',')]);
  if (filters.quality) params.push(['is_hd', filters.quality]);
  if (filters.duration) {
    // "0-60" is everything under a minute: the site takes no lower bound for
    // that, not a zero.
    const [from, to] = filters.duration.split('-');
    if (from && from !== '0') params.push(['duration_from', from]);
    if (to) params.push(['duration_to', to]);
  }
  if (filters.date) params.push(['post_date_from', filters.date]);
  if (filters.uploader) params.push(['flag2', filters.uploader]);
  if (filters.sort) params.push(['sort_by', filters.sort]);
  if (filters.categories.length > 0) {
    params.push(['category_ids', filters.categories.map((item) => item.id).join(',')]);
  }
  params.push(['temp_skip_items', skipListValue(filters)]);

  return params.map(([key, value]) => `${key}=${value}`).join('&');
}

/** How many settings are set to anything but "any" — what the settings row shows. */
export function activeFilterCount(filters: ListFilters): number {
  const lists = [filters.types, filters.sources, ...PICKED_LISTS.map((key) => filters[key])];
  const setLists = lists.filter((list) => list.length > 0).length;
  const setChoices = [
    filters.quality,
    filters.duration,
    filters.date,
    filters.uploader,
    filters.sort,
  ];
  return setLists + setChoices.filter(Boolean).length;
}

function isNumericId(value: unknown): value is string {
  return typeof value === 'string' && /^\d+$/.test(value);
}

function idList(value: unknown, allowed?: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter(isNumericId);
  return allowed ? ids.filter((id) => allowed.includes(id)) : [...new Set(ids)];
}

function itemList(value: unknown): PickedItem[] {
  if (!Array.isArray(value)) return [];
  const items: PickedItem[] = [];
  for (const entry of value) {
    const { id, name } = (entry ?? {}) as Partial<PickedItem>;
    if (isNumericId(id) && typeof name === 'string' && name.trim()) {
      if (!items.some((known) => known.id === id)) items.push({ id, name: name.trim() });
    }
  }
  return items;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : allowed[0];
}

/**
 * What a stored value comes to as filters. Anything it doesn't recognise —
 * an id the site no longer has, a code from an older build — falls back to
 * "any", so a setting can never break a list request.
 */
export function toListFilters(value: unknown): ListFilters {
  if (!value || typeof value !== 'object') return DEFAULT_LIST_FILTERS;
  const stored = value as Partial<Record<keyof ListFilters, unknown>>;
  return {
    types: idList(
      stored.types,
      FILTER_TYPES.map((type) => type.id)
    ),
    sources: idList(
      stored.sources,
      FILTER_SOURCES.map((source) => source.id)
    ),
    quality: oneOf(stored.quality, FILTER_QUALITIES),
    duration: oneOf(stored.duration, FILTER_DURATIONS),
    date: oneOf(stored.date, FILTER_DATES),
    uploader: oneOf(stored.uploader, FILTER_UPLOADERS),
    sort: oneOf(stored.sort, FILTER_SORTS),
    categories: itemList(stored.categories),
    blockedCategories: itemList(stored.blockedCategories),
    blockedTags: itemList(stored.blockedTags),
    blockedArtists: itemList(stored.blockedArtists),
  };
}

/** `list` with `id` added, or without it when it was there. */
export function toggled(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}
