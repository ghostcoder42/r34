import { create } from 'zustand';

import {
  DEFAULT_LIST_FILTERS,
  FILTER_SOURCES,
  FILTER_TYPES,
  type ListFilters,
  type PickedItem,
  type PickedListKey,
  toListFilters,
  toggled,
} from '@/lib/r34/list-filters';
import { getItem, setItem } from '@/lib/storage';

const FILTERS_KEY = 'list_filters';
/**
 * What this setting was before it covered more than the site's "type" groups:
 * the chosen group ids as a plain list. Read when the filters have never been
 * saved, so that a selection made by an older build carries over.
 */
const LEGACY_ORIENTATION_KEY = 'content_orientation';

/** A stored value, or null when there is none or it cannot be read. */
function readStored(key: string): unknown {
  try {
    return getItem<unknown>(key);
  } catch {
    return null;
  }
}

function loadFilters(): ListFilters {
  const saved = readStored(FILTERS_KEY);
  if (saved !== null) return toListFilters(saved);

  const legacy = readStored(LEGACY_ORIENTATION_KEY);
  const ids = Array.isArray(legacy)
    ? legacy.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    ...DEFAULT_LIST_FILTERS,
    types: FILTER_TYPES.filter((type) => ids.includes(type.id)).map((type) => type.id),
    sources: FILTER_SOURCES.filter((source) => ids.includes(source.id)).map((source) => source.id),
  };
}

type ListFilterStore = {
  filters: ListFilters;
  set: (patch: Partial<ListFilters>) => void;
  /** Adds `id` to the types or the sources, or removes it when it is already there. */
  toggle: (key: 'types' | 'sources', id: string) => void;
  pick: (key: PickedListKey, item: PickedItem) => void;
  unpick: (key: PickedListKey, id: string) => void;
  reset: () => void;
};

export const useListFilterStore = create<ListFilterStore>((set, get) => {
  const commit = (filters: ListFilters) => {
    setItem(FILTERS_KEY, filters);
    set({ filters });
  };
  return {
    filters: loadFilters(),

    set: (patch) => commit({ ...get().filters, ...patch }),

    toggle: (key, id) => commit({ ...get().filters, [key]: toggled(get().filters[key], id) }),

    pick: (key, item) => {
      const list = get().filters[key];
      if (list.some((known) => known.id === item.id)) return;
      commit({ ...get().filters, [key]: [...list, item] });
    },

    unpick: (key, id) =>
      commit({ ...get().filters, [key]: get().filters[key].filter((item) => item.id !== id) }),

    reset: () => commit(DEFAULT_LIST_FILTERS),
  };
});
