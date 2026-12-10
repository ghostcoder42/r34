// What the app has saved, as the real storage would hold it.
const mockMemory = new Map<string, string>();

jest.mock('@/lib/storage', () => ({
  getItem: (key: string) => {
    const value = mockMemory.get(key);
    return value === undefined ? null : JSON.parse(value);
  },
  setItem: (key: string, value: unknown) => {
    mockMemory.set(key, JSON.stringify(value));
  },
  removeItem: (key: string) => {
    mockMemory.delete(key);
  },
  storage: { getString: (key: string) => mockMemory.get(key) },
}));

import { DEFAULT_LIST_FILTERS } from '@/lib/r34/list-filters';

const saved = (key: string, value: unknown) => mockMemory.set(key, JSON.stringify(value));

/** A store created against what is saved right now, as at app start. */
const freshStore = () => {
  let store: typeof import('./list-filter-store').useListFilterStore | undefined;
  jest.isolateModules(() => {
    store = jest.requireActual('./list-filter-store').useListFilterStore;
  });
  if (!store) throw new Error('the store did not load');
  return store;
};

beforeEach(() => {
  mockMemory.clear();
});

describe('list-filter-store', () => {
  it('starts from the defaults when nothing was saved', () => {
    expect(freshStore().getState().filters).toEqual(DEFAULT_LIST_FILTERS);
  });

  it('loads the saved filters', () => {
    saved('list_filters', { ...DEFAULT_LIST_FILTERS, quality: '3', types: ['192'] });

    expect(freshStore().getState().filters).toMatchObject({ quality: '3', types: ['192'] });
  });

  it('carries over the orientation an older build had selected', () => {
    // That build stored the site's group ids as one plain list; the type
    // groups and the source groups now live in their own settings.
    saved('content_orientation', ['2109', '1821']);

    expect(freshStore().getState().filters).toMatchObject({
      types: ['2109'],
      sources: ['1821'],
    });
  });

  it('goes by the saved filters once there are any, not the old selection', () => {
    saved('content_orientation', ['2109', '1821']);
    saved('list_filters', DEFAULT_LIST_FILTERS);

    expect(freshStore().getState().filters).toEqual(DEFAULT_LIST_FILTERS);
  });

  it('starts from the defaults when the saved value cannot be read', () => {
    mockMemory.set('list_filters', '{not json');

    expect(freshStore().getState().filters).toEqual(DEFAULT_LIST_FILTERS);
  });

  it('toggles a type or a source on and off, and saves it', () => {
    const store = freshStore();

    store.getState().toggle('sources', '1821');
    store.getState().toggle('sources', '4747');
    store.getState().toggle('sources', '1821');

    expect(store.getState().filters.sources).toEqual(['4747']);
    expect(JSON.parse(mockMemory.get('list_filters') ?? '{}').sources).toEqual(['4747']);
  });

  it('picks an item once, and unpicks it by id', () => {
    const store = freshStore();
    const sound = { id: '23', name: 'sound' };

    store.getState().pick('blockedTags', sound);
    store.getState().pick('blockedTags', { ...sound, name: 'sound again' });
    store.getState().pick('blockedTags', { id: '2553', name: 'no sound' });
    expect(store.getState().filters.blockedTags).toEqual([sound, { id: '2553', name: 'no sound' }]);

    store.getState().unpick('blockedTags', '23');
    expect(store.getState().filters.blockedTags).toEqual([{ id: '2553', name: 'no sound' }]);
  });

  it('resets every setting to the default', () => {
    const store = freshStore();
    store.getState().set({ quality: '2', sort: 'rating' });
    store.getState().pick('blockedArtists', { id: '204', name: 'Unknown Artist' });

    store.getState().reset();

    expect(store.getState().filters).toEqual(DEFAULT_LIST_FILTERS);
    expect(JSON.parse(mockMemory.get('list_filters') ?? '{}')).toEqual(DEFAULT_LIST_FILTERS);
  });

  it('sets a single choice', () => {
    const store = freshStore();

    store.getState().set({ duration: '60-300' });

    expect(store.getState().filters.duration).toBe('60-300');
  });
});
