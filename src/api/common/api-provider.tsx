import { useReactQueryDevTools } from '@dev-plugins/react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';

import { listFilterQuery } from '@/lib/r34/list-filters';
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

/**
 * Root of every query key that holds a site list the content filters apply
 * to. A member's own page is never filtered, so `memberVideos` is not here.
 */
const LIST_QUERY_ROOTS = ['videos', 'modelVideos', 'search', 'tagVideos'];

export function APIProvider({ children }: { children: React.ReactNode }) {
  useReactQueryDevTools(queryClient);

  // Every list address carries the content filters, which are read when the
  // list is fetched — so they are not part of the query keys, and a list
  // loaded before a filter changed kept its old contents until it happened to
  // refetch: changing a filter looked as if it did nothing. Dropping the
  // cached lists makes the ones on screen load again, the others next time
  // they open. What matters is the request, so a change that leaves it as it
  // was reloads nothing.
  React.useEffect(() => {
    let query = listFilterQuery(useListFilterStore.getState().filters);
    return useListFilterStore.subscribe(() => {
      const next = listFilterQuery(useListFilterStore.getState().filters);
      if (next === query) return;
      query = next;
      for (const root of LIST_QUERY_ROOTS) {
        void queryClient.resetQueries({ queryKey: [root] });
      }
    });
  }, []);

  return (
    // Provide the client to your App
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
