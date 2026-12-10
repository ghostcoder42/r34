import { buildListUrl } from './scraper';
import { parseSiteUrl, siteRouteToPath } from './site-links';

// Search and category lists are fetched from /search/{slug}/, encoded from
// the term a screen holds. A slug is not a term: encoding one again turns its
// dashes into literal dashes ("one-piece" → "one--piece"), which the site
// answers with a different result list. So an incoming link has to arrive on
// the screen as the term.
describe('incoming search and category links', () => {
  // Each is a URL the live site answers with results for the term shown.
  it.each([
    ['https://rule34video.com/search/one-piece/', 'one piece'],
    ['https://rule34video.com/search/a--b/', 'a-b'],
    ['https://rule34video.com/search/a%2526b/', 'a&b'],
    ['https://rule34video.com/search/50%2525/', '50%'],
    ['https://rule34video.com/search/a%252Bb/', 'a+b'],
  ])('searches %s for %p', (url, term) => {
    const q = parseSiteUrl(url)?.params.q;

    expect(q).toBe(term);
    // Every list address carries the skip list (see list-filters).
    expect(buildListUrl({ search: q })).toBe(`${url}?temp_skip_items=tag:0`);
  });

  it('lists a category link under the same search as its display name', () => {
    // The video page navigates by display name ("One Piece"), an incoming
    // link by slug; both have to end up on the same list URL.
    const name = parseSiteUrl('https://rule34video.com/categories/one-piece/')?.params.name;

    expect(name).toBe('one piece');
    expect(buildListUrl({ category: name })).toBe(
      'https://rule34video.com/search/one-piece/?temp_skip_items=tag:0'
    );
    expect(buildListUrl({ category: 'One Piece' })).toBe(
      'https://rule34video.com/search/one-piece/?temp_skip_items=tag:0'
    );
  });
});

describe('parseSiteUrl', () => {
  it.each([
    [
      'video detail',
      'https://rule34video.com/video/12345/some-slug/',
      {
        pathname: '/post/[id]',
        params: { id: '12345', slug: 'some-slug' },
      },
    ],
    [
      'video detail without slug',
      'https://rule34video.com/video/12345/',
      {
        pathname: '/post/[id]',
        params: { id: '12345' },
      },
    ],
    [
      'tag list',
      'https://rule34video.com/tags/77/',
      { pathname: '/tag/[id]', params: { id: '77' } },
    ],
    [
      'model list',
      'https://rule34video.com/models/some-model/',
      {
        pathname: '/model/[slug]',
        params: { slug: 'some-model' },
      },
    ],
    [
      'member list',
      'https://rule34video.com/members/9/',
      {
        pathname: '/author/[id]',
        params: { id: '9' },
      },
    ],
    [
      'search with term',
      'https://rule34video.com/search/mai/',
      {
        pathname: '/search',
        params: { q: 'mai' },
      },
    ],
    [
      'category',
      'https://rule34video.com/categories/3d/',
      {
        pathname: '/category/[name]',
        params: { name: '3d' },
      },
    ],
  ])('maps %s to the in-app route', (_name, url, expected) => {
    expect(parseSiteUrl(url)).toEqual(expected);
  });

  it('accepts www prefix and http scheme', () => {
    expect(parseSiteUrl('http://www.rule34video.com/video/1/a/')).toEqual({
      pathname: '/post/[id]',
      params: { id: '1', slug: 'a' },
    });
  });

  it('decodes percent-encoded path segments', () => {
    expect(parseSiteUrl('https://rule34video.com/search/mai%20shiranui/')).toEqual({
      pathname: '/search',
      params: { q: 'mai shiranui' },
    });
  });

  // A site slug writes a term's whitespace as "-" and a literal dash as "--";
  // reserved characters are encoded once more inside the segment.
  it.each([
    ['https://rule34video.com/search/one-piece/', 'one piece'],
    ['https://rule34video.com/search/a--b/', 'a-b'],
    ['https://rule34video.com/search/a%2526b/', 'a&b'],
  ])('decodes the slug of %s into the term %p', (url, term) => {
    expect(parseSiteUrl(url)).toEqual({ pathname: '/search', params: { q: term } });
  });

  it('decodes a category slug into its name', () => {
    expect(parseSiteUrl('https://rule34video.com/categories/one-piece/')).toEqual({
      pathname: '/category/[name]',
      params: { name: 'one piece' },
    });
  });

  it.each([
    ['home page', 'https://rule34video.com/'],
    ['unsupported section', 'https://rule34video.com/latest-updates/'],
    ['bare section root', 'https://rule34video.com/tags/'],
  ])('falls back to home for %s', (_name, url) => {
    expect(parseSiteUrl(url)).toEqual({ pathname: '/(app)', params: {} });
  });

  it.each([
    ['other host', 'https://example.com/video/1/a/'],
    ['deep-link scheme', 'r34://post/1'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['garbage', 'not a url'],
    ['empty string', ''],
  ])('returns null for %s', (_name, url) => {
    expect(parseSiteUrl(url)).toBeNull();
  });
});

describe('siteRouteToPath', () => {
  it.each([
    ['/post/[id]', { id: '42' }, '/post/42'],
    ['/tag/[id]', { id: '7' }, '/tag/7'],
    ['/model/[slug]', { slug: 'artist-name' }, '/model/artist-name'],
    ['/author/[id]', { id: '9' }, '/author/9'],
    ['/category/[name]', { name: '3d' }, '/category/3d'],
    ['/search', { q: 'mai' }, '/search?q=mai'],
    ['/(app)', {}, '/'],
  ])('maps %s to %s', (pathname, params, expected) => {
    expect(siteRouteToPath({ pathname, params })).toBe(expected);
  });

  it('encodes the search query', () => {
    expect(siteRouteToPath({ pathname: '/search', params: { q: 'mai shiranui' } })).toBe(
      '/search?q=mai%20shiranui'
    );
  });

  it('drops the query when q is empty', () => {
    expect(siteRouteToPath({ pathname: '/search', params: {} })).toBe('/search');
  });
});
