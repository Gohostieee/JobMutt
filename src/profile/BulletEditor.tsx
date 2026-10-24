import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { focusField, Modal, moved, OrderButtons } from "./controls";

export default function BulletEditor({
  bullets,
  onChange,
  context,
  id,
  error,
}: {
  bullets: string[];
  onChange: (bullets: string[]) => void;
  context: string;
  id: string;
  error?: string;
}) {
  // Keys belong to the editing session; the published contract stays string[].
  const keys = useRef<string[]>(bullets.map(() => crypto.randomUUID()));
  const previous = useRef(bullets);
  // Saving omits blank placeholders. Keep each surviving row's identity.
  if (
    keys.current.length !== bullets.length &&
    JSON.stringify(
      previous.current.map((text) => text.trim()).filter(Boolean),
    ) === JSON.stringify(bullets)
  ) {
    keys.current = keys.current.filter((_, index) =>
      previous.current[index]?.trim(),
    );
  }
  while (keys.current.length < bullets.length)
    keys.current.push(crypto.randomUUID());
  keys.current.length = bullets.length;
  previous.current = bullets;
  const [focusKey, setFocusKey] = useState("");
  const [removed, setRemoved] = useState<{
    text: string;
    key: string;
    index: number;
  } | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const pasted = (paste ?? "")
    .split(/\r?\n/)
    .map((line) =>
      line.replace(/^\s*(?:[•●▪◦]\s*|[-*]\s+|\d+[.)]\s*)/, "").trim(),
    )
    .filter(Boolean);
  const invalidIndex = error
    ? bullets.findIndex((text) => /[\r\n]|<\/?[a-z][^>]*>/i.test(text))
    : -1;
  function add(after = bullets.length - 1) {
    const key = crypto.randomUUID();
    keys.current.splice(after + 1, 0, key);
    setFocusKey(key);
    const next = [...bullets];
    next.splice(after + 1, 0, "");
    onChange(next);
  }
  return (
    <div className="profile-bullets" id={id}>
      <h4>Responsibilities and achievements</h4>
      <p className="profile-help">
        One contribution per bullet. Include results and numbers only when you
        know them.
      </p>
      {error && (
        <p id={id + "-error"} className="profile-field-error">
          {error}
        </p>
      )}
      <ol>
        {bullets.map((text, index) => {
          const key = keys.current[index];
          return (
            <li key={key}>
              <span aria-hidden="true" className="profile-bullet-dot">
                •
              </span>
              <div className="profile-field">
                <label className="sr-only" htmlFor={key}>
                  Bullet {index + 1} for {context}
                </label>
                <textarea
                  id={key}
                  aria-invalid={index === invalidIndex}
                  aria-describedby={
                    index === invalidIndex ? id + "-error" : undefined
                  }
                  autoFocus={focusKey === key}
                  rows={2}
                  value={text}
                  placeholder="Describe a responsibility or achievement."
                  onChange={(event) =>
                    onChange(
                      bullets.map((value, i) =>
                        i === index
                          ? event.target.value.replace(/[\r\n]+/g, " ")
                          : value,
                      ),
                    )
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing &&
                      event.keyCode !== 229
                    ) {
                      event.preventDefault();
                      add(index);
                    }
                  }}
                />
              </div>
              <OrderButtons
                name={`bullet ${index + 1} for ${context}`}
                index={index}
                count={bullets.length}
                onMove={(direction) => {
                  keys.current = moved(keys.current, index, direction);
                  onChange(moved(bullets, index, direction));
                  focusField(key);
                }}
                onRemove={() => {
                  setRemoved({ text, key, index });
                  keys.current.splice(index, 1);
                  onChange(bullets.filter((_, i) => i !== index));
                  focusField(
                    keys.current[index] ??
                      keys.current[index - 1] ??
                      `${id}-add`,
                  );
                }}
              />
            </li>
          );
        })}
      </ol>
      <div className="profile-inline-actions">
        <Button
          id={`${id}-add`}
          type="button"
          variant="outline"
          onClick={() => add()}
        >
          <Plus />
          Add bullet
        </Button>
        <Button type="button" variant="ghost" onClick={() => setPaste("")}>
          Paste bullets
        </Button>
      </div>
      {removed && (
        <div className="profile-undo" role="status">
          Bullet removed.
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              const index = Math.min(removed.index, bullets.length);
              const next = [...bullets];
              next.splice(index, 0, removed.text);
              keys.current.splice(index, 0, removed.key);
              setFocusKey(removed.key);
              onChange(next);
              setRemoved(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}
      {paste !== null && (
        <Modal
          title="Paste bullets"
          description="Each nonempty line becomes a separate bullet. Your wording and repeated lines are preserved."
          onClose={() => setPaste(null)}
        >
          <label className="profile-field">
            List to add
            <textarea
              autoFocus
              rows={5}
              value={paste}
              onChange={(event) => setPaste(event.target.value)}
            />
          </label>
          <p className="profile-help">Preview · {pasted.length} bullets</p>
          <ul className="profile-paste-preview">
            {pasted.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPaste(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!pasted.length}
              onClick={() => {
                keys.current.push(...pasted.map(() => crypto.randomUUID()));
                onChange([...bullets, ...pasted]);
                setPaste(null);
                focusField(`${id}-add`);
              }}
            >
              Add {pasted.length} bullets
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
