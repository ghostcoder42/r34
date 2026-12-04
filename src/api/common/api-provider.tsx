import { useReactQueryDevTools } from '@dev-plugins/react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';

import { getOrientationFlag1, useOrientationStore } from '@/lib/stores/orientation-store';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Serve cached data on remount within this window instead of re-scraping
      // every visit. Pull-to-refresh still forces a refetch.
      staleTime: 5 * 60 * 1000,
    },
  },
});

/** Root of every query key that holds a site list. */
const LIST_QUERY_ROOTS = ['videos', 'modelVideos', 'memberVideos', 'search', 'tagVideos'];

export function APIProvider({ children }: { children: React.ReactNode }) {
  useReactQueryDevTools(queryClient);

  // Every list address carries the orientation filter, which is read when the
  // list is fetched — so it is not part of the query keys, and a list loaded
  // before the setting changed kept its old contents until it happened to
  // refetch: a new selection looked as if it did nothing. Dropping the cached
  // lists makes the ones on screen load again, the others next time they open.
  React.useEffect(() => {
    let flag1 = getOrientationFlag1();
    return useOrientationStore.subscribe(() => {
      const next = getOrientationFlag1();
      if (next === flag1) return;
      flag1 = next;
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
