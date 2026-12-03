import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

/**
 * Open the system share sheet with a page link, so the user can pick any app
 * that accepts links. Resolves to false only when the sheet failed to open —
 * dismissing it is a normal outcome, not a failure.
 */
export async function shareLink(url: string, title: string): Promise<boolean> {
  try {
    // Android's Share module drops `url` (only `message` and `title` reach the
    // intent), so the link travels as text there. iOS gets a real URL object,
    // which apps treat as a link (previews, AirDrop, "Add to Reading List").
    if (Platform.OS === 'android') {
      await Share.share({ message: url, title });
    } else {
      await Share.share({ url }, { subject: title });
    }
    return true;
  } catch {
    return false;
  }
}

/** Copy the link to the clipboard. Resolves to whether it was written. */
export async function copyLink(url: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(url);
  } catch {
    return false;
  }
}
