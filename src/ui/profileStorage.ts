import {
  createDefaultMetaProfile,
  sanitizeMetaProfile,
  type MetaProfile
} from '../core/metaProfile.ts';

export const META_PROFILE_STORAGE_KEY = 'victory_is_law_meta_profile_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    // Accessing localStorage can throw SecurityError in restricted contexts
  }
  return null;
}

export function loadMetaProfile(
  storage: StorageLike | null | undefined = resolveDefaultStorage()
): MetaProfile {
  if (!storage) {
    return createDefaultMetaProfile();
  }
  try {
    const raw = storage.getItem(META_PROFILE_STORAGE_KEY);
    if (!raw) {
      return createDefaultMetaProfile();
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizeMetaProfile(parsed);
  } catch {
    return createDefaultMetaProfile();
  }
}

export function saveMetaProfile(
  profile: MetaProfile,
  storage: StorageLike | null | undefined = resolveDefaultStorage()
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const safe = sanitizeMetaProfile(profile);
    storage.setItem(META_PROFILE_STORAGE_KEY, JSON.stringify(safe));
    return true;
  } catch {
    return false;
  }
}
