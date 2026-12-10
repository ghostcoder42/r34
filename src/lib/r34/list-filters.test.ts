import {
  DEFAULT_LIST_FILTERS,
  type ListFilters,
  activeFilterCount,
  listFilterQuery,
  skipListQuery,
  skipListValue,
  toListFilters,
  toggled,
} from './list-filters';

describe('list-filters', () => {
  describe('skipListValue', () => {
    it('names the blocked categories, tags and artists as one list of typed ids', () => {
      const filters: ListFilters = {
        ...DEFAULT_LIST_FILTERS,
        blockedCategories: [{ id: '214', name: '2D' }],
        blockedTags: [{ id: '23', name: 'sound' }],
        blockedArtists: [{ id: '204', name: 'Unknown Artist' }],
      };

      expect(skipListValue(filters)).toBe('cat:214,tag:23,model:204');
      expect(skipListQuery(filters)).toBe('temp_skip_items=cat:214,tag:23,model:204');
    });

    it('is a list that matches nothing when nothing is blocked', () => {
      // The site keeps the last list it was sent as a cookie and applies it to
      // every later list. Leaving the parameter out leaves that cookie as it
      // is, and so does an empty value; a list that matches nothing is what
      // makes the site drop it.
      expect(skipListValue(DEFAULT_LIST_FILTERS)).toBe('tag:0');
      expect(skipListQuery(DEFAULT_LIST_FILTERS)).toBe('temp_skip_items=tag:0');
    });
  });

  describe('listFilterQuery', () => {
    it('always carries the skip list, alone when no other filter is set', () => {
      expect(listFilterQuery(DEFAULT_LIST_FILTERS)).toBe('temp_skip_items=tag:0');
    });

    it('names every filter by the parameter the site takes', () => {
      const filters: ListFilters = {
        ...DEFAULT_LIST_FILTERS,
        types: ['192', '2109'],
        sources: ['1821'],
        quality: '3',
        duration: '300-1200',
        date: '6',
        uploader: '2',
        sort: 'video_viewed_month',
        categories: [
          { id: '199', name: '3D' },
          { id: '92', name: 'MMD' },
        ],
        blockedCategories: [{ id: '214', name: '2D' }],
        blockedTags: [{ id: '23', name: 'sound' }],
        blockedArtists: [{ id: '204', name: 'Unknown Artist' }],
      };

      expect(listFilterQuery(filters)).toBe(
        'flag1=192,2109,1821&is_hd=3&duration_from=300&duration_to=1200&post_date_from=6' +
          '&flag2=2&sort_by=video_viewed_month&category_ids=199,92' +
          '&temp_skip_items=cat:214,tag:23,model:204'
      );
    });

    it('gives each duration range the bounds it has', () => {
      const withDuration = (duration: ListFilters['duration']) =>
        listFilterQuery({ ...DEFAULT_LIST_FILTERS, duration });

      // Under a minute has no lower bound on the site — not a zero.
      expect(withDuration('0-60')).toBe('duration_to=60&temp_skip_items=tag:0');
      expect(withDuration('60-300')).toBe('duration_from=60&duration_to=300&temp_skip_items=tag:0');
      expect(withDuration('1200-')).toBe('duration_from=1200&temp_skip_items=tag:0');
    });

    it('leaves out what is not set', () => {
      expect(listFilterQuery({ ...DEFAULT_LIST_FILTERS, sources: ['4747'] })).toBe(
        'flag1=4747&temp_skip_items=tag:0'
      );
      expect(listFilterQuery({ ...DEFAULT_LIST_FILTERS, sort: 'rating_week' })).toBe(
        'sort_by=rating_week&temp_skip_items=tag:0'
      );
      expect(
        listFilterQuery({
          ...DEFAULT_LIST_FILTERS,
          blockedTags: [{ id: '15', name: 'futanari' }],
        })
      ).toBe('temp_skip_items=tag:15');
    });
  });

  describe('activeFilterCount', () => {
    it('counts each set setting once, however many items it holds', () => {
      expect(activeFilterCount(DEFAULT_LIST_FILTERS)).toBe(0);

      const filters: ListFilters = {
        ...DEFAULT_LIST_FILTERS,
        types: ['192', '2109'],
        sources: ['1821'],
        quality: '1',
        date: '3',
        sort: 'rating',
        categories: [{ id: '199', name: '3D' }],
        blockedArtists: [
          { id: '204', name: 'Unknown Artist' },
          { id: '639', name: 'Jackerman' },
        ],
      };
      expect(activeFilterCount(filters)).toBe(7);
    });
  });

  describe('toListFilters', () => {
    it('is the defaults for anything that is not a saved object', () => {
      for (const junk of [null, undefined, 'nope', 7, []]) {
        expect(toListFilters(junk)).toEqual(DEFAULT_LIST_FILTERS);
      }
    });

    it('keeps a type and a source the site has, and no other id', () => {
      const filters = toListFilters({ types: ['2109', '15', '9999'], sources: ['1821', '2109'] });
      expect(filters.types).toEqual(['2109', '15']);
      expect(filters.sources).toEqual(['1821']);
    });

    it('falls back to "any" for a code it does not know', () => {
      const filters = toListFilters({
        quality: '4',
        duration: '45-90',
        date: 'yesterday',
        uploader: true,
        sort: 'oldest',
      });
      expect(filters).toMatchObject({
        quality: '',
        duration: '',
        date: '',
        uploader: '',
        sort: '',
      });
    });

    it('keeps a picked item by its numeric id and name, once each', () => {
      const items = [
        { id: '199', name: ' 3D ' },
        { id: '199', name: '3D again' },
        { id: 214, name: '2D' },
        { id: 'three-d', name: '3D' },
        { id: '92', name: '' },
        { id: '92' },
        null,
        'MMD',
      ];
      const filters = toListFilters({ ...DEFAULT_LIST_FILTERS, blockedTags: items });
      expect(filters.blockedTags).toEqual([{ id: '199', name: '3D' }]);
    });

    it('falls back to "any" field by field when the saved value is partial', () => {
      expect(toListFilters({ types: ['15'], quality: '2' })).toEqual({
        ...DEFAULT_LIST_FILTERS,
        types: ['15'],
        quality: '2',
      });
    });
  });

  describe('toggled', () => {
    it('adds an id that is not there and removes one that is', () => {
      expect(toggled(['192'], '2109')).toEqual(['192', '2109']);
      expect(toggled(['192', '2109'], '2109')).toEqual(['192']);
    });
  });
});
