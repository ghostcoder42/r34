import { MenuView } from '@react-native-menu/menu';
import type * as React from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import { Share as ShareIcon } from '@/components/ui/icons';
import { useShareMenu } from '@/lib/hooks/use-share-menu';

/** Share pill: taps open a menu with "Share to apps…" and "Copy link". */
export function ShareButton({ url, title }: { url: string; title: string }): React.ReactElement {
  const share = useShareMenu(url, title);

  return (
    <MenuView
      actions={share.actions}
      onPressAction={({ nativeEvent }) => share.runAction(nativeEvent.event)}
    >
      <View
        accessibilityRole="button"
        className="flex-row items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
      >
        <ShareIcon width={16} height={16} />
        <Text className="text-sm">{share.title}</Text>
      </View>
    </MenuView>
  );
}
