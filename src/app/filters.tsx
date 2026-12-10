import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { Stack } from 'expo-router';
import * as React from 'react';
import { Alert, Pressable, View } from 'react-native';
import { showMessage } from 'react-native-flash-message';

import { useFilterCandidates, useFilterCategories } from '@/api/filter-queries';
import { RemovableChip, ToggleChip } from '@/components/settings/chip';
import { ChoiceItem } from '@/components/settings/choice-item';
import { Item } from '@/components/settings/item';
import { ItemsContainer } from '@/components/settings/items-container';
import { type PickOption, PickSheet } from '@/components/settings/pick-sheet';
import {
  ActivityIndicator,
  FocusAwareStatusBar,
  SafeAreaView,
  ScrollView,
  Text,
} from '@/components/ui';
import type { TxKeyPath } from '@/lib';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { useTranslate } from '@/lib/i18n';
import {
  FILTER_SOURCES,
  FILTER_TYPES,
  type ListFilters,
  type PickedListKey,
  activeFilterCount,
} from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';

/** A single-choice filter: its row, and what each of its values is called. */
type ChoiceTable<V extends string> = {
  label: TxKeyPath;
  options: readonly (readonly [value: V, label: TxKeyPath])[];
};

const QUALITY: ChoiceTable<ListFilters['quality']> = {
  label: 'filters.quality.label',
  options: [
    ['', 'filters.quality.any'],
    ['1', 'filters.quality.hd'],
    ['2', 'filters.quality.fhd'],
    ['3', 'filters.quality.uhd'],
  ],
};

const DURATION: ChoiceTable<ListFilters['duration']> = {
  label: 'filters.duration.label',
  options: [
    ['', 'filters.duration.any'],
    ['0-60', 'filters.duration.short'],
    ['60-300', 'filters.duration.medium'],
    ['300-1200', 'filters.duration.long'],
    ['1200-', 'filters.duration.huge'],
  ],
};

const DATE: ChoiceTable<ListFilters['date']> = {
  label: 'filters.date.label',
  options: [
    ['', 'filters.date.any'],
    ['1', 'filters.date.day'],
    ['2', 'filters.date.two_days'],
    ['3', 'filters.date.week'],
    ['4', 'filters.date.month'],
    ['5', 'filters.date.quarter'],
    ['6', 'filters.date.year'],
  ],
};

const UPLOADER: ChoiceTable<ListFilters['uploader']> = {
  label: 'filters.uploader.label',
  options: [
    ['', 'filters.uploader.any'],
    ['1', 'filters.uploader.verified'],
    ['2', 'filters.uploader.unverified'],
  ],
};

const SORT: ChoiceTable<ListFilters['sort']> = {
  label: 'filters.sort.label',
  options: [
    ['', 'filters.sort.newest'],
    ['video_viewed', 'filters.sort.viewed'],
    ['video_viewed_month', 'filters.sort.viewed_month'],
    ['video_viewed_week', 'filters.sort.viewed_week'],
    ['video_viewed_today', 'filters.sort.viewed_today'],
    ['rating', 'filters.sort.rating'],
    ['rating_month', 'filters.sort.rating_month'],
    ['rating_week', 'filters.sort.rating_week'],
    ['rating_today', 'filters.sort.rating_today'],
    ['duration', 'filters.sort.longest'],
    ['pseudo_rand', 'filters.sort.random'],
  ],
};

const DIVIDER = <View className="border-t border-neutral-200 dark:border-neutral-700" />;

/**
 * What a sheet says instead of its list: a spinner, a message, or one to tap
 * for a retry. It sits at the top of the list's place, above the keyboard.
 */
function SheetMessage({
  tx,
  onPress,
  children,
}: { tx?: TxKeyPath; onPress?: () => void; children?: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} className="items-center py-10">
      {children}
      {tx ? (
        <Text
          className={`${onPress ? 'text-primary-500' : 'text-neutral-500 dark:text-neutral-400'}`}
          tx={tx}
        />
      ) : null}
    </Pressable>
  );
}

export default function Filters(): React.ReactElement {
  const t = useTranslate();
  const filters = useListFilterStore((state) => state.filters);
  const { set, toggle, reset } = useListFilterStore();
  const active = activeFilterCount(filters);

  const handleReset = () => {
    Alert.alert(t('filters.reset_title'), t('filters.reset_msg'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('filters.reset'),
        style: 'destructive',
        onPress: () => {
          reset();
          showMessage({
            message: t('filters.reset_done'),
            type: 'success',
            position: 'top',
            duration: 1500,
          });
        },
      },
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-neutral-900">
      <Stack.Screen
        options={{
          title: t('filters.title'),
          headerRight: () => (
            <Pressable
              onPress={handleReset}
              disabled={active === 0}
              hitSlop={8}
              testID="filters-reset"
              className="mr-2 px-2 py-1"
            >
              <Text
                className={`text-sm font-medium ${active === 0 ? 'text-neutral-400 dark:text-neutral-600' : 'text-primary-500'}`}
              >
                {t('filters.reset')}
              </Text>
            </Pressable>
          ),
        }}
      />
      <FocusAwareStatusBar />
      <ScrollView className="flex-1">
        <View className="px-4 pb-10">
          <Text
            className="pt-2 text-xs leading-4 text-neutral-500 dark:text-neutral-400"
            tx="filters.intro"
          />

          {/* What a video is: several picked means any of them, as on the site */}
          <ItemsContainer title="filters.content">
            <View className="px-4 py-3">
              <Text tx="filters.type" />
              <View className="mt-2 flex-row flex-wrap gap-2">
                {FILTER_TYPES.map((type) => (
                  <ToggleChip
                    key={type.id}
                    label={type.label}
                    selected={filters.types.includes(type.id)}
                    onPress={() => toggle('types', type.id)}
                    testID={`filters-type-${type.id}`}
                  />
                ))}
              </View>
              <Text
                className="mt-2 text-xs leading-4 text-neutral-500 dark:text-neutral-400"
                tx="filters.type_hint"
              />
            </View>
            {DIVIDER}
            <View className="px-4 py-3">
              <Text tx="filters.source" />
              <View className="mt-2 flex-row flex-wrap gap-2">
                {FILTER_SOURCES.map((source) => (
                  <ToggleChip
                    key={source.id}
                    label={source.label}
                    selected={filters.sources.includes(source.id)}
                    onPress={() => toggle('sources', source.id)}
                    testID={`filters-source-${source.id}`}
                  />
                ))}
              </View>
              <Text
                className="mt-2 text-xs leading-4 text-neutral-500 dark:text-neutral-400"
                tx="filters.source_hint"
              />
            </View>
          </ItemsContainer>

          <ItemsContainer title="filters.lists">
            <ChoiceItem
              text={QUALITY.label}
              options={QUALITY.options}
              value={filters.quality}
              onChange={(quality) => set({ quality })}
              testID="filters-quality"
            />
            {DIVIDER}
            <ChoiceItem
              text={DURATION.label}
              options={DURATION.options}
              value={filters.duration}
              onChange={(duration) => set({ duration })}
              testID="filters-duration"
            />
            {DIVIDER}
            <ChoiceItem
              text={DATE.label}
              options={DATE.options}
              value={filters.date}
              onChange={(date) => set({ date })}
              testID="filters-date"
            />
            {DIVIDER}
            <ChoiceItem
              text={UPLOADER.label}
              options={UPLOADER.options}
              value={filters.uploader}
              onChange={(uploader) => set({ uploader })}
              testID="filters-uploader"
            />
            {DIVIDER}
            <ChoiceItem
              text={SORT.label}
              options={SORT.options}
              value={filters.sort}
              onChange={(sort) => set({ sort })}
              testID="filters-sort"
            />
          </ItemsContainer>

          <ItemsContainer title="filters.categories">
            <CategoryRows />
          </ItemsContainer>

          <ItemsContainer title="filters.tags_artists">
            <BlockListRow
              kind="tags"
              text="filters.blocked_tags"
              sheetTitle={t('filters.blocked_tags')}
              searchPlaceholder={t('filters.search_tags')}
              testID="filters-blocked-tags"
            />
            {DIVIDER}
            <BlockListRow
              kind="artists"
              text="filters.blocked_artists"
              sheetTitle={t('filters.blocked_artists')}
              searchPlaceholder={t('filters.search_artists')}
              testID="filters-blocked-artists"
            />
          </ItemsContainer>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * "Show only" and "Block" for the site's categories. One sheet picks for
 * both: each row is a checkbox for whichever list it was opened for, and a
 * category already in the other list is shown as taken — it can't be both.
 */
function CategoryRows(): React.ReactElement {
  const t = useTranslate();
  const filters = useListFilterStore((state) => state.filters);
  const { pick, unpick } = useListFilterStore();
  const sheet = React.useRef<BottomSheetModal>(null);
  // Which list the sheet picks for; null while it is closed.
  const [picking, setPicking] = React.useState<'categories' | 'blockedCategories' | null>(null);
  const [term, setTerm] = React.useState('');
  const { data, isPending, isError, refetch } = useFilterCategories();
  const categories = data ?? [];

  const openSheet = (list: 'categories' | 'blockedCategories') => {
    setTerm('');
    setPicking(list);
    sheet.current?.present();
  };

  const needle = term.trim().toLowerCase();
  const shown = needle
    ? categories.filter((category) => category.title.toLowerCase().includes(needle))
    : categories;
  const blocking = picking === 'blockedCategories';
  const own = blocking ? filters.blockedCategories : filters.categories;
  const other = blocking ? filters.categories : filters.blockedCategories;
  const takenLabel = blocking ? t('filters.shown_only') : t('filters.blocked');

  const options: PickOption[] = shown.map((category) => ({
    value: category.id,
    label: category.title,
    hint: t('filters.videos_count', { count: category.total }),
    unavailable: other.some((item) => item.id === category.id) ? takenLabel : undefined,
  }));

  const toggleCategory = (id: string) => {
    const category = categories.find((entry) => entry.id === id);
    if (!category || !picking) return;
    if (own.some((item) => item.id === id)) {
      unpick(picking, id);
    } else {
      pick(picking, { id, name: category.title });
    }
  };

  const message = isPending ? (
    <SheetMessage>
      <ActivityIndicator />
    </SheetMessage>
  ) : isError ? (
    <SheetMessage tx="filters.load_failed" onPress={() => refetch()} />
  ) : options.length === 0 ? (
    <SheetMessage tx="filters.no_results" />
  ) : undefined;

  const pickedCount = (list: 'categories' | 'blockedCategories') =>
    filters[list].length > 0
      ? t('filters.picked_count', { count: filters[list].length })
      : t(list === 'categories' ? 'filters.all_categories' : 'filters.picked_none');

  return (
    <>
      <Item
        text="filters.only_categories"
        value={pickedCount('categories')}
        onPress={() => openSheet('categories')}
        testID="filters-only-categories"
      />
      <PickedChips listKey="categories" />
      {DIVIDER}
      <Item
        text="filters.blocked_categories"
        value={pickedCount('blockedCategories')}
        onPress={() => openSheet('blockedCategories')}
        testID="filters-blocked-categories"
      />
      <PickedChips listKey="blockedCategories" />
      <PickSheet
        ref={sheet}
        title={t(blocking ? 'filters.blocked_categories' : 'filters.only_categories')}
        options={options}
        selected={own.map((item) => item.id)}
        onToggle={toggleCategory}
        search={{ value: term, onChange: setTerm, placeholder: t('filters.search_categories') }}
        message={message}
        onDismiss={() => setPicking(null)}
        testID="filters-category-sheet"
      />
    </>
  );
}

/** What a list has picked, as a chip per item that takes it back when tapped. */
function PickedChips({ listKey }: { listKey: PickedListKey }) {
  const list = useListFilterStore((state) => state.filters[listKey]);
  const unpick = useListFilterStore((state) => state.unpick);
  if (list.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-2 px-4 pb-3">
      {list.map((item) => (
        <RemovableChip
          key={item.id}
          label={item.name}
          onRemove={() => unpick(listKey, item.id)}
          testID={`filters-${listKey}-chip-${item.id}`}
        />
      ))}
    </View>
  );
}

/**
 * The tags or artists to keep off the lists. Its sheet searches the site's
 * own lookup as the user types — and, before they do, offers the most used.
 */
function BlockListRow({
  kind,
  text,
  sheetTitle,
  searchPlaceholder,
  testID,
}: {
  kind: 'tags' | 'artists';
  text: TxKeyPath;
  sheetTitle: string;
  searchPlaceholder: string;
  testID: string;
}): React.ReactElement {
  const t = useTranslate();
  const listKey: PickedListKey = kind === 'tags' ? 'blockedTags' : 'blockedArtists';
  const list = useListFilterStore((state) => state.filters[listKey]);
  const { pick, unpick } = useListFilterStore();
  const sheet = React.useRef<BottomSheetModal>(null);
  const [open, setOpen] = React.useState(false);
  const [term, setTerm] = React.useState('');

  // The site looks a term up from two characters on, and lists the most used
  // when asked for nothing — so the sheet has something to offer up front.
  const settled = useDebouncedValue(term);
  const lookup = settled.trim().length >= 2 ? settled.trim() : '';
  const { data, isPending, isError, refetch } = useFilterCandidates({
    variables: { kind, term: lookup },
    enabled: open,
  });
  const candidates = data ?? [];

  const options: PickOption[] = candidates.map((candidate) => ({
    value: candidate.id,
    label: candidate.title,
    hint: t('filters.videos_count', { count: candidate.total }),
  }));

  const toggleBlocked = (id: string) => {
    if (list.some((item) => item.id === id)) {
      unpick(listKey, id);
      return;
    }
    const candidate = candidates.find((entry) => entry.id === id);
    if (candidate) pick(listKey, { id: candidate.id, name: candidate.title });
  };

  const message = !open ? undefined : isPending ? (
    <SheetMessage>
      <ActivityIndicator />
    </SheetMessage>
  ) : isError ? (
    <SheetMessage tx="filters.load_failed" onPress={() => refetch()} />
  ) : options.length === 0 ? (
    <SheetMessage tx="filters.no_results" />
  ) : undefined;

  const openSheet = () => {
    setTerm('');
    setOpen(true);
    sheet.current?.present();
  };

  return (
    <>
      <Item
        text={text}
        value={
          list.length > 0
            ? t('filters.picked_count', { count: list.length })
            : t('filters.picked_none')
        }
        onPress={openSheet}
        testID={testID}
      />
      <PickedChips listKey={listKey} />
      <PickSheet
        ref={sheet}
        title={sheetTitle}
        options={options}
        selected={list.map((item) => item.id)}
        onToggle={toggleBlocked}
        search={{
          value: term,
          onChange: setTerm,
          placeholder: searchPlaceholder,
          note: lookup ? undefined : t('filters.type_to_search'),
          autoFocus: true,
        }}
        message={message}
        onDismiss={() => setOpen(false)}
        testID={`${testID}-sheet`}
      />
    </>
  );
}
