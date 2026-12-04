import type * as React from 'react';
import { TouchableOpacity } from 'react-native';

import { Text } from '@/components/ui';
import { useTranslate } from '@/lib/i18n';

/**
 * Follow toggle, shown in the header of the uploader and artist pages. The
 * pill carries its own colors so it reads the same on either header theme.
 */
export function FollowButton({
  followed,
  onPress,
}: {
  followed: boolean;
  onPress: () => void;
}): React.ReactElement {
  const t = useTranslate();

  return (
    <TouchableOpacity
      onPress={onPress}
      testID="follow-button"
      className="mr-2 rounded-full px-3 py-1"
      style={{ backgroundColor: followed ? '#6366f1' : '#e5e5e5' }}
    >
      <Text className="text-xs font-medium" style={{ color: followed ? 'white' : '#333' }}>
        {followed ? `✓ ${t('following.following')}` : `+ ${t('following.follow')}`}
      </Text>
    </TouchableOpacity>
  );
}
