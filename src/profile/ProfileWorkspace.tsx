import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, LoaderCircle, PawPrint, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceChanges } from "@/lib/workspace-events";
import { readableError } from "@/resume/repository";
import {
  createProfile,
  prepareProfile,
  sameProfile,
  profileName,
  type ProfileCollection,
  type ProfileRecord,
} from "./model";
import type { ProfileRepository } from "./repository";
import ProfileForm, { type ProfileProblem } from "./ProfileForm";
import { dateError } from "./ContentFields";
import { getSection, visibleSections, type Item } from "./sections";
import { Field, Modal, useNativeClose } from "./controls";
import type { ResumeDates } from "@reactive-resume/schema/resume/dates";
import "./profile.css";

function firstProblem(profile: ProfileRecord): ProfileProblem | null {
  for (const sectionId of visibleSections(profile)) {
    const found = getSection(profile.data, sectionId);
    if (!found) continue;
    for (const item of found.section.items as Item[]) {
      for (const entry of [item, ...((item.roles ?? []) as Item[])]) {
        const dates = entry.dates as ResumeDates | undefined;
        if (dates && dates.raw === undefined) {
          for (const field of ["start", "end"] as const) {
            const message = dateError(dates[field]);
            if (message)
              return {
                sectionId,
                itemId: item.id,
                fieldId: entry.id + "-dates-" + field,
                message,
              };
          }
        }
        if (
          Array.isArray(entry.bullets) &&
          entry.bullets.some(
            (text) =>
              typeof text !== "string" || /[\r\n]|<\/?[a-z][^>]*>/i.test(text),
          )
        ) {
          return {
            sectionId,
            itemId: item.id,
            fieldId: entry.id + "-bullets",
            message:
              "Use plain text in each bullet, without HTML or line breaks.",
          };
        }
      }
    }
  }
  return null;
}

export default function ProfileWorkspace({
  repository,
  onLeave,
  registerLeaveGuard,
  backLabel = "My resumes",
}: {
  repository: ProfileRepository;
  onLeave: () => void;
  registerLeaveGuard?: (guard: ((action: () => void) => void) | null) => void;
  backLabel?: string;
}) {
  const [saved, setSaved] = useState<ProfileRecord | null>(null);
  const [draft, setDraft] = useState<ProfileRecord | null>(null);
  const [initial, setInitial] = useState<ProfileRecord | null>(null);
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [profileBusy, setProfileBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [problem, setProblem] = useState<ProfileProblem | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "leave"; action: () => void; switching: boolean }
    | { kind: "discard" | "reload" }
    | null
  >(null);
  const request = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const candidate = useRef<{
    source: ProfileRecord;
    record: ProfileRecord;
  } | null>(null);
  const alive = useRef(true);
  const dirty = Boolean(draft && !sameProfile(draft, saved ?? initial));
  const showCollection = useCallback((collection: ProfileCollection) => {
    const record = collection.profiles.find(
      (profile) => profile.id === collection.activeProfileId,
    ) ?? null;
    const value = record ?? createProfile();
    setProfiles(collection.profiles);
    setSaved(record);
    setDraft(value);
    setInitial(value);
    setEpoch((value) => value + 1);
    setProblem(null);
    candidate.current = null;
  }, []);
  const load = useCallback(async () => {
    const token = ++request.current;
    setLoading(true);
    setError("");
    try {
      const collection = await repository.list();
      if (!alive.current || token !== request.current) return;
      showCollection(collection);
    } catch (cause) {
      if (alive.current && token === request.current)
        setError(readableError(cause, "Your Profile could not be loaded."));
    } finally {
      if (alive.current && token === request.current) setLoading(false);
    }
  }, [repository, showCollection]);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      request.current++;
    };
  }, [load]);
  useWorkspaceChanges(({ domain }) => {
    if (domain !== "profiles") return;
    if (dirty || saving || photoBusy || profileBusy) {
      setError("This Profile changed elsewhere. Reload the saved Profile before saving your draft.");
    } else {
      void load();
    }
  });
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty || saving || photoBusy || profileBusy) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, saving, photoBusy, profileBusy]);

  function change(recipe: (current: ProfileRecord) => ProfileRecord) {
    setDraft((current) => (current ? recipe(current) : current));
    setProblem(null);
    setError("");
  }
  function save(): Promise<boolean> {
    if (pending.current) return pending.current;
    if (!draft || photoBusy || profileBusy) return Promise.resolve(false);
    if (
      draft.name !== undefined &&
      (!draft.name.trim() || draft.name.trim().length > 100)
    ) {
      setError("Use a profile name between 1 and 100 characters.");
      document.getElementById("profile-label")?.focus();
      return Promise.resolve(false);
    }
    const issue = firstProblem(draft);
    if (issue) {
      setProblem(issue);
      return Promise.resolve(false);
    }
    setSaving(true);
    setError("");
    const run = async () => {
      try {
        if (!candidate.current || !sameProfile(candidate.current.source, draft))
          candidate.current = { source: draft, record: prepareProfile(draft) };
        const record = await repository.save(candidate.current.record, saved);
        if (alive.current) {
          setSaved(record);
          setDraft(record);
          setProfiles((profiles) =>
            profiles.some((profile) => profile.id === record.id)
              ? profiles.map((profile) => profile.id === record.id ? record : profile)
              : [...profiles, record],
          );
          setProblem(null);
          candidate.current = null;
        }
        return true;
      } catch (cause) {
        if (alive.current)
          setError(
            readableError(
              cause,
              "Your changes could not be saved. Your draft has been kept.",
            ),
          );
        return false;
      } finally {
        pending.current = null;
        if (alive.current) setSaving(false);
      }
    };
    pending.current = Promise.resolve().then(run);
    return pending.current;
  }
  function requestLeave(action: () => void, switching = false) {
    if (profileBusy) return;
    if (photoBusy) {
      setError("Wait for the photograph to finish loading before leaving.");
      return;
    }
    if (pending.current) {
      void pending.current.then((saved) => {
        if (saved) action();
      });
      return;
    }
    if (dirty) setDialog({ kind: "leave", action, switching });
    else action();
  }
  useNativeClose(requestLeave);
  useEffect(() => {
    registerLeaveGuard?.(requestLeave);
    return () => registerLeaveGuard?.(null);
  });
  function discard() {
    setDraft(structuredClone(saved ?? initial));
    candidate.current = null;
    setProblem(null);
    setError("");
    setEpoch((value) => value + 1);
  }

  async function switchProfile(id: string) {
    setProfileBusy(true);
    setError("");
    try {
      const collection = await repository.activate(id);
      if (alive.current) showCollection(collection);
    } catch (cause) {
      if (alive.current)
        setError(readableError(cause, "The Profile could not be switched. Your draft has been kept."));
    } finally {
      if (alive.current) setProfileBusy(false);
    }
  }

  async function addProfile(record: ProfileRecord) {
    setProfileBusy(true);
    try {
      const collection = await repository.create(record);
      if (alive.current) {
        showCollection(collection);
        setCreating(false);
        setError("");
      }
    } finally {
      if (alive.current) setProfileBusy(false);
    }
  }

  return (
    <div className="app-shell profile-workspace">
      <header className="profile-header">
        <button
          className="profile-home"
          aria-label={backLabel}
          onClick={() => requestLeave(onLeave)}
        >
          <ArrowLeft size={18} />
          <PawPrint size={21} />
          <span>
            JobMutt<span className="brand-dot">.</span>
          </span>
        </button>
        <span className="profile-storage">
          {isTauri()
            ? "On this device"
            : "Browser preview · separate Profile"}
        </span>
        <span className="profile-current">Profile</span>
      </header>
      <main className="profile-main" aria-label="Profile workspace">
        <div className="profile-page-heading">
          <p className="eyebrow">YOUR CAREER, IN ONE PLACE</p>
          <h1>Profile</h1>
          <p>
            Keep separate career profiles and switch between them here.
          </p>
        </div>
        {loading ? (
          <div className="profile-state" role="status">
            <LoaderCircle className="animate-spin" />
            Loading Profile…
          </div>
        ) : !draft ? (
          <div className="profile-state" role="alert">
            <h2>Profile couldn't be loaded</h2>
            <p>{error}</p>
            <Button onClick={() => void load()}>Retry loading Profile</Button>
            <Button variant="ghost" onClick={onLeave}>
              Back to my resumes
            </Button>
          </div>
        ) : (
          <>
            <div className="profile-switcher" aria-busy={profileBusy}>
              <div className="profile-switcher-field">
                <label htmlFor="active-profile">Current profile</label>
                <select
                  id="active-profile"
                  value={draft.id}
                  disabled={saving || photoBusy || profileBusy}
                  onChange={(event) => {
                    const id = event.target.value;
                  if (id !== draft.id)
                    requestLeave(() => void switchProfile(id), true);
                  }}
                >
                {!saved && (
                  <option value={draft.id}>{profileName(initial ?? draft)}</option>
                )}
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profileName(profile)}
                  </option>
                ))}
                </select>
              </div>
            <Button
              type="button"
              variant="outline"
              disabled={saving || photoBusy || profileBusy}
              onClick={() => requestLeave(() => setCreating(true), true)}
            >
                <Plus size={16} /> New profile
              </Button>
            {profileBusy && (
              <span className="profile-help" role="status">Updating profiles…</span>
            )}
            </div>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              {error && (
                <div className="profile-error" role="alert">
                  <p>{error}</p>
                  {/changed elsewhere/i.test(error) ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDialog({ kind: "reload" })}
                    >
                      Reload saved Profile
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={saving || photoBusy}
                      onClick={() => void save()}
                    >
                      Retry save
                    </Button>
                  )}
                </div>
              )}
              <fieldset
                className="profile-form-fields"
                disabled={saving || photoBusy || profileBusy}
                inert={saving || photoBusy || profileBusy}
              >
                <div className="profile-label-field">
                <Field
                  id="profile-label"
                  label="Profile name"
                    value={draft.name ?? profileName(draft)}
                    onChange={(name) => change((current) => ({ ...current, name }))}
                  />
                <p className="profile-help">
                  A label to help you find this profile, such as “Engineering” or “Design”.
                </p>
                </div>
                <ProfileForm
                  key={epoch}
                  profile={draft}
                  onChange={change}
                  problem={problem}
                  onPhotoBusy={setPhotoBusy}
                />
              </fieldset>
              <footer className="profile-savebar">
                <div role="status" aria-live="polite">
                  {photoBusy
                    ? "Loading photograph…"
                    : saving
                      ? "Saving…"
                      : dirty
                        ? "Unsaved changes"
                        : saved
                          ? isTauri()
                            ? "Saved on this device"
                            : "Saved in this browser"
                          : "Start with your personal details"}
                </div>
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!dirty || saving || photoBusy || profileBusy}
                    onClick={() => setDialog({ kind: "discard" })}
                  >
                    Discard changes
                  </Button>
                  <Button
                    type="submit"
                    className="primary-action"
                    disabled={!dirty || saving || photoBusy || profileBusy}
                  >
                    {saving && <LoaderCircle className="animate-spin" />}Save
                    profile
                  </Button>
                </div>
              </footer>
            </form>
          </>
        )}
      </main>
      {dialog && (
        <Modal
          title={
            dialog.kind === "leave"
              ? dialog.switching
                ? "Save before switching profiles?"
                : "Save your Profile before leaving?"
              : dialog.kind === "reload"
                ? "Reload the saved Profile?"
                : "Discard your changes?"
          }
          description={
            dialog.kind === "reload"
              ? "Your draft will be replaced by the latest saved Profile. The saved version will not be overwritten."
              : "Your Profile has unsaved changes."
          }
          onClose={() => setDialog(null)}
        >
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setDialog(null)}
            >
              Keep editing
            </Button>
            {dialog.kind === "leave" ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    dialog.action();
                    setDialog(null);
                  }}
                >
                  {dialog.switching ? "Discard and switch" : "Discard and leave"}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const action = dialog.action;
                    setDialog(null);
                    void save().then((saved) => {
                      if (saved) action();
                    });
                  }}
                >
                  {dialog.switching ? "Save and switch" : "Save and leave"}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  if (dialog.kind === "reload") void load();
                  else discard();
                  setDialog(null);
                }}
              >
                {dialog.kind === "reload"
                  ? "Reload and discard draft"
                  : "Discard changes"}
              </Button>
            )}
          </div>
        </Modal>
      )}
      {creating && (
        <NewProfileDialog
          busy={profileBusy}
          onClose={() => setCreating(false)}
          onCreate={addProfile}
        />
      )}
    </div>
  );
}

function NewProfileDialog({
  busy,
  onClose,
  onCreate,
}: {
  busy: boolean;
  onClose: () => void;
  onCreate: (record: ProfileRecord) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const candidate = useRef<ProfileRecord | null>(null);
  const pending = useRef(false);
  return (
    <Modal
      title="New profile"
      description="Start with blank career details. Give this profile a name so you can switch back to it."
      onClose={() => { if (!pending.current) onClose(); }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending.current) return;
          const label = name.trim();
          if (!label || label.length > 100) {
            setError("Use a profile name between 1 and 100 characters.");
            return;
          }
          if (candidate.current?.name !== label)
            candidate.current = createProfile(label);
          pending.current = true;
          setError("");
          void onCreate(candidate.current)
            .catch((cause) => {
              setError(readableError(cause, "The Profile could not be created. Try again."));
            })
            .finally(() => { pending.current = false; });
        }}
      >
        <fieldset disabled={busy}>
          <Field label="Profile name" value={name} onChange={setName} autoFocus />
        </fieldset>
        {error && <p className="profile-field-error" role="alert">{error}</p>}
        <div className="profile-dialog-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" />}Create profile
          </Button>
        </div>
      </form>
    </Modal>
  );
}
