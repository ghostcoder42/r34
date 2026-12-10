import { appendErrorLog } from '@/lib/logs/error-log';
import {
  FetchError,
  classifyHttpStatus,
  classifyTransportError,
  httpErrorDetail,
} from '@/lib/r34/fetch-error';
import { listFilterQuery, skipListQuery } from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';
import type { VideoDetail, VideoFormat, VideoListItem } from './types';

const BASE_URL = 'https://rule34video.com';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/** Record a failure in the error-log file (see Settings → Error log). */
function logNetworkError(err: FetchError): void {
  void appendErrorLog({
    kind: err.kind,
    status: err.status,
    url: err.url,
    detail: err.detail || err.message,
  });
}

/**
 * Decode the HTML entities the site emits in titles and attribute values
 * (quotes arrive as &#34;, for instance). &amp; goes last so a doubly encoded
 * value is only unwrapped once.
 */
function decodeEntities(text: string): string {
  const fromCodePoint = (digits: string, radix: number, raw: string): string => {
    const value = Number.parseInt(digits, radix);
    // Out-of-range code points would throw; leave those entities as written.
    return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : raw;
  };
  return text
    .replace(/&#(\d+);/g, (raw, dec: string) => fromCodePoint(dec, 10, raw))
    .replace(/&#x([0-9a-f]+);/gi, (raw, hex: string) => fromCodePoint(hex, 16, raw))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** Value of an attribute in a tag's source, or undefined when absent. */
function attr(tagSource: string, name: string): string | undefined {
  return tagSource.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1];
}

/**
 * The list block whose container carries id="{blockId}", up to the next list
 * block. Member pages stack several independently paged lists, so a page-wide
 * scan would mix them up.
 */
function listBlock(html: string, blockId: string): string {
  const at = html.indexOf(`id="${blockId}"`);
  if (at < 0) return '';
  const open = html.lastIndexOf('<div', at);
  const nextBlock = html.indexOf('data-rdm-list=', html.indexOf('>', at) + 1);
  return html.slice(open, nextBlock < 0 ? undefined : nextBlock);
}

/**
 * Fetch a page as text with a desktop UA + timeout. Failures are classified
 * (timeout / Cloudflare block / offline / site-unreachable / …) into
 * `FetchError`s the UI can render specific messages for, and recorded in the
 * in-app error log.
 */
export async function fetchPage(url: string): Promise<string> {
  const controller = new AbortController();
  // Hard cap so a slow/hanging URL errors out instead of spinning forever.
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: BASE_URL,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      // The status lets callers tell "page gone" (404/410) apart from
      // reachability problems (offline, timeout, 5xx, …); the body is sniffed
      // for a Cloudflare interstitial so a bot block reads as one.
      const body = await response.text().catch(() => '');
      const err = new FetchError(classifyHttpStatus(response.status), {
        message: `Failed to fetch ${url}: ${response.status}`,
        status: response.status,
        url,
        detail: httpErrorDetail({ status: response.status, body }),
      });
      logNetworkError(err);
      throw err;
    }

    return await response.text();
  } catch (error) {
    if (error instanceof FetchError) throw error;
    const appErr = await classifyTransportError(error, url);
    logNetworkError(appErr);
    throw appErr;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The screenshot behind a card's <img>. Most cards are lazy-loaded (class
 * "thumb rd-lz"): src is a placeholder then and data-rd-src the image.
 * data-original is the older lazy-load markup.
 */
function cardThumbnail(cardSource: string): string {
  const img = cardSource.match(/<img\b[^>]*>/)?.[0] ?? '';
  const lazy = img.match(/\s(?:data-original|data-rd-src)="([^"]+)"/)?.[1];
  const src = img.match(/\ssrc="([^"]+)"/)?.[1] ?? '';
  return lazy || (/^https?:\/\//.test(src) ? src : '');
}

export function parseVideoList(html: string): VideoListItem[] {
  const videos: VideoListItem[] = [];
  // Anchor on the video link, then extract surrounding fields from a region.
  // NOTE: use positional capture groups (match[1..n]) — Hermes' matchAll does
  // not populate `.groups` for named captures the way V8 does.
  const anchorRegex =
    /<a\s+class="th[^"]*"\s+href="https:\/\/rule34video\.com\/video\/(\d+)\/([^/]+)\/"\s+title="([^"]+)"/g;

  for (const match of html.matchAll(anchorRegex)) {
    const start = match.index ?? 0;
    // The region runs to the next `div.item` — the next card's wrapper, or the
    // pager after the last card. A fixed-length window is not enough: most
    // cards are longer than the old 3000 chars (up to ~7k), and the trailing
    // fields (views, rating) would fall outside it.
    const nextItem = html.indexOf('<div class="item', start + 1);
    const region = html.slice(start, nextItem < 0 ? start + 8000 : nextItem);
    const pick = (re: RegExp): string | undefined => region.match(re)?.[1]?.trim();

    const thumbnail = cardThumbnail(region);
    const preview =
      pick(/<div class="img[^"]*"\s+data-preview="([^"]*)"/) || pick(/data-preview="([^"]*)"/);
    const duration = pick(/<div class="time">([^<]+)<\/div>/);
    // Views: the class list grew suffixes in the site's redesign ("views
    // video-views-count …"); the bare form is the older markup. A sibling
    // "views video-comments-count" div holds the comment count, so the
    // redesigned markup must be matched on the video-views-count part.
    const views =
      pick(
        /<div class="views[^"]*video-views-count[^"]*"[^>]*>[\s\S]*?<\/svg>\s*([^<]+?)\s*<\/div>/
      ) || pick(/<div class="views">[\s\S]*?<\/svg>\s*([^<]+?)\s*<\/div>/);
    const rating = pick(/<div class="rating[^"]*"[^>]*>[\s\S]*?<\/svg>\s*([^<]+?)\s*<\/div>/);

    videos.push({
      id: match[1],
      slug: match[2],
      title: decodeEntities(match[3]),
      thumbnail,
      duration: duration ?? '',
      views: views ?? '',
      rating: rating ?? '',
      previewUrl: preview || undefined,
    });
  }

  return videos;
}

/**
 * Whether a list page links to a further page. The site's pager marks its
 * forward link with rel="next" and replaces it with a disabled <span> on the
 * last page. (A loose "html includes 'next'" test is true on every page and
 * sends each list into a 404 once it runs out.)
 */
export function hasNextListPage(html: string): boolean {
  return /<a\b[^>]*\brel="next"/.test(html);
}

/**
 * How many videos a list has in all: the count the site puts in the list's
 * heading, `(412)`. It is the site's answer for the very request that brought
 * the page — the filters included — and it is repeated on every page.
 * Undefined where the page carries no such heading.
 */
export function parseListTotal(html: string): number | undefined {
  const match = html.match(/<span class="total_results">\((\d+)\)<\/span>/);
  return match ? Number(match[1]) : undefined;
}

/**
 * One "uploaded videos" page of a member profile.
 */
export type MemberVideoPage = {
  videos: VideoListItem[];
  hasNextPage: boolean;
};

/**
 * The videos a member uploaded, from their profile page. That page is a
 * different template from the search/tag lists: cards are
 * `<div class="item ma-v" data-id data-title data-url …>` instead of the
 * `a.th` anchors parseVideoList reads — which is why author pages came out
 * empty. Two video lists are stacked on it (the member's uploads, then the
 * member's favourites), so only the uploaded block counts: a page-wide scan
 * would pass other people's videos off as this member's.
 */
export function parseMemberVideoList(html: string): MemberVideoPage {
  const block = listBlock(html, 'list_videos_uploaded_videos');
  const videos: VideoListItem[] = [];

  // A card runs from its opening tag to the next card, or to the pager.
  const cardRegex =
    /<div class="item ma-v[^"]*"([^>]*)>([\s\S]*?)(?=<div class="item ma-v|<div class="pagination"|$)/g;
  for (const match of block.matchAll(cardRegex)) {
    const [_, attrs, body] = match;
    const url = attr(attrs, 'data-url') ?? '';
    const [, id, slug] = url.match(/\/video\/(\d+)\/([^/?#]+)/) ?? [];
    if (!id) continue;
    const meta = body.match(/<div class="ma-v__m">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const facts = [...meta.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1].trim());
    videos.push({
      id,
      slug: slug ?? '',
      title: decodeEntities(attr(attrs, 'data-title') ?? ''),
      thumbnail: cardThumbnail(body),
      duration: body.match(/<span class="ma-dur">([^<]*)<\/span>/)?.[1] ?? '',
      // "27K views" → "27K", the shape the other lists carry.
      views: (facts[0] ?? '').replace(/\s*views?\s*$/i, ''),
      rating: facts[2] ?? '',
      previewUrl: attr(body, 'data-preview') || undefined,
    });
  }

  // The favourites list below has its own pager, which also carries
  // rel="next" on every profile: only the uploaded block's own link counts.
  return { videos, hasNextPage: /rel="next"/.test(block) };
}

export function parseVideoDetail(html: string, videoId: string, slug: string): VideoDetail {
  // Extract video URLs from embedded JS
  const videoUrlMatch = html.match(/video_url:\s*'([^']+)'/);
  const videoAltUrlMatch = html.match(/video_alt_url:\s*'([^']+)'/);
  const videoAltUrl2Match = html.match(/video_alt_url2:\s*'([^']+)'/);
  const previewUrlMatch = html.match(/preview_url:\s*'([^']+)'/);

  const formats: VideoFormat[] = [];

  if (videoUrlMatch?.[1]) {
    formats.push({
      url: videoUrlMatch[1],
      quality: '360p',
      ext: 'mp4',
    });
  }

  if (videoAltUrlMatch?.[1]) {
    formats.push({
      url: videoAltUrlMatch[1],
      quality: '480p',
      ext: 'mp4',
    });
  }

  if (videoAltUrl2Match?.[1]) {
    formats.push({
      url: videoAltUrl2Match[1],
      quality: '720p',
      ext: 'mp4',
    });
  }

  // Also check for download links
  const downloadRegex = /<a[^>]+href="([^"]+download=true[^"]+)"[^>]*>([^\s]+)\s+([^<]+)p<\/a>/g;

  for (const match of html.matchAll(downloadRegex)) {
    const [_, url, ext, quality] = match;
    const existingFormat = formats.find((f) => f.quality === `${quality}p`);
    if (!existingFormat) {
      formats.push({
        url,
        quality: `${quality}p`,
        ext: ext.toLowerCase(),
      });
    }
  }

  // Extract title
  const titleMatch = html.match(/<title>(.*?)<\/title>/);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(' - Rule34Video', '') : '';

  // Extract thumbnail
  const thumbnail = previewUrlMatch?.[1] || '';

  // Extract duration / views. The site's redesign replaced the <i class="icon-…">
  // glyphs with inline SVGs; the icon form is the older markup.
  const durationMatch =
    html.match(/custom-time"><use[\s\S]*?<\/svg>\s*<span>((?:\d+:?)+)<\/span>/) ||
    html.match(/"icon-clock"><\/i>\s+<span>((?:\d+:?)+)/);
  const duration = durationMatch?.[1] || '';
  const viewsMatch =
    html.match(/custom-eye"><use[\s\S]*?<\/svg>\s*<span>([^<]+)<\/span>/) ||
    html.match(/"icon-eye"><\/i>\s+<span>([ \d]+)/);
  // "4.8K (4,842)" → the exact count, as the icon markup carried it.
  const viewsText = viewsMatch?.[1]?.trim() ?? '';
  const views = viewsText.match(/\(([\d,]+)\)/)?.[1] ?? viewsText;

  // Extract rating
  const ratingMatch = html.match(/<span class="voters count">(\d+)<\/span>/);
  const rating = ratingMatch?.[1] || '';

  // Extract tags. Tag URLs are slug-based since the site's redesign
  // (/tags/nami-one-piece/); the older numeric ids (/tags/184/) still redirect
  // there, so either is taken as the id the app navigates by. The name is kept
  // for display.
  const tags: { id: string; name: string }[] = [];
  const tagRegex =
    /<a class="tag_item"\s+href="https:\/\/rule34video\.com\/tags\/([^/"]+)\/"[^>]*>([^<]+)<\/a>/g;

  for (const match of html.matchAll(tagRegex)) {
    tags.push({ id: match[1], name: decodeEntities(match[2].trim()) });
  }

  // Extract categories. The video's own categories are pills inside vote chips
  // (<a class="item btn_link video_meta_pill" href="…/categories/joi/">
  // <span>JOI</span></a>). The sidebar's "Top Categories" ranking links the
  // same path but as ranked items built from nested <div>s, so it is skipped:
  // a pill (redesigned markup) or a plain-text anchor (older markup) is the
  // video's own.
  const categories: string[] = [];
  const categoryRegex =
    /<a\b([^>]*?)href="https:\/\/rule34video\.com\/categories\/[^/"]+\/"([^>]*)>([\s\S]*?)<\/a>/g;

  for (const match of html.matchAll(categoryRegex)) {
    const [_, before, after, inner] = match;
    const isPill = /\bvideo_meta_pill\b/.test(`${before}${after}`);
    if (!isPill && inner.includes('<')) continue;
    const name = decodeEntities((inner.match(/<span[^>]*>([^<]+)<\/span>/)?.[1] ?? inner).trim());
    if (name && !categories.includes(name)) categories.push(name);
  }

  // Extract the uploader (a site member). Anchor on the "Uploaded by" label,
  // then bind the name to the member anchor's own inner HTML — the avatar's
  // alt text first, plain text (tags stripped) as a fallback for members
  // without an avatar. This can't bleed into unrelated elements further down
  // the page the way a lazy document-wide scan could.
  const uploaderMatch = html.match(
    /Uploaded by<\/div>\s*<a[^>]*href="https:\/\/rule34video\.com\/members\/(\d+)\/"[^>]*>([\s\S]*?)<\/a>/i
  );
  const uploaderMemberId = uploaderMatch?.[1];
  const uploaderInner = uploaderMatch?.[2] ?? '';
  const uploader =
    decodeEntities(uploaderInner.match(/alt="([^"]*)"/)?.[1]?.trim() || '') ||
    decodeEntities(
      uploaderInner
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    ) ||
    undefined;

  // Extract artists (site "models"). Each artist is a pill anchor (class
  // contains "item btn_link") linking to /models/{slug}/ — the sidebar's "Top
  // Artists" links (class="item", no btn_link) must not match. The slug comes
  // from the href itself: deriving it from the display name breaks for names
  // like "OpenNSFW (VA)", whose real site slug is "opennsfw".
  // NOTE: positional capture groups (match[1..n]) — Hermes' matchAll does not
  // populate `.groups` for named captures the way V8 does.
  const artists: { name: string; slug: string }[] = [];
  const artistRegex =
    /<a[^>]*class="[^"]*\bitem btn_link\b[^"]*"[^>]*href="https:\/\/rule34video\.com\/models\/([^\/"]+)\/"[^>]*>([\s\S]*?)<\/a>/g;
  for (const match of html.matchAll(artistRegex)) {
    const slug = match[1];
    if (artists.some((a) => a.slug === slug)) continue;
    const name =
      decodeEntities(
        match[2].match(/<span class="name">\s*([^<]+?)\s*<\/span>/)?.[1]?.trim() || ''
      ) ||
      decodeEntities(match[2].match(/alt="([^"]*)"/)?.[1]?.trim() || '') ||
      slug;
    artists.push({ name, slug });
  }

  // Extract description
  const descriptionMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let description = '';
  if (descriptionMatch?.[1]) {
    try {
      const jsonLd = JSON.parse(descriptionMatch[1]);
      description = jsonLd.description || '';
    } catch {
      // Ignore JSON parse errors
    }
  }

  return {
    id: videoId,
    slug,
    title,
    thumbnail,
    duration,
    views,
    rating,
    previewUrl: previewUrlMatch?.[1],
    formats,
    tags,
    categories,
    artists,
    uploader,
    uploaderMemberId,
    description,
  };
}

/**
 * Encode a search term the way the site's own search form does
 * (searchQuerySlug in custom.min.js): lowercased, whitespace as "-", a
 * literal "-" as "--". The site answers "%20" in the path with a 403, so the
 * usual encodeURIComponent — which produces exactly that — is not an option.
 */
export function searchQuerySlug(term: string): string {
  return encodeURIComponent(
    term
      .trim()
      .toLowerCase()
      .replace(/-/g, '[dash]')
      .replace(/\s+/g, '-')
      .replace(/\?/g, '')
      .replace(/[%&+#/]/g, encodeURIComponent)
      .replace(/\[dash\]/g, '--')
  );
}

export function buildListUrl(params: {
  page?: number;
  search?: string;
  model?: string;
  tags?: string;
  category?: string;
  member?: string;
}): string | null {
  const { page = 1, search, model, tags, category, member } = params;

  let url: string | null = null;
  if (search || category) {
    // Numbered pages are real URLs (/search/{q}/2/), verified against the
    // site: they return the next page's results (the page-2 set differs from
    // page 1). Only the slug encoding above keeps multi-word terms working.
    const term = search || category;
    url = `${BASE_URL}/search/${searchQuerySlug(term as string)}/${page > 1 ? `${page}/` : ''}`;
  } else if (model) {
    url = `${BASE_URL}/models/${model}/${page}/`;
  } else if (member) {
    // Member profiles page with ?from_videos=N (verified against the site: a
    // profile with 965 videos serves 121 such pages). Page 1 is the bare
    // profile URL; a path-style /members/{id}/2/ does not exist (404).
    url =
      page > 1
        ? `${BASE_URL}/members/${member}/?from_videos=${page}`
        : `${BASE_URL}/members/${member}/`;
  } else if (tags) {
    url = `${BASE_URL}/tags/${tags}/${page}/`;
  } else if (page === 1) {
    url = `${BASE_URL}/`;
  } else {
    url = `${BASE_URL}/latest-updates/${page}/`;
  }

  // A member's own page takes none of the panel's filters — the site ignores
  // types, quality or sort there. It is still a list, though, so it gets the
  // skip list: the site keeps that one as a cookie and applies it to every
  // list, and the list the app sent earlier would go on hiding a member's
  // uploads after the user blocked nothing anymore.
  if (member) return appendQuery(url, skipListQuery(useListFilterStore.getState().filters));

  // Apply the user's filters. The site takes its own filter panel as query
  // params (a `?flag1=` list gives the exact same multi-select result as its
  // category_group_id cookie, and as a URL param it isn't stripped by the
  // platform networking layer — a manual Cookie header is). This is the single
  // place the filters enter a request, so every other list is filtered.
  return appendFilters(url);
}

/** Appends the settings' filters as a query string. */
function appendFilters(url: string): string {
  return appendQuery(url, listFilterQuery(useListFilterStore.getState().filters));
}

function appendQuery(url: string, query: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

export function buildVideoUrl(id: string, slug: string): string {
  return `${BASE_URL}/video/${id}/${slug}/`;
}

/** An artist's page on the site, without the list's paging or orientation. */
export function buildModelUrl(slug: string): string {
  return `${BASE_URL}/models/${slug}/`;
}

/** A category, tag or artist as the site's filter lookups (`*_json.php`) list it. */
export type FilterCandidate = { id: string; title: string; total: number };

export type FilterCandidateKind = 'categories' | 'tags' | 'artists';

/** Where the site answers each lookup — its artists are "models". */
const FILTER_LOOKUPS: Record<FilterCandidateKind, string> = {
  categories: '/categories_json.php',
  tags: '/tags_json.php',
  artists: '/models_json.php',
};

/**
 * The site's own lookups for its filter panel. Asked without a term, each
 * answers with the 30 most used; with one, with up to 30 whose name contains
 * it. `id=true` is what makes tags come with numeric ids — the form
 * `temp_skip_items` and `tag_ids` take (without it the id is a slug).
 */
export async function fetchFilterCandidates(
  kind: FilterCandidateKind,
  term = ''
): Promise<FilterCandidate[]> {
  const query = new URLSearchParams();
  // No term means no `q` at all: the site answers an empty `?q=` with nothing.
  if (term.trim()) query.set('q', term.trim());
  if (kind === 'tags') query.set('id', 'true');
  const params = query.toString();
  const html = await fetchPage(`${BASE_URL}${FILTER_LOOKUPS[kind]}${params ? `?${params}` : ''}`);
  return parseFilterCandidates(JSON.parse(html));
}

/** Keeps what the filter settings can use: a numeric id and a name. */
function parseFilterCandidates(json: unknown): FilterCandidate[] {
  const items = (json as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const candidates: FilterCandidate[] = [];
  for (const entry of items) {
    const { id, title, total } = (entry ?? {}) as Record<string, unknown>;
    const numericId = String(id ?? '');
    if (!/^\d+$/.test(numericId) || typeof title !== 'string' || !title.trim()) continue;
    candidates.push({ id: numericId, title: title.trim(), total: Number(total) || 0 });
  }
  return candidates;
}
