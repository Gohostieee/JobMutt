import { invoke, isTauri } from "@tauri-apps/api/core";
import { readProfile, sameProfile, type ProfileRecord } from "./model";

export interface ProfileRepository {
  load(): Promise<ProfileRecord | null>;
  save(
    candidate: ProfileRecord,
    previous: ProfileRecord | null,
  ): Promise<ProfileRecord>;
}

export const profileStorageKey = "jobmutt.preview.profile.v1";

export function createBrowserProfileRepository(
  storage: Storage = localStorage,
): ProfileRepository {
  const load = async () => {
    const raw = storage.getItem(profileStorageKey);
    if (raw === null) return null;
    try {
      return readProfile(JSON.parse(raw));
    } catch {
      throw new Error(
        "This Profile is unreadable or uses an unsupported version. The saved data has been left intact.",
      );
    }
  };
  return {
    load,
    async save(candidate, previous) {
      const record = readProfile(candidate);
      if (!navigator.locks)
        throw new Error(
          "This browser cannot safely save your Profile. Use the desktop app or open the preview in a current desktop browser.",
        );
      // Serialize comparison and publication across tabs, not only this JS context.
      return navigator.locks.request(profileStorageKey, () => {
        const raw = storage.getItem(profileStorageKey);
        const existing = raw === null ? null : readProfile(JSON.parse(raw));
        if (sameProfile(existing, record)) return existing!;
        if (!sameProfile(existing, previous))
          throw new Error(
            "This Profile changed elsewhere. Your draft has been kept. Reload the saved Profile before editing again.",
          );
        if (
          previous &&
          (record.id !== previous.id || record.createdAt !== previous.createdAt)
        )
          throw new Error(
            "The Profile identity and creation date cannot change.",
          );
        storage.setItem(profileStorageKey, JSON.stringify(record));
        return record;
      });
    },
  };
}

export function createNativeProfileRepository(): ProfileRepository {
  return {
    async load() {
      const value = await invoke("load_profile");
      return value === null ? null : readProfile(value);
    },
    async save(candidate, previous) {
      return readProfile(
        await invoke("save_profile", {
          candidate: readProfile(candidate),
          previous,
        }),
      );
    },
  };
}

export function createDefaultProfileRepository(): ProfileRepository {
  return isTauri()
    ? createNativeProfileRepository()
    : createBrowserProfileRepository();
}
