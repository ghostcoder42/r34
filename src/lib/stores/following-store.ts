import { create } from 'zustand';

import { getItem, setItem } from '@/lib/storage';

// Named when only uploaders could be followed; kept so the follows saved by
// older builds are still found.
const FOLLOWING_KEY = 'following_authors';

/** Who is followed: an uploader (site member) or an artist (site model). */
export type FollowedKind = 'author' | 'artist';

export type Followed = {
  kind: FollowedKind;
  name: string;
  slug: string;
  followedAt: number;
};

/** As stored: entries saved before artists could be followed carry no kind. */
type StoredFollowed = Omit<Followed, 'kind'> & { kind?: FollowedKind };

type FollowingStore = {
  following: Followed[];
  follow: (name: string, slug: string, kind?: FollowedKind) => void;
  unfollow: (slug: string, kind?: FollowedKind) => void;
  isFollowing: (slug: string, kind?: FollowedKind) => boolean;
};

const isSame = (entry: Followed, slug: string, kind: FollowedKind): boolean =>
  entry.slug === slug && entry.kind === kind;

/** Entries without a kind predate artist follows, so they are uploaders. */
function loadFollowing(): Followed[] {
  return (getItem<StoredFollowed[]>(FOLLOWING_KEY) ?? []).map((entry) => ({
    ...entry,
    kind: entry.kind ?? 'author',
  }));
}

export const useFollowingStore = create<FollowingStore>((set, get) => ({
  following: loadFollowing(),

  // kind defaults to an uploader, so the callers that predate artist follows
  // need not pass it.
  follow: (name: string, slug: string, kind: FollowedKind = 'author') => {
    const { following } = get();
    if (following.some((entry) => isSame(entry, slug, kind))) return;
    const updated = [{ kind, name, slug, followedAt: Date.now() }, ...following];
    setItem(FOLLOWING_KEY, updated);
    set({ following: updated });
  },

  unfollow: (slug: string, kind: FollowedKind = 'author') => {
    const updated = get().following.filter((entry) => !isSame(entry, slug, kind));
    setItem(FOLLOWING_KEY, updated);
    set({ following: updated });
  },

  isFollowing: (slug: string, kind: FollowedKind = 'author') => {
    return get().following.some((entry) => isSame(entry, slug, kind));
  },
}));
