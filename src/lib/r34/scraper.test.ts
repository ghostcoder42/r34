import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_LIST_FILTERS } from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';
import {
  buildListUrl,
  buildModelUrl,
  buildVideoUrl,
  fetchFilterCandidates,
  fetchPage,
  hasNextListPage,
  parseListTotal,
  parseMemberVideoList,
  parseVideoDetail,
  parseVideoList,
  searchQuerySlug,
} from './scraper';

const fixturesDir = join(__dirname, '..', '..', '..', '__mocks__', 'fixtures');

const loadFixture = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8');

// The site lazy-loads most cards (class "thumb rd-lz"): src is a 1×1
// placeholder and data-rd-src carries the screenshot. The fixtures hold the
// directly loaded first cards of each page; this rewrites them the lazy way.
const lazilyLoaded = (html: string) =>
  html.replace(
    /<img class="thumb" src="([^"]+)"/g,
    '<img class="thumb rd-lz" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-rd-src="$1"'
  );

// fetchPage writes each classified failure to the on-disk error log; keep the
// test suite off the real filesystem.
jest.mock('@/lib/logs/error-log', () => ({
  appendErrorLog: jest.fn().mockResolvedValue(undefined),
}));

describe('scraper', () => {
  describe('parseVideoList', () => {
    it('parses video list from homepage HTML', () => {
      const html = loadFixture('video-list.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(2);
      expect(videos[0].id).toBe('4406161');
      expect(videos[0].slug).toBe('starfire-quick-hot-encounter');
      expect(videos[0].title).toBe('Starfire - Quick hot encounter');
      expect(videos[0].thumbnail).toBe(
        'https://rule34video.com/contents/videos_screenshots/4406000/4406161/320x180/10.jpg'
      );
      expect(videos[0].duration).toBe('1:23');
      expect(videos[0].views).toBe('5K');
      expect(videos[0].rating).toBe('85%');
      expect(videos[0].previewUrl).toBe('https://rule34video.com/get_file/51/4406161_preview.mp4/');
      expect(videos[1].id).toBe('4405998');
    });

    it('parses video list from search results HTML', () => {
      const html = loadFixture('video-list-search.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(1);
      expect(videos[0].id).toBe('3064849');
      expect(videos[0].title).toBe('Zone - Test Sisters');
    });

    it('parses video list from tag page HTML', () => {
      const html = loadFixture('video-list-tag.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(1);
      expect(videos[0].id).toBe('4398873');
    });

    it('falls back to img src when the list has no data-original', () => {
      const html = loadFixture('video-list-src.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(1);
      expect(videos[0].id).toBe('4670750');
      expect(videos[0].thumbnail).toBe(
        'https://rule34video.com/contents/videos_screenshots/4670000/4670750/336x189/1.jpg'
      );
    });

    it('returns empty array for empty HTML', () => {
      const html = loadFixture('empty.html');
      const videos = parseVideoList(html);

      expect(videos).toEqual([]);
    });

    it('returns empty array for random text', () => {
      const videos = parseVideoList('<html><body>no videos here</body></html>');

      expect(videos).toEqual([]);
    });

    // Regression guard: uses a snapshot of the real site's current HTML
    // structure. If the parser silently returns 0 (e.g. site markup changed,
    // or someone reintroduces named-capture `.groups` which Hermes ignores),
    // this test fails against real markup.
    it('parses a real-site HTML snapshot and populates every field', () => {
      const html = loadFixture('video-list-real.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(2);
      for (const v of videos) {
        expect(v.id).toMatch(/^\d+$/);
        expect(v.slug).toBeTruthy();
        expect(v.title).toBeTruthy();
        expect(v.thumbnail).toMatch(/^https?:\/\//);
        expect(v.duration).toMatch(/^\d+:/);
        expect(v.views).toBeTruthy();
        expect(v.rating).toMatch(/%/);
        expect(v.previewUrl).toMatch(/^https?:\/\//);
      }
    });

    // Snapshot of the site's redesign (Dec 2026). The class lists of the
    // views / rating divs gained suffixes ("views video-views-count …"), and
    // most cards are longer than the old 3000-char field window — here the
    // views div sits past 5000 chars into the card.
    it('parses redesigned cards, including the fields beyond the old 3000-char window', () => {
      const html = loadFixture('site-list.html');
      const videos = parseVideoList(html);

      expect(videos.length).toBe(2);
      expect(videos[0]).toEqual({
        id: '4757891',
        slug: 'sample-video-1',
        title: 'Sample video 1 "quoted"',
        thumbnail:
          'https://rule34video.com/contents/videos_screenshots/4757000/4757891/336x189/3.jpg',
        duration: '1:01',
        views: '8.2K',
        rating: '100% (22)',
        previewUrl: 'https://rule34video.com/get_file/51/4757891_preview.mp4/',
      });
      expect(videos[1]).toEqual(
        expect.objectContaining({
          id: '4750229',
          title: 'Sample video 2',
          duration: '2:47',
          views: '5.7K',
          rating: '100% (7)',
        })
      );
    });

    it('reads the screenshot of a lazy-loaded card from data-rd-src', () => {
      const eager = loadFixture('site-list.html');
      const lazy = lazilyLoaded(eager);

      expect(lazy).not.toBe(eager);
      expect(parseVideoList(lazy)).toEqual(parseVideoList(eager));
    });

    it('reads the view count, not the comment count shown next to it', () => {
      // The redesigned card shows "views video-comments-count" before
      // "views video-views-count"; both class lists start with "views".
      const html = loadFixture('site-list.html').replace(
        /<div class="views video-comments-count[^"]*"[^>]*>[\s\S]*?<\/div>/,
        '<div class="views video-comments-count"><svg></svg>777</div>'
      );

      expect(parseVideoList(html)[0].views).toBe('8.2K');
    });

    it("leaves a field empty instead of borrowing the next card's", () => {
      const html = loadFixture('site-list.html').replace(
        /<div class="views video-views-count[^"]*"[^>]*>[\s\S]*?<\/div>/,
        ''
      );
      const videos = parseVideoList(html);

      expect(videos[0].views).toBe('');
      expect(videos[1].views).toBe('5.7K');
    });

    it('yields nothing from the empty state of a list with no results', () => {
      expect(parseVideoList(loadFixture('site-list-empty.html'))).toEqual([]);
    });
  });

  describe('hasNextListPage', () => {
    it('is true only while the page links on to a further page', () => {
      expect(hasNextListPage(loadFixture('site-list.html'))).toBe(true);
      expect(hasNextListPage(loadFixture('site-list-single.html'))).toBe(false);
      expect(hasNextListPage(loadFixture('site-list-empty.html'))).toBe(false);
    });

    it('ignores the word "next" outside a link and a disabled forward link', () => {
      // Every page passed the old "html includes 'next'" test, so each list
      // went on to request a page past its end (a 404).
      expect(hasNextListPage('<div class="fs-empty">No results — try the next page</div>')).toBe(
        false
      );
      expect(hasNextListPage('<span class="is-off" aria-disabled="true">Next ›</span>')).toBe(
        false
      );
      expect(hasNextListPage('<a href="?from_videos=2" rel="next">Next ›</a>')).toBe(true);
    });
  });

  describe('parseListTotal', () => {
    it('reads the count in the list heading', () => {
      expect(parseListTotal(loadFixture('site-list.html'))).toBe(459);
      expect(parseListTotal(loadFixture('site-list-single.html'))).toBe(15);
      expect(parseListTotal(loadFixture('site-list-empty.html'))).toBe(0);
    });

    it('is undefined where the page has no such heading', () => {
      expect(
        parseListTotal('<h1 class="title"><span>someone</span>\'s Videos</h1>')
      ).toBeUndefined();
      expect(parseListTotal('')).toBeUndefined();
    });
  });

  describe('parseMemberVideoList', () => {
    it("reads the member's uploaded videos from their profile page", () => {
      const page = parseMemberVideoList(loadFixture('site-member.html'));

      expect(page.videos.length).toBe(2);
      expect(page.videos[0]).toEqual({
        id: '4759547',
        slug: 'sample-video-1',
        title: 'Sample video 1',
        thumbnail:
          'https://rule34video.com/contents/videos_screenshots/4759000/4759547/336x189/3.jpg',
        duration: '2:11',
        views: '27K',
        rating: '100%',
        previewUrl: 'https://rule34video.com/get_file/51/4759547_preview.mp4/',
      });
      expect(page.videos[1]).toEqual(
        expect.objectContaining({ id: '4759529', duration: '0:20', views: '9.0K' })
      );
      expect(page.hasNextPage).toBe(true);
    });

    it('is the only parser that reads a profile page', () => {
      // Author pages came up empty because the generic list parser looks
      // for the `a.th` anchors of search/tag lists; profile cards are divs.
      expect(parseVideoList(loadFixture('site-member.html'))).toEqual([]);
    });

    it("reads the lazy-loaded cards' screenshots from data-rd-src", () => {
      // On a live profile the first four cards load directly, the rest lazily.
      const eager = loadFixture('site-member.html');

      expect(parseMemberVideoList(lazilyLoaded(eager))).toEqual(parseMemberVideoList(eager));
    });

    it("leaves out the member's favourites stacked under the uploads", () => {
      const html = loadFixture('site-member.html');
      const favouriteId = html.match(
        /id="list_videos_favourite_videos_items"[\s\S]*?data-id="(\d+)"/
      )?.[1];

      // The fixture does carry another member's video in that second list…
      expect(favouriteId).toBeTruthy();
      // …which must not be passed off as this member's upload.
      expect(parseMemberVideoList(html).videos.map((v) => v.id)).not.toContain(favouriteId);
    });

    it('stops on the last uploads page although the favourites pager links on', () => {
      const html = loadFixture('site-member-last.html');
      expect(html).toContain('rel="next"'); // only the favourites list's pager by now

      const page = parseMemberVideoList(html);

      expect(page.videos.map((v) => v.id)).toEqual(['3055385']);
      expect(page.hasNextPage).toBe(false);
    });

    it('yields nothing from a page without the uploaded-videos block', () => {
      expect(parseMemberVideoList(loadFixture('site-list.html'))).toEqual({
        videos: [],
        hasNextPage: false,
      });
    });
  });

  describe('parseVideoDetail', () => {
    it('parses video detail from HTML', () => {
      const html = loadFixture('video-detail.html');
      const detail = parseVideoDetail(html, '4406161', 'starfire-quick-hot-encounter');

      expect(detail.id).toBe('4406161');
      expect(detail.slug).toBe('starfire-quick-hot-encounter');
      expect(detail.title).toBe('Starfire - Quick hot encounter');
      expect(detail.duration).toBe('1:23');
      expect(detail.views).toBe('5123');
      expect(detail.rating).toBe('247');
      expect(detail.formats.length).toBeGreaterThanOrEqual(2);
      expect(detail.formats[0].quality).toBe('360p');
      expect(detail.formats[1].quality).toBe('480p');
      expect(detail.tags).toContainEqual({ id: '12345', name: 'test tag' });
      expect(detail.tags).toContainEqual({ id: '67890', name: 'animation' });
      expect(detail.uploader).toBe('TestUser');
      expect(detail.uploaderMemberId).toBe('99999');
      expect(detail.artists).toEqual([
        { name: 'Starfire', slug: 'starfire' },
        { name: 'OpenNSFW (VA)', slug: 'opennsfw' },
      ]);
      expect(detail.categories).toContain('Test Category');
      expect(detail.description).toBe('A test video description for Starfire.');
    });

    // Snapshot of a redesigned detail page (Dec 2026). Tags moved to slug
    // URLs (/tags/tag-1/), categories became image pills, and the duration and
    // view counts sit behind inline SVG icons — the older patterns read none
    // of them, so the app's Tags and Categories sections went empty. The
    // download sheet marks its links with the tag class name too
    // ("tag_item tag_item_download"); the exact list below pins that only the
    // video's own chips count.
    it('reads tags, categories, duration and views from the redesigned page', () => {
      const html = loadFixture('site-detail.html');
      const detail = parseVideoDetail(html, '4760039', 'sample-video-1');

      expect(detail.title).toBe('Sample video 1');
      expect(detail.duration).toBe('19:05');
      // The abbreviated "4.8K" is displayed, the exact count is in brackets.
      expect(detail.views).toBe('4,842');
      expect(detail.tags).toEqual([
        { id: 'tag-1', name: 'tag 1' },
        { id: 'tag-2', name: 'tag 2' },
      ]);
      expect(detail.categories).toEqual(['Category 1', 'Category 2']);
      expect(detail.artists).toEqual([{ name: 'Artist 1', slug: 'artist-1' }]);
      expect(detail.uploader).toBe('Sample Member');
      expect(detail.uploaderMemberId).toBe('3303081');
      expect(detail.formats.map((f) => f.quality)).toEqual(['360p', '480p', '720p']);
      expect(detail.description).toBe('A neutral description of the sample video.');
    });

    it('does not treat sidebar "Top Artists" links as video artists', () => {
      const html = loadFixture('video-detail.html');
      const detail = parseVideoDetail(html, '4406161', 'starfire-quick-hot-encounter');

      // The fixture contains a sidebar-style link (class="item", no btn_link)
      // to /models/jackerman/ that must not bleed into the artist list.
      expect(detail.artists.some((a) => a.slug === 'jackerman')).toBe(false);
    });

    it('navigates artists by their real slug, not a name-derived one', () => {
      const html = loadFixture('video-detail.html');
      const detail = parseVideoDetail(html, '4406161', 'starfire-quick-hot-encounter');

      // "OpenNSFW (VA)" used to become the slug "opennsfw-(va)" (a 404 on the
      // site); the real slug from the href is "opennsfw".
      const derived = detail.artists[1].name.toLowerCase().replace(/\s+/g, '-');
      expect(derived).not.toBe(detail.artists[1].slug);
      expect(detail.artists[1].slug).toBe('opennsfw');
    });

    it('falls back to the anchor text when the uploader has no avatar', () => {
      const html = `
        <html><body><title>Minimal - Rule34Video</title>
        <div>Uploaded by</div>
        <a class="item btn_link video_meta_pill" href="https://rule34video.com/members/4242/">NoAvatarUser</a>
        </body></html>`;
      const detail = parseVideoDetail(html, '1', 'x');

      expect(detail.uploaderMemberId).toBe('4242');
      expect(detail.uploader).toBe('NoAvatarUser');
    });

    it('does not expose removed uploaderUrl field', () => {
      const html = loadFixture('video-detail.html');
      const detail = parseVideoDetail(html, '4406161', 'starfire-quick-hot-encounter') as Record<
        string,
        unknown
      >;

      expect(detail.uploaderUrl).toBeUndefined();
    });

    it('handles missing fields gracefully', () => {
      const html = '<html><body><title>Minimal</title></body></html>';
      const detail = parseVideoDetail(html, '123', 'minimal');

      expect(detail.id).toBe('123');
      expect(detail.slug).toBe('minimal');
      expect(detail.title).toBe('Minimal');
      expect(detail.formats).toEqual([]);
      expect(detail.tags).toEqual([]);
      expect(detail.artists).toEqual([]);
      expect(detail.uploader).toBeUndefined();
      expect(detail.uploaderMemberId).toBeUndefined();
    });
  });

  describe('buildListUrl', () => {
    // The filters are read when an address is built; leave them as they were.
    // Nothing blocked, so every address ends with the skip list that matches
    // nothing (see list-filters).
    afterEach(() => {
      useListFilterStore.setState({ filters: DEFAULT_LIST_FILTERS });
    });

    it('builds default URL', () => {
      expect(buildListUrl({})).toBe('https://rule34video.com/?temp_skip_items=tag:0');
    });

    it('builds URL with page', () => {
      expect(buildListUrl({ page: 2 })).toBe(
        'https://rule34video.com/latest-updates/2/?temp_skip_items=tag:0'
      );
    });

    it('builds search URL as a slug (page 1 is bare, no /1/)', () => {
      expect(buildListUrl({ search: 'test query' })).toBe(
        'https://rule34video.com/search/test-query/?temp_skip_items=tag:0'
      );
    });

    it('builds numbered search and category pages', () => {
      // Both are real URLs on the site. Treating them as AJAX-only kept every
      // search and category list down to its first page.
      expect(buildListUrl({ search: 'test', page: 2 })).toBe(
        'https://rule34video.com/search/test/2/?temp_skip_items=tag:0'
      );
      expect(buildListUrl({ category: 'straight', page: 3 })).toBe(
        'https://rule34video.com/search/straight/3/?temp_skip_items=tag:0'
      );
    });

    it('builds model URL', () => {
      expect(buildListUrl({ model: 'jackerman' })).toBe(
        'https://rule34video.com/models/jackerman/1/?temp_skip_items=tag:0'
      );
    });

    it('builds tags URL', () => {
      expect(buildListUrl({ tags: '12345' })).toBe(
        'https://rule34video.com/tags/12345/1/?temp_skip_items=tag:0'
      );
      expect(buildListUrl({ tags: 'nami-one-piece', page: 2 })).toBe(
        'https://rule34video.com/tags/nami-one-piece/2/?temp_skip_items=tag:0'
      );
    });

    it('builds member URLs (?from_videos=N from the second page on)', () => {
      expect(buildListUrl({ member: '233918' })).toBe(
        'https://rule34video.com/members/233918/?temp_skip_items=tag:0'
      );
      expect(buildListUrl({ member: '233918', page: 2 })).toBe(
        'https://rule34video.com/members/233918/?from_videos=2&temp_skip_items=tag:0'
      );
    });

    it('builds category URL via search (site categories are franchises)', () => {
      // The category screen passes the display name, as decoded from the
      // route ("/category/Ben%2010" → "Ben 10"). A slug is not a term — an
      // incoming /categories/{slug}/ link is decoded first (see site-links).
      expect(buildListUrl({ category: 'Ben 10' })).toBe(
        'https://rule34video.com/search/ben-10/?temp_skip_items=tag:0'
      );
      expect(buildListUrl({ category: 'One Piece', page: 2 })).toBe(
        'https://rule34video.com/search/one-piece/2/?temp_skip_items=tag:0'
      );
    });

    it('appends the content filters as a query on every list URL', () => {
      useListFilterStore.setState({
        filters: {
          ...DEFAULT_LIST_FILTERS,
          types: ['192'],
          sources: ['1821'],
          quality: '2',
          duration: '60-300',
          date: '3',
          uploader: '1',
          sort: 'rating',
          categories: [{ id: '199', name: '3D' }],
          blockedCategories: [{ id: '214', name: '2D' }],
          blockedTags: [{ id: '23', name: 'sound' }],
          blockedArtists: [{ id: '204', name: 'someone' }],
        },
      });
      const query =
        'flag1=192,1821&is_hd=2&duration_from=60&duration_to=300&post_date_from=3&flag2=1' +
        '&sort_by=rating&category_ids=199&temp_skip_items=cat:214,tag:23,model:204';

      expect(buildListUrl({ page: 1 })).toBe(`https://rule34video.com/?${query}`);
      expect(buildListUrl({ page: 2 })).toBe(`https://rule34video.com/latest-updates/2/?${query}`);
      expect(buildListUrl({ tags: '12345', page: 1 })).toBe(
        `https://rule34video.com/tags/12345/1/?${query}`
      );
      expect(buildListUrl({ model: 'jackerman', page: 2 })).toBe(
        `https://rule34video.com/models/jackerman/2/?${query}`
      );
      expect(buildListUrl({ search: 'zone' })).toBe(
        `https://rule34video.com/search/zone/?${query}`
      );
    });

    it("gives a member's own page the skip list only, whatever the filters", () => {
      // The site offers no filter panel on a profile and ignores the type
      // groups there. Its skip list does apply, though: kept as a cookie, it
      // filters a profile whether or not the address names it.
      useListFilterStore.setState({
        filters: { ...DEFAULT_LIST_FILTERS, types: ['192'], sort: 'rating' },
      });

      expect(buildListUrl({ member: '233918' })).toBe(
        'https://rule34video.com/members/233918/?temp_skip_items=tag:0'
      );
      expect(buildListUrl({ member: '233918', page: 2 })).toBe(
        'https://rule34video.com/members/233918/?from_videos=2&temp_skip_items=tag:0'
      );

      useListFilterStore.setState({
        filters: {
          ...DEFAULT_LIST_FILTERS,
          quality: '3',
          blockedTags: [{ id: '23', name: 'sound' }],
          blockedArtists: [{ id: '204', name: 'someone' }],
        },
      });
      expect(buildListUrl({ member: '233918' })).toBe(
        'https://rule34video.com/members/233918/?temp_skip_items=tag:23,model:204'
      );
    });
  });

  describe('searchQuerySlug', () => {
    // Expected values checked against the live site: each of these URLs
    // returns results for the term. "%20" in the path — what plain
    // encodeURIComponent makes of a space — is answered with a 403.
    it.each([
      ['One Piece', 'one-piece'],
      ['  Spaced   Out  ', 'spaced-out'],
      // A literal dash is written as "--", so "a-b" and "a b" stay distinct.
      ['a-b', 'a--b'],
      // Dropped by the site's own search form.
      ['x?y', 'xy'],
      // Reserved characters are encoded twice: once by the term, once as a
      // path segment.
      ['a&b', 'a%2526b'],
      ['50%', '50%2525'],
      ['a+b', 'a%252Bb'],
    ])('encodes %p as %p', (term, slug) => {
      expect(searchQuerySlug(term)).toBe(slug);
      expect(searchQuerySlug(term)).not.toContain('%20');
    });
  });

  describe('buildVideoUrl', () => {
    it('builds video URL', () => {
      expect(buildVideoUrl('12345', 'test-video')).toBe(
        'https://rule34video.com/video/12345/test-video/'
      );
    });
  });

  describe('buildModelUrl', () => {
    it("builds an artist's page URL", () => {
      expect(buildModelUrl('momotdart')).toBe('https://rule34video.com/models/momotdart/');
    });
  });

  describe('fetchPage', () => {
    const realFetch = globalThis.fetch;
    afterEach(() => {
      globalThis.fetch = realFetch;
    });

    it('throws a FetchError carrying the kind and status for non-2xx responses', async () => {
      globalThis.fetch = (async () => ({
        ok: false,
        status: 404,
        text: async () => '',
      })) as unknown as typeof fetch;
      await expect(fetchPage('https://rule34video.com/video/1/x/')).rejects.toMatchObject({
        name: 'FetchError',
        kind: 'not-found',
        status: 404,
      });
    });

    it('classifies a 403 as blocked with the bare Access denied body as detail', async () => {
      // Live-verified shape: the site's DDoS-Guard refuses non-browser clients
      // with a plain-text "Access denied." and no other markers.
      globalThis.fetch = (async () => ({
        ok: false,
        status: 403,
        text: async () => 'Access denied.',
      })) as unknown as typeof fetch;
      await expect(fetchPage('https://rule34video.com/')).rejects.toMatchObject({
        kind: 'blocked',
        status: 403,
        detail: 'Access denied.',
      });
    });
  });

  describe('fetchFilterCandidates', () => {
    const realFetch = globalThis.fetch;
    const reply = (payload: unknown) => {
      const fetchMock = jest.fn(async (_url: string) => ({
        ok: true,
        text: async () => JSON.stringify(payload),
      }));
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      return fetchMock;
    };
    afterEach(() => {
      globalThis.fetch = realFetch;
    });

    it('calls each lookup at the address the site does', async () => {
      const fetchMock = reply({ items: [] });

      await fetchFilterCandidates('tags', ' blend ');
      await fetchFilterCandidates('artists', 'jack & co');
      await fetchFilterCandidates('categories');

      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        'https://rule34video.com/tags_json.php?q=blend&id=true',
        'https://rule34video.com/models_json.php?q=jack+%26+co',
        'https://rule34video.com/categories_json.php',
      ]);
    });

    it('asks for no term by leaving `q` out entirely', async () => {
      // Live-verified: an empty `?q=` gets an empty reply from the site, and
      // only a request without it gets the most used tags and artists.
      const fetchMock = reply({ items: [] });

      await fetchFilterCandidates('tags');
      await fetchFilterCandidates('artists', '  ');
      await fetchFilterCandidates('categories', '');

      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        'https://rule34video.com/tags_json.php?id=true',
        'https://rule34video.com/models_json.php',
        'https://rule34video.com/categories_json.php',
      ]);
    });

    it('keeps what the filters can use: a numeric id, a name and the video count', async () => {
      // The shape the site answers with, totals as strings or numbers.
      reply({
        total_count: 5,
        items: [
          { id: '199', title: '3D', total: '173759', dir: '3d' },
          { id: 92, title: 'MMD', total: 23947, dir: 'mmd' },
          { id: 'futanari', title: 'futanari', total: '48363' }, // a tag without id=true
          { id: '15', title: '   ' },
          { title: 'no id' },
          null,
        ],
        pagination: { more: 0 },
      });

      await expect(fetchFilterCandidates('categories')).resolves.toEqual([
        { id: '199', title: '3D', total: 173759 },
        { id: '92', title: 'MMD', total: 23947 },
      ]);
    });

    it('comes back empty for a reply that is not a list', async () => {
      reply({ error: 'nope' });
      await expect(fetchFilterCandidates('tags', 'x')).resolves.toEqual([]);

      reply([]);
      await expect(fetchFilterCandidates('tags', 'x')).resolves.toEqual([]);
    });
  });
});
