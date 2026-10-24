import { memo, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Modal } from "./controls";

/** Only the editor's supported formatting is rendered; untouched saved HTML is not rewritten. */
function safeHtml(html: string) {
  const document = new DOMParser().parseFromString(html, "text/html");
  const allowed = new Set([
    "P",
    "DIV",
    "BR",
    "STRONG",
    "B",
    "EM",
    "I",
    "U",
    "UL",
    "OL",
    "LI",
    "A",
    "SPAN",
    "BLOCKQUOTE",
  ]);
  for (const element of [...document.body.querySelectorAll("*")]) {
    if (
      [
        "SCRIPT",
        "STYLE",
        "IFRAME",
        "OBJECT",
        "SVG",
        "MATH",
        "TEMPLATE",
      ].includes(element.tagName)
    ) {
      element.remove();
      continue;
    }
    if (!allowed.has(element.tagName)) {
      element.replaceWith(...element.childNodes);
      continue;
    }
    const href = element.getAttribute("href");
    for (const attribute of [...element.attributes])
      element.removeAttribute(attribute.name);
    if (
      element.tagName === "A" &&
      href &&
      /^(https?:|mailto:|tel:)/i.test(href)
    ) {
      element.setAttribute("href", href);
      element.setAttribute("rel", "noreferrer");
    }
  }
  return document.body.innerHTML;
}

const RichTextField = memo(function RichTextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const [link, setLink] = useState<string | null>(null);
  const range = useRef<Range | null>(null);
  useEffect(() => {
    if (editor.current && document.activeElement !== editor.current)
      editor.current.innerHTML = safeHtml(value);
  }, [value]);
  function command(name: string, argument?: string) {
    editor.current?.focus();
    document.execCommand(name, false, argument);
    if (editor.current) onChange(safeHtml(editor.current.innerHTML));
  }
  return (
    <div className="profile-rich">
      <label id={labelId}>{label}</label>
      <div
        className="profile-rich-toolbar"
        role="group"
        aria-label={label + " formatting"}
      >
        {(
          [
            ["bold", "Bold"],
            ["italic", "Italic"],
            ["insertUnorderedList", "Bullet list"],
            ["insertOrderedList", "Numbered list"],
          ] as const
        ).map(([name, title]) => (
          <Button
            key={name}
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => command(name)}
          >
            {title}
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const selection = window.getSelection();
            range.current =
              selection?.rangeCount &&
              editor.current?.contains(selection.anchorNode)
                ? selection.getRangeAt(0).cloneRange()
                : null;
            setLink("");
          }}
        >
          Link
        </Button>
      </div>
      <div
        ref={editor}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelId}
        contentEditable
        suppressContentEditableWarning
        className="profile-rich-input"
        onInput={() => {
          if (editor.current) onChange(safeHtml(editor.current.innerHTML));
        }}
        onPaste={(event) => {
          event.preventDefault();
          const html = event.clipboardData.getData("text/html");
          if (html) command("insertHTML", safeHtml(html));
          else command("insertText", event.clipboardData.getData("text/plain"));
        }}
      />
      {link !== null && (
        <Modal
          title="Add link"
          description="Select text to turn into a link, or insert the address itself."
          onClose={() => setLink(null)}
        >
          <Field
            label="Link address"
            autoFocus
            value={link}
            onChange={setLink}
            placeholder="https://"
          />
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLink(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!/^https?:\/\/\S+$/i.test(link)}
              onClick={() => {
                const address = link;
                setLink(null);
                requestAnimationFrame(() => {
                  editor.current?.focus();
                  const selection = window.getSelection();
                  if (range.current) {
                    selection?.removeAllRanges();
                    selection?.addRange(range.current);
                  }
                  if (!selection?.toString()) {
                    const anchor = document.createElement("a");
                    anchor.href = address;
                    anchor.textContent = address;
                    command("insertHTML", anchor.outerHTML);
                  } else command("createLink", address);
                });
              }}
            >
              Insert link
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
});
export default RichTextField;
