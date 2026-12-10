import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTranslate } from '@/lib/i18n';

type ChipProps = {
  label: string;
  testID?: string;
};

/** A pill that is on or off; tapping it switches. */
export function ToggleChip({
  label,
  selected = false,
  onPress,
  testID,
}: ChipProps & { selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      className={`rounded-full border px-3 py-1.5 ${selected ? 'border-primary-500 bg-primary-500' : 'border-neutral-300 dark:border-neutral-600'}`}
    >
      <Text
        className={`text-sm ${selected ? 'font-medium text-white' : 'text-neutral-800 dark:text-neutral-100'}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A pill standing for something picked; its × takes the pick back. */
export function RemovableChip({ label, onRemove, testID }: ChipProps & { onRemove: () => void }) {
  const t = useTranslate();
  return (
    <View className="flex-row items-center rounded-full border border-neutral-200 bg-neutral-100 pl-3 dark:border-neutral-600 dark:bg-neutral-700">
      <Text
        className="max-w-[280px] py-1.5 text-sm text-neutral-800 dark:text-neutral-100"
        numberOfLines={1}
      >
        {label}
      </Text>
      <Pressable
        onPress={onRemove}
        hitSlop={8}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t('filters.remove', { name: label })}
        className="px-2.5 py-1.5"
      >
        <Text className="text-lg leading-5 text-neutral-500 dark:text-neutral-400">×</Text>
      </Pressable>
    </View>
  );
}
