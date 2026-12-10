import { useReactQueryDevTools } from '@dev-plugins/react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';

import { listFilterQuery, skipListQuery } from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Serve cached data on remount within this window instead of re-scraping
      // every visit. Pull-to-refresh still forces a refetch.
      staleTime: 5 * 60 * 1000,
    },
  },
});

/** Root of every query key that holds a site list the content filters apply to. */
const LIST_QUERY_ROOTS = ['videos', 'modelVideos', 'search', 'tagVideos'];
/** A member's own pages take none of those filters, only the skip list. */
const SKIP_LIST_QUERY_ROOTS = ['memberVideos'];

export function APIProvider({ children }: { children: React.ReactNode }) {
  useReactQueryDevTools(queryClient);

  // Every list address carries the content filters, which are read when the
  // list is fetched — so they are not part of the query keys, and a list
  // loaded before a filter changed kept its old contents until it happened to
  // refetch: changing a filter looked as if it did nothing. Dropping the
  // cached lists makes the ones on screen load again, the others next time
  // they open. What matters is the request, so a change that leaves it as it
  // was reloads nothing. A member's pages go with the skip list alone.
  React.useEffect(() => {
    const current = () => {
      const filters = useListFilterStore.getState().filters;
      return [listFilterQuery(filters), skipListQuery(filters)] as const;
    };
    let [query, skip] = current();
    return useListFilterStore.subscribe(() => {
      const [nextQuery, nextSkip] = current();
      if (nextQuery === query) return;
      const skipChanged = nextSkip !== skip;
      query = nextQuery;
      skip = nextSkip;
      const roots = skipChanged
        ? [...LIST_QUERY_ROOTS, ...SKIP_LIST_QUERY_ROOTS]
        : LIST_QUERY_ROOTS;
      for (const root of roots) {
        void queryClient.resetQueries({ queryKey: [root] });
      }
    });
  }, []);

  return (
    // Provide the client to your App
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
