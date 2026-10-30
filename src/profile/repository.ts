import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  readProfile,
  readProfileCollection,
  sameProfile,
  type ProfileRecord,
  type ProfileCollection,
} from "./model";

export interface ProfileRepository {
  load(): Promise<ProfileRecord | null>;
  list(): Promise<ProfileCollection>;
  activate(id: string): Promise<ProfileCollection>;
  create(candidate: ProfileRecord): Promise<ProfileCollection>;
  save(
    candidate: ProfileRecord,
    previous: ProfileRecord | null,
  ): Promise<ProfileRecord>;
}

// Keep the legacy key as the lock name so existing preview contexts serialize too.
export const profileStorageKey = "jobmutt.preview.profile.v1";
export const profilesStorageKey = "jobmutt.preview.profiles.v1";

export function createBrowserProfileRepository(
  storage: Storage = localStorage,
): ProfileRepository {
  const list = async (): Promise<ProfileCollection> => {
    try {
      const raw = storage.getItem(profilesStorageKey);
      if (raw !== null) return readProfileCollection(JSON.parse(raw));
      const legacy = storage.getItem(profileStorageKey);
      const profile = legacy === null ? null : readProfile(JSON.parse(legacy));
      return {
        version: 1,
        activeProfileId: profile?.id ?? null,
        profiles: profile ? [profile] : [],
      };
    } catch {
      throw new Error(
        "The saved Profile data is unreadable or uses an unsupported version. The saved data has been left intact.",
      );
    }
  };
  const update = async (change: (collection: ProfileCollection) => void) => {
    if (!navigator.locks)
      throw new Error(
        "This browser cannot safely save your Profile. Use the desktop app or open the preview in a current desktop browser.",
      );
    return navigator.locks.request(profileStorageKey, async () => {
      const collection = await list();
      change(collection);
      const validated = readProfileCollection(collection);
      storage.setItem(profilesStorageKey, JSON.stringify(validated));
      return validated;
    });
  };
  return {
    list,
    async load() {
      const collection = await list();
      return collection.profiles.find(
        (profile) => profile.id === collection.activeProfileId,
      ) ?? null;
    },
    activate: (id) =>
      update((collection) => {
        if (!collection.profiles.some((profile) => profile.id === id))
          throw new Error(
            "This Profile is no longer available. Reload your profiles and try again.",
          );
        collection.activeProfileId = id;
      }),
    async create(candidate) {
      const record = readProfile(candidate);
      return update((collection) => {
        const existing = collection.profiles.find(
          (profile) => profile.id === record.id,
        );
        if (existing) {
          if (sameProfile(existing, record)) return;
          throw new Error("A different Profile already has this identity.");
        }
        collection.profiles.push(record);
        collection.activeProfileId = record.id;
      });
    },
    async save(candidate, previous) {
      const record = readProfile(candidate);
      await update((collection) => {
        if (
          previous &&
          (record.id !== previous.id || record.createdAt !== previous.createdAt)
        )
          throw new Error("The Profile identity and creation date cannot change.");
        const index = collection.profiles.findIndex(
          (profile) => profile.id === record.id,
        );
        const existing = collection.profiles[index] ?? null;
        if (sameProfile(existing, record)) return;
        if (
          !sameProfile(existing, previous) ||
          (!previous && collection.profiles.length > 0)
        )
          throw new Error(
            "This Profile changed elsewhere. Your draft has been kept. Reload the saved Profile before editing again.",
          );
        if (index < 0) {
          collection.profiles.push(record);
          collection.activeProfileId = record.id;
        } else collection.profiles[index] = record;
      });
      return record;
    },
  };
}

export function createNativeProfileRepository(): ProfileRepository {
  return {
    async load() {
      const value = await invoke("load_profile");
      return value === null ? null : readProfile(value);
    },
    async list() {
      return readProfileCollection(await invoke("list_profiles"));
    },
    async activate(id) {
      return readProfileCollection(await invoke("activate_profile", { id }));
    },
    async create(candidate) {
      return readProfileCollection(
        await invoke("create_profile", { candidate: readProfile(candidate) }),
      );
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
  return isTauri() ? createNativeProfileRepository() : createBrowserProfileRepository();
}
