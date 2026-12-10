import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import * as React from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';

import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import BottomSheetKeyboardAwareScrollView from '@/components/ui/modal-keyboard-aware-scroll-view';
import { Check } from '@/components/ui/select';
import { Text } from '@/components/ui/text';

/** One thing to pick from: what its row says, and whether it can be picked here. */
export type PickOption = {
  value: string;
  label: string;
  /** A second line under the label. */
  hint?: string;
  /** Why it can't be picked here, when it can't. */
  unavailable?: string;
};

type Props = {
  title: string;
  options: PickOption[];
  selected: string[];
  onToggle: (value: string) => void;
  /**
   * A search field above the list: its text, where a new one goes, a note
   * under it, and whether it takes focus when the sheet opens.
   */
  search?: {
    value: string;
    onChange: (text: string) => void;
    placeholder: string;
    note?: string;
    autoFocus?: boolean;
  };
  /** Shown in place of the list while it loads, or when it failed or is empty. */
  message?: React.ReactNode;
  onDismiss?: () => void;
  testID?: string;
};

// What the sheet shows around its list, for sizing it to its content.
const ROW_HEIGHT = 62;
const MESSAGE_HEIGHT = 140;
const SHELL_HEIGHT = 110;
/** The most of the window any sheet takes. */
const SHEET_FRACTION = 0.9;

/**
 * How tall the sheet opens. A sheet with a search field is always tall,
 * whatever it has to show: the keyboard takes the lower part of the screen
 * and the sheet does not move out of its way on every device (it doesn't on
 * an Android 8 tablet), so the field and the first matches have to sit high
 * enough to stay visible — and a sheet that shrank with its matches would
 * drop behind the keyboard.
 */
export function pickSheetHeight({
  windowHeight,
  search = false,
  rows,
  message = false,
}: {
  windowHeight: number;
  search?: boolean;
  rows: number;
  message?: boolean;
}): number {
  const tallest = Math.round(windowHeight * SHEET_FRACTION);
  if (search) return tallest;
  return Math.min(SHELL_HEIGHT + (message ? MESSAGE_HEIGHT : rows * ROW_HEIGHT), tallest);
}

/**
 * A sheet for picking several of a list. Each tap applies at once, so the
 * screen behind shows what is picked as it changes. `search` adds a field
 * above the list for the caller to look up or filter `options` by.
 */
export const PickSheet = React.forwardRef<BottomSheetModal, Props>(
  ({ title, options, selected, onToggle, search, message, onDismiss, testID }, ref) => {
    const { height: windowHeight } = useWindowDimensions();
    const height = pickSheetHeight({
      windowHeight,
      search: Boolean(search),
      rows: options.length,
      message: Boolean(message),
    });
    const snapPoints = React.useMemo(() => [height], [height]);

    return (
      <Modal
        ref={ref}
        title={title}
        snapPoints={snapPoints}
        onDismiss={onDismiss}
        // Where the platform honours it, the keyboard resizes the sheet.
        android_keyboardInputMode="adjustResize"
      >
        {search && (
          <View className="px-4 pb-1">
            <Input
              value={search.value}
              onChangeText={search.onChange}
              placeholder={search.placeholder}
              placeholderTextColor="#9ca3af"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus={search.autoFocus ?? false}
              returnKeyType="search"
              testID={testID ? `${testID}-search` : undefined}
            />
            {search.note ? (
              <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
                {search.note}
              </Text>
            ) : null}
          </View>
        )}
        <BottomSheetKeyboardAwareScrollView
          showsVerticalScrollIndicator={false}
          // A tap on a row picks it, even while the search field has focus:
          // left to the platform, such a tap only closes the keyboard.
          keyboardShouldPersistTaps="always"
          testID={testID ? `${testID}-list` : undefined}
        >
          {message ??
            options.map((option) => (
              <PickRow
                key={option.value}
                option={option}
                picked={selected.includes(option.value)}
                onPress={() => onToggle(option.value)}
                testID={testID ? `${testID}-option-${option.value}` : undefined}
              />
            ))}
        </BottomSheetKeyboardAwareScrollView>
      </Modal>
    );
  }
);

function PickRow({
  option,
  picked,
  onPress,
  testID,
}: {
  option: PickOption;
  picked: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const unavailable = option.unavailable !== undefined;
  return (
    <Pressable
      onPress={onPress}
      disabled={unavailable}
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: picked, disabled: unavailable }}
      className="flex-row items-center border-b border-neutral-200 px-4 py-2.5 dark:border-neutral-700"
    >
      <View className="flex-1 pr-2">
        <Text
          className={
            unavailable
              ? 'text-neutral-400 dark:text-neutral-500'
              : 'text-neutral-900 dark:text-neutral-100'
          }
        >
          {option.label}
        </Text>
        {option.hint ? (
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">{option.hint}</Text>
        ) : null}
      </View>
      {unavailable ? (
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">{option.unavailable}</Text>
      ) : picked ? (
        <Check />
      ) : null}
    </Pressable>
  );
}
