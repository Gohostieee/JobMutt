import { useEffect, useEffectEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface WorkspaceChange {
  domain: "profiles" | "resumes" | "jobs";
}

/** Optional refresh signal; repository comparisons still protect drafts from stale saves. */
export function useWorkspaceChanges(onChange: (change: WorkspaceChange) => void) {
  const handle = useEffectEvent(onChange);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    void listen<WorkspaceChange>("jobmutt://workspace-changed", (event) => {
      if (!disposed) handle(event.payload);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(() => {
      // Refresh is optional; a save still checks the authoritative native snapshot.
    });
    return () => { disposed = true; unlisten?.(); };
  }, []);
}
