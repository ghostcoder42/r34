import { keepPreviousData } from '@tanstack/react-query';
import { createQuery } from 'react-query-kit';

import {
  type FilterCandidate,
  type FilterCandidateKind,
  fetchFilterCandidates,
} from '@/lib/r34/scraper';

// These lookups answer in one small reply and rarely change, and a failed one
// is shown where it is used — so it is kept for the day and not retried in the
// background (the default three retries would keep a type-ahead waiting).
const lookup = { staleTime: 24 * 60 * 60 * 1000, retry: 0 } as const;

/** The site's categories, to pick which to show and which to block. */
export const useFilterCategories = createQuery<FilterCandidate[], void, Error>({
  queryKey: ['filterLookup', 'categories'],
  fetcher: () => fetchFilterCandidates('categories'),
  ...lookup,
});

/**
 * The tags or artists whose name contains `term`; the 30 most used ones
 * while `term` is empty.
 */
export const useFilterCandidates = createQuery<
  FilterCandidate[],
  { kind: Exclude<FilterCandidateKind, 'categories'>; term: string },
  Error
>({
  queryKey: ['filterLookup'],
  fetcher: ({ kind, term }) => fetchFilterCandidates(kind, term),
  // A new term keeps the last matches on screen until its own arrive, so the
  // list doesn't blink with every keystroke.
  placeholderData: keepPreviousData,
  ...lookup,
});
