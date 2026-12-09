// The app's storage, as an in-memory map. (Imports are hoisted above this
// file's own declarations, so the map lives inside the mock.)
jest.mock('@/lib/storage', () => {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => {
      const value = memory.get(key);
      return value === undefined ? null : JSON.parse(value);
    },
    setItem: (key: string, value: unknown) => {
      memory.set(key, JSON.stringify(value));
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    storage: { getString: (key: string) => memory.get(key) },
  };
});

// The lookups are answered from fixed lists, one per kind of thing to pick.
const mockUseFilterCategories = jest.fn();
const mockUseFilterCandidates = jest.fn();
jest.mock('@/api/filter-queries', () => ({
  useFilterCategories: (...args: unknown[]) => mockUseFilterCategories(...args),
  useFilterCandidates: (...args: unknown[]) => mockUseFilterCandidates(...args),
}));

jest.mock('expo-router', () => ({
  Stack: {
    // Only the action the screen puts in its header matters here.
    Screen: ({ options }: { options?: { headerRight?: () => unknown } }) =>
      options?.headerRight?.() ?? null,
  },
}));

jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn() }));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));

import { Alert } from 'react-native';
import { showMessage } from 'react-native-flash-message';

import { DEFAULT_LIST_FILTERS } from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';
import { act, cleanup, render, screen, setup, waitFor } from '@/lib/test-utils';

import Filters from './filters';

const categories = [
  { id: '199', title: '3D', total: 173759 },
  { id: '214', title: '2D', total: 82586 },
];
const tags = [
  { id: '23', title: 'sound', total: 237928 },
  { id: '2553', title: 'no sound', total: 36028 },
];

const answered = (data: unknown[]) => ({
  data,
  isPending: false,
  isError: false,
  refetch: jest.fn(),
});

beforeEach(() => {
  jest.clearAllMocks();
  useListFilterStore.setState({ filters: DEFAULT_LIST_FILTERS });
  mockUseFilterCategories.mockReturnValue(answered(categories));
  mockUseFilterCandidates.mockReturnValue(answered(tags));
});

afterEach(cleanup);

describe('Filters screen', () => {
  it('shows every filter at "any" when none is set', async () => {
    await render(<Filters />);

    expect(screen.getByTestId('filters-quality')).toHaveTextContent(/Any$/);
    expect(screen.getByTestId('filters-duration')).toHaveTextContent(/Any$/);
    expect(screen.getByTestId('filters-date')).toHaveTextContent(/Any\ time$/);
    expect(screen.getByTestId('filters-uploader')).toHaveTextContent(/Any$/);
    expect(screen.getByTestId('filters-sort')).toHaveTextContent(/Newest$/);
    expect(screen.getByTestId('filters-only-categories')).toHaveTextContent(/All$/);
    expect(screen.getByTestId('filters-blocked-categories')).toHaveTextContent(/None$/);
    expect(screen.getByTestId('filters-blocked-tags')).toHaveTextContent(/None$/);
    expect(screen.getByTestId('filters-blocked-artists')).toHaveTextContent(/None$/);

    for (const id of ['2109', '192', '15']) {
      expect(screen.getByTestId(`filters-type-${id}`)).not.toBeChecked();
    }
    for (const id of ['4747', '1821']) {
      expect(screen.getByTestId(`filters-source-${id}`)).not.toBeChecked();
    }
    expect(screen.getByTestId('filters-reset')).toBeDisabled();
  });

  it('toggles a type or a source on and off', async () => {
    const { user } = await setup(<Filters />);

    await user.press(screen.getByTestId('filters-type-2109'));
    await user.press(screen.getByTestId('filters-source-1821'));

    expect(useListFilterStore.getState().filters).toMatchObject({
      types: ['2109'],
      sources: ['1821'],
    });
    expect(screen.getByTestId('filters-type-2109')).toBeChecked();
    expect(screen.getByTestId('filters-reset')).not.toBeDisabled();

    await user.press(screen.getByTestId('filters-type-2109'));

    expect(useListFilterStore.getState().filters.types).toEqual([]);
  });

  it('picks a single choice from its sheet', async () => {
    const { user } = await setup(<Filters />);

    await user.press(screen.getByTestId('filters-sort'));
    await user.press(screen.getByTestId('filters-sort-item-rating_week'));

    expect(useListFilterStore.getState().filters.sort).toBe('rating_week');
    expect(screen.getByTestId('filters-sort')).toHaveTextContent(/Top\ rated\ this\ week$/);
  });

  it('picks categories to show, which then count as taken for blocking', async () => {
    const { user } = await setup(<Filters />);

    await user.press(screen.getByTestId('filters-only-categories'));
    await user.press(screen.getByTestId('filters-category-sheet-option-199'));

    expect(useListFilterStore.getState().filters.categories).toEqual([{ id: '199', name: '3D' }]);
    expect(screen.getByTestId('filters-only-categories')).toHaveTextContent(/1\ picked$/);
    expect(screen.getByTestId('filters-categories-chip-199')).toBeOnTheScreen();

    await user.press(screen.getByTestId('filters-blocked-categories'));
    expect(screen.getByTestId('filters-category-sheet-option-199')).toBeDisabled();

    await user.press(screen.getByTestId('filters-category-sheet-option-214'));

    expect(useListFilterStore.getState().filters.blockedCategories).toEqual([
      { id: '214', name: '2D' },
    ]);
    expect(screen.getByTestId('filters-blocked-categories')).toHaveTextContent(/1\ picked$/);

    // A chip takes its pick back.
    await user.press(screen.getByTestId('filters-categories-chip-199'));

    expect(useListFilterStore.getState().filters.categories).toEqual([]);
  });

  it("blocks a tag from the sheet, which looks the site up only once it's open", async () => {
    const { user } = await setup(<Filters />);

    // Both tag and artist sheets exist; the artist one was rendered last.
    expect(mockUseFilterCandidates).toHaveBeenLastCalledWith({
      variables: { kind: 'artists', term: '' },
      enabled: false,
    });

    await user.press(screen.getByTestId('filters-blocked-tags'));
    expect(mockUseFilterCandidates).toHaveBeenCalledWith({
      variables: { kind: 'tags', term: '' },
      enabled: true,
    });

    await user.press(screen.getByTestId('filters-blocked-tags-sheet-option-23'));

    expect(useListFilterStore.getState().filters.blockedTags).toEqual([
      { id: '23', name: 'sound' },
    ]);
    expect(screen.getByTestId('filters-blocked-tags')).toHaveTextContent(/1\ picked$/);
    expect(screen.getByTestId('filters-blockedTags-chip-23')).toBeOnTheScreen();

    const search = screen.getByTestId('filters-blocked-tags-sheet-search');

    // One character is below the site's lookup threshold of two: once the
    // typing has settled, the sheet still asks for the most used.
    await user.type(search, 's');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(mockUseFilterCandidates).toHaveBeenLastCalledWith({
      variables: { kind: 'tags', term: '' },
      enabled: true,
    });

    await user.type(search, 'o');

    await waitFor(() =>
      expect(mockUseFilterCandidates).toHaveBeenLastCalledWith({
        variables: { kind: 'tags', term: 'so' },
        enabled: true,
      })
    );
  });

  it('resets every filter once confirmed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useListFilterStore.setState({
      filters: { ...DEFAULT_LIST_FILTERS, types: ['192'], quality: '3' },
    });
    const { user } = await setup(<Filters />);

    await user.press(screen.getByTestId('filters-reset'));

    // The confirming button is the second one; the first only cancels.
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons[1]?.onPress?.();
    });

    expect(useListFilterStore.getState().filters).toEqual(DEFAULT_LIST_FILTERS);
    expect(screen.getByTestId('filters-reset')).toBeDisabled();
    expect(showMessage).toHaveBeenCalledTimes(1);
  });
});
