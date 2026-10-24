import { useId, useState } from "react";
import type { ResumeDates } from "@reactive-resume/schema/resume/dates";
import type { Website } from "@reactive-resume/schema/resume/data";
import { Button } from "@/components/ui/button";
import { Field, focusField, moved, OrderButtons } from "./controls";

export function urlWarning(value: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol)) return "";
  } catch {
    /* Guidance, not a save blocker. */
  }
  return "Include a complete http:// or https:// address.";
}

export function LinkFields({
  value,
  onChange,
  prefix = "",
}: {
  value: Website;
  onChange: (value: Website) => void;
  prefix?: string;
}) {
  return (
    <>
      <Field
        label={prefix ? prefix + " URL" : "URL"}
        value={value.url}
        placeholder="https://"
        warning={urlWarning(value.url)}
        onChange={(url) => onChange({ ...value, url })}
      />
      <Field
        label={prefix ? prefix + " label" : "Link label"}
        value={value.label}
        placeholder="Optional display text"
        onChange={(label) => onChange({ ...value, label })}
      />
    </>
  );
}

export function dateError(value: string | null) {
  return value && !/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(value)
    ? "Use a year (2024) or a year and month (2024-06)."
    : "";
}

export function DateFields({
  value,
  onChange,
  single = false,
  id,
  submitted = false,
}: {
  value?: ResumeDates;
  onChange: (value: ResumeDates) => void;
  single?: boolean;
  id: string;
  submitted?: boolean;
}) {
  const dates = value ?? { start: null, end: null, present: false };
  const [touched, setTouched] = useState(false);
  const [original, setOriginal] = useState(dates.raw !== undefined);
  const chronology =
    dates.start &&
    dates.end &&
    dates.start.length === dates.end.length &&
    dates.start > dates.end;
  function structured(change: Partial<ResumeDates>) {
    const next = { ...dates, ...change };
    delete next.raw;
    onChange(next);
  }
  return (
    <div className="profile-dates">
      {original ? (
        <Field
          label="Original date text"
          id={id + "-raw"}
          value={dates.raw ?? ""}
          placeholder="For example, Summer 2024"
          onChange={(raw) => onChange({ ...dates, raw })}
        />
      ) : (
        <div className="profile-fields">
          <Field
            id={id + "-start"}
            label={single ? "Date" : "Start date"}
            value={dates.start ?? ""}
            placeholder="YYYY or YYYY-MM"
            error={touched || submitted ? dateError(dates.start) : ""}
            onBlur={() => setTouched(true)}
            onChange={(start) => structured({ start: start || null })}
          />
          {!single && !dates.present && (
            <Field
              id={id + "-end"}
              label="End date"
              value={dates.end ?? ""}
              placeholder="YYYY or YYYY-MM"
              error={touched || submitted ? dateError(dates.end) : ""}
              onBlur={() => setTouched(true)}
              onChange={(end) => structured({ end: end || null })}
            />
          )}
        </div>
      )}
      {!single && !original && (
        <label className="profile-check">
          <input
            type="checkbox"
            checked={dates.present}
            onChange={(event) =>
              structured({ present: event.target.checked, end: null })
            }
          />
          Currently ongoing
        </label>
      )}
      <label className="profile-check">
        <input
          type="checkbox"
          checked={original}
          onChange={(event) => {
            setOriginal(event.target.checked);
            if (event.target.checked)
              onChange({
                start: null,
                end: null,
                present: false,
                raw: dates.raw ?? "",
              });
            else structured({});
          }}
        />
        Use original date text
      </label>
      {!original && chronology && (
        <p className="profile-help">
          The end date is earlier than the start date. Check that this is
          intentional.
        </p>
      )}
    </div>
  );
}

export function Keywords({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const id = useId();
  function add() {
    onChange([...value, ""]);
    focusField(id + "-" + value.length);
  }
  return (
    <div className="profile-keywords">
      <h4>Keywords</h4>
      <ul>
        {value.map((keyword, index) => (
          <li key={index}>
            <input
              id={id + "-" + index}
              aria-label={"Keyword " + (index + 1)}
              value={keyword}
              onChange={(event) =>
                onChange(
                  value.map((entry, i) =>
                    i === index ? event.target.value : entry,
                  ),
                )
              }
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  add();
                }
              }}
            />
            <OrderButtons
              name={"keyword " + (index + 1)}
              index={index}
              count={value.length}
              onMove={(direction) => {
                onChange(moved(value, index, direction));
                focusField(id + "-" + (index + direction));
              }}
              onRemove={() => {
                onChange(value.filter((_, i) => i !== index));
                focusField(
                  value.length > 1
                    ? id + "-" + Math.max(0, index - 1)
                    : id + "-add",
                );
              }}
            />
          </li>
        ))}
      </ul>
      <Button id={id + "-add"} type="button" variant="outline" onClick={add}>
        Add keyword
      </Button>
    </div>
  );
}
