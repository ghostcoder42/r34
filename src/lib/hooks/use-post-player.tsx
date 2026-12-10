import { useEvent } from 'expo';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useVideoPlayer } from 'expo-video';
import * as React from 'react';

import { useVideoDownload } from '@/lib/hooks';
import { useVideoAutoplay } from '@/lib/hooks/use-video-autoplay';
import { useVideoFullscreen } from '@/lib/hooks/use-video-fullscreen';
import type { VideoDetail, VideoFormat } from '@/lib/r34/types';
import { baseIdOf, useDownloadedStore } from '@/lib/stores/downloaded-store';

/**
 * Owns everything playback-related on the post screen: quality/format
 * selection (a download wins the player source for as long as it plays), the
 * native player and its autoplay lifecycle, and in-app fullscreen.
 */
export function usePostPlayer(data: VideoDetail | undefined) {
  const [selectedQuality, setSelectedQuality] = React.useState<string>('');
  const [selectedFormat, setSelectedFormat] = React.useState<VideoFormat | null>(null);
  // Set when the user taps a quality pill; after that the selection is theirs.
  const manualPickRef = React.useRef(false);

  // Any downloaded copy of this video (regardless of quality). When present
  // it owns the player source — a download must stay playable offline.
  const downloaded = useDownloadedStore((s) =>
    data ? (s.entries.find((e) => baseIdOf(e.videoId) === data.id) ?? null) : null
  );

  // Memoized: `data` from the offline fallback is rebuilt every render, so
  // the selection effect must depend on stable identities only — a fresh
  // format object per run would loop setState → render → effect forever.
  const downloadedFormat = React.useMemo(
    () =>
      downloaded ? { url: downloaded.uri, quality: downloaded.quality, ext: 'mp4' as const } : null,
    [downloaded]
  );

  // Set once the native player failed on the downloaded copy. A record can
  // outlive its file, and a file can be one nothing can read; the video then
  // plays from the site like one that was never downloaded, until it is
  // downloaded again — which makes a new record, one the failure doesn't
  // belong to. So what is kept is which download failed: its file, and when
  // it was downloaded.
  const [failedDownload, setFailedDownload] = React.useState<string | null>(null);
  const downloadKey = downloaded ? `${downloaded.uri}|${downloaded.downloadedAt}` : null;
  const downloadUnplayable = failedDownload !== null && failedDownload === downloadKey;

  // `formats` (not `data`): the offline fallback rebuilds `data` every
  // render — depending on the object identity would loop
  // setState → render → effect forever; the array identity is stable for
  // network data, and the offline path is driven by downloadedFormat.
  const formats = data?.formats;
  React.useEffect(() => {
    if (manualPickRef.current) return;
    if (downloadedFormat && !downloadUnplayable) {
      setSelectedQuality(downloadedFormat.quality);
      setSelectedFormat(downloadedFormat);
      return;
    }
    // The page's streams, without the download's own address. In place of a
    // download that would not play, its quality is the first choice.
    const streams = formats?.filter((format) => format.url !== downloadedFormat?.url);
    const defaultFormat =
      streams?.find((format) => format.quality === downloadedFormat?.quality) ??
      streams?.find((f) => f.quality === '720p') ??
      streams?.[0] ??
      downloadedFormat;
    if (defaultFormat) {
      setSelectedQuality(defaultFormat.quality);
      setSelectedFormat(defaultFormat);
    }
  }, [downloadedFormat, formats, downloadUnplayable]);

  const download = useVideoDownload({
    videoUrl: selectedFormat?.url || '',
    videoId: data ? `${data.id}_${selectedQuality}` : '',
    videoTitle: data?.title ?? '',
    videoThumbnail: data?.thumbnail ?? '',
    videoSlug: data?.slug ?? '',
    videoUploader: data?.uploader ?? '',
    videoUploaderMemberId: data?.uploaderMemberId ?? '',
    videoDetail: data,
  });

  // The file the record names, not an address built from the settings: nothing
  // is handed to the player before a format is chosen.
  const videoSource = selectedFormat?.url || '';

  const { autoplayEnabled } = useVideoAutoplay();

  // Focus guard: a screen stacked under another one (rapid duplicate pushes,
  // post→tag/author→post chains) — or one whose detail query resolves long
  // after the user backed out — must never start playing. Its blur-time
  // pause() ran before the stream source landed and was a no-op, so a late
  // autoplay would layer audio under the focused screen.
  const isFocusedRef = React.useRef(true);

  // No source at all rather than an empty address: the native player takes
  // "" for a file's name and fails on it.
  const player = useVideoPlayer(videoSource || null, (player) => {
    player.loop = true;
    // Android's native player defaults preservesPitch to false (iOS/web:
    // true), so the long-press 2× boost pitched the audio up with the rate.
    player.preservesPitch = true;
    // Feed the custom control bar's progress updates.
    player.timeUpdateEventInterval = 0.25;
    // Autoplay intent belongs to the player's CONSTRUCTION, not to an effect
    // afterwards: useVideoPlayer recreates the whole native player when the
    // source lands (empty → url), and a play() fired right after that
    // recreation can race the native prepare and be dropped — the video then
    // sits paused forever (reproduced on hanime1's Android 8.1 device).
    if (autoplayEnabled && videoSource && isFocusedRef.current) {
      try {
        player.play();
      } catch {
        // Source not prepared yet — statusChange retry re-asserts autoplay.
      }
    }
  });

  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });
  const { status } = useEvent(player, 'statusChange', {
    status: player.status,
  });

  // The downloaded copy is what the player has been handed now.
  const playsDownload = downloadedFormat != null && selectedFormat?.url === downloadedFormat.url;
  // Only a failure that arrives now counts: an error left over from the
  // source before says nothing about this one.
  const lastStatusRef = React.useRef(status);
  React.useEffect(() => {
    const wasError = lastStatusRef.current === 'error';
    lastStatusRef.current = status;
    if (status === 'error' && !wasError && playsDownload) setFailedDownload(downloadKey);
  }, [status, playsDownload, downloadKey]);

  // Manual pause (while this screen is focused) must win over autoplay
  // retries. A pause that arrives with focus already lost is the blur
  // cleanup, not the user. `hasPlayed` keeps the initial paused state from
  // counting as a user pause.
  const userPausedRef = React.useRef(false);
  const hasPlayedRef = React.useRef(false);
  React.useEffect(() => {
    if (isPlaying) {
      userPausedRef.current = false;
      hasPlayedRef.current = true;
    } else if (hasPlayedRef.current && isFocusedRef.current) {
      userPausedRef.current = true;
    }
  }, [isPlaying]);

  // Start playback when the page opens (and when the source changes, e.g. a
  // quality switch or the download taking over) — unless the user turned
  // autoplay off. Manual pausing is never overridden.
  React.useEffect(() => {
    if (autoplayEnabled && videoSource && isFocusedRef.current) {
      player.play();
    }
  }, [autoplayEnabled, player, videoSource]);

  // Compensation retry: re-assert autoplay once the native player reports
  // readiness — belt and suspenders for prepare-race paths that drop the
  // initial intent (see setup comment).
  React.useEffect(() => {
    if (status !== 'readyToPlay' || !autoplayEnabled || userPausedRef.current) return;
    if (!isFocusedRef.current) return;
    try {
      player.play();
    } catch {
      // Player being released — nothing to do.
    }
  }, [status, autoplayEnabled, player]);

  // The screen stays mounted in the stack after navigating away (e.g. to a
  // tag or another post), so the player keeps playing — and two posts pushed
  // on top of each other would play simultaneously. Pause whenever this
  // screen loses focus and restore the previous state when it regains focus,
  // no matter how deep the navigation stack gets in between.
  const wasPlayingRef = React.useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      isFocusedRef.current = true;
      if (wasPlayingRef.current) {
        player.play();
      }
      return () => {
        isFocusedRef.current = false;
        try {
          wasPlayingRef.current = player.playing;
          player.pause();
        } catch {
          // Player already released (screen unmounting) — nothing to do.
        }
      };
    }, [player])
  );

  // In-app fullscreen: style change only, playback never restarts.
  const [fullscreen, setFullscreen] = React.useState(false);
  const navigation = useNavigation();
  useVideoFullscreen({ fullscreen, navigation, onExitFullscreen: () => setFullscreen(false) });

  const selectFormat = React.useCallback((format: VideoFormat) => {
    manualPickRef.current = true;
    setSelectedQuality(format.quality);
    setSelectedFormat(format);
  }, []);

  return {
    player,
    // 'error' once the stream itself failed to load — the page can then say so.
    status,
    videoSource,
    // The downloaded copy would not play, and the page's stream took its
    // place. With no stream to play it stays the source, and the page says so.
    streamsInsteadOfDownload: downloadUnplayable && !playsDownload,
    fullscreen,
    setFullscreen,
    selectedQuality,
    selectFormat,
    download,
  };
}
