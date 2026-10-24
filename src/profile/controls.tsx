import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Field({
  label,
  value,
  onChange,
  id: suppliedId,
  placeholder,
  warning,
  error,
  autoFocus,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  warning?: string;
  error?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
}) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const [touched, setTouched] = useState(false);
  const message = error || (touched ? warning : "");
  return (
    <div className="profile-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-invalid={Boolean(error)}
        aria-describedby={message ? `${id}-message` : undefined}
        onBlur={() => {
          setTouched(true);
          onBlur?.();
        }}
        onChange={(event) => onChange(event.target.value)}
      />
      {message && (
        <p
          className={error ? "profile-field-error" : "profile-help"}
          id={`${id}-message`}
        >
          {message}
        </p>
      )}
    </div>
  );
}

export function MoreDetails({
  children,
  populated = false,
}: {
  children: ReactNode;
  populated?: boolean;
}) {
  return (
    <details className="profile-more">
      <summary>
        More details{populated && <span> · includes saved information</span>}
      </summary>
      <div className="profile-fields">{children}</div>
    </details>
  );
}

export function OrderButtons({
  name,
  index,
  count,
  onMove,
  onRemove,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="profile-order">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Move ${name} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Move ${name} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}

export function moved<T>(
  items: readonly T[],
  index: number,
  direction: number,
): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return [...items];
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function focusField(id: string) {
  requestAnimationFrame(() => {
    const container = document.getElementById(id);
    const field =
      container?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      container;
    for (
      let parent = field?.parentElement;
      parent;
      parent = parent.parentElement
    )
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    field?.focus();
    field?.scrollIntoView?.({ block: "nearest" });
  });
}

export function Modal({
  title,
  description,
  children,
  onClose,
  focusOnComplete,
  fallbackFocusId,
}: {
  title: string;
  description: string;
  children: ReactNode;
  onClose: () => void;
  focusOnComplete?: () => HTMLElement | null;
  fallbackFocusId?: string;
}) {
  const origin = useRef<HTMLElement | null>(
    document.activeElement as HTMLElement | null,
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="profile-overlay" />
        <Dialog.Content
          className="profile-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (document.querySelector(".profile-dialog")) return;
            const next =
              focusOnComplete?.() ??
              (origin.current?.isConnected
                ? origin.current
                : fallbackFocusId
                  ? document.getElementById(fallbackFocusId)
                  : null);
            if (next?.isConnected) {
              next.focus();
              next.scrollIntoView?.({ block: "nearest" });
            }
          }}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function useNativeClose(request: (leave: () => void) => void) {
  const latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/core").then(async ({ isTauri }) => {
      if (!isTauri() || disposed) return;
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      if (disposed) return;
      const window = getCurrentWindow();
      const stop = await window.onCloseRequested((event) => {
        event.preventDefault();
        latest.current(() => {
          void window.destroy();
        });
      });
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
