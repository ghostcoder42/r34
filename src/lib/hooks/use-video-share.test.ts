import { renderHook, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';
import { showMessage } from 'react-native-flash-message';

import { SHARE_COPY_LINK, SHARE_TO_APPS, useVideoShare } from './use-video-share';

jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn() }));

const video = { id: '123', slug: 'my-video', title: 'My Video' };
const PAGE_URL = 'https://rule34video.com/video/123/my-video/';

const setPlatform = (os: 'android' | 'ios') =>
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true, writable: true });

beforeEach(() => {
  jest.clearAllMocks();
  setPlatform('ios');
  jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: 'dismissedAction', activityType: undefined });
  (Clipboard.setStringAsync as jest.Mock).mockResolvedValue(true);
});

describe('useVideoShare — menu entries', () => {
  it('lists "Share to apps…" and "Copy link"', async () => {
    const { result } = await renderHook(() => useVideoShare(video));

    expect(result.current.title).toBe('Share');
    expect(result.current.actions.map((a) => [a.id, a.title])).toEqual([
      [SHARE_TO_APPS, 'Share to apps…'],
      [SHARE_COPY_LINK, 'Copy link'],
    ]);
  });

  it("leaves ids of other menu entries to the caller (tile's own actions)", async () => {
    const { result } = await renderHook(() => useVideoShare(video));

    expect(result.current.runAction('favorite')).toBe(false);
    expect(Share.share).not.toHaveBeenCalled();
    expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
  });
});

describe('useVideoShare — share to apps', () => {
  it('hands the page link to the system share sheet', async () => {
    const { result } = await renderHook(() => useVideoShare(video));

    expect(result.current.runAction(SHARE_TO_APPS)).toBe(true);

    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith({ url: PAGE_URL }, { subject: 'My Video' })
    );
  });

  it('passes the link as text on Android, whose share module drops `url`', async () => {
    setPlatform('android');
    const { result } = await renderHook(() => useVideoShare(video));

    result.current.runAction(SHARE_TO_APPS);

    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith({ message: PAGE_URL, title: 'My Video' })
    );
  });

  it('toasts when the share sheet fails to open', async () => {
    (Share.share as jest.Mock).mockRejectedValue(new Error('no activity'));
    const { result } = await renderHook(() => useVideoShare(video));

    result.current.runAction(SHARE_TO_APPS);

    await waitFor(() =>
      expect(showMessage).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Couldn't share", type: 'danger' })
      )
    );
  });

  it('stays silent when the sheet is merely dismissed', async () => {
    const { result } = await renderHook(() => useVideoShare(video));

    result.current.runAction(SHARE_TO_APPS);

    await waitFor(() => expect(Share.share).toHaveBeenCalled());
    expect(showMessage).not.toHaveBeenCalled();
  });
});

describe('useVideoShare — copy link', () => {
  it('copies the page link to the clipboard and confirms', async () => {
    const { result } = await renderHook(() => useVideoShare(video));

    expect(result.current.runAction(SHARE_COPY_LINK)).toBe(true);

    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith(PAGE_URL));
    expect(showMessage).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Link copied', type: 'success' })
    );
  });

  it('toasts a refusal from the clipboard', async () => {
    (Clipboard.setStringAsync as jest.Mock).mockResolvedValue(false);
    const { result } = await renderHook(() => useVideoShare(video));

    result.current.runAction(SHARE_COPY_LINK);

    await waitFor(() =>
      expect(showMessage).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Couldn't copy the link", type: 'danger' })
      )
    );
  });

  it('toasts when the clipboard throws', async () => {
    (Clipboard.setStringAsync as jest.Mock).mockRejectedValue(new Error('denied'));
    const { result } = await renderHook(() => useVideoShare(video));

    result.current.runAction(SHARE_COPY_LINK);

    await waitFor(() =>
      expect(showMessage).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Couldn't copy the link", type: 'danger' })
      )
    );
  });
});
