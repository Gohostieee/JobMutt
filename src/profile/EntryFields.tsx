import type {
  ExperienceItem,
  Website,
} from "@reactive-resume/schema/resume/data";
import type { ResumeDates } from "@reactive-resume/schema/resume/dates";
import { DateFields, Keywords, LinkFields } from "./ContentFields";
import { Field, MoreDetails } from "./controls";
import ExperienceFields from "./ExperienceFields";
import RichTextField from "./RichTextField";
import { sectionDefinitions, type ContentType, type Item } from "./sections";
import type { ProfileProblem } from "./ProfileForm";

export default function EntryFields({
  type,
  item,
  onChange,
  autoFocus,
  confirm,
  problem,
}: {
  type: ContentType;
  item: Item;
  onChange: (item: Item) => void;
  autoFocus: boolean;
  confirm: (title: string, action: () => void) => void;
  problem: ProfileProblem | null;
}) {
  if (type === "experience")
    return (
      <ExperienceFields
        item={item as unknown as ExperienceItem}
        onChange={(next) => onChange(next as unknown as Item)}
        autoFocus={autoFocus}
        confirm={confirm}
        problem={problem}
      />
    );
  const definition = sectionDefinitions[type];
  const update = (key: string, value: unknown) =>
    onChange({ ...item, [key]: value });
  const optional = definition.fields.filter((field) => field.optional);
  return (
    <>
      <div className="profile-fields">
        {definition.fields
          .filter((field) => !field.optional)
          .map((field, index) => (
            <Field
              key={field.key}
              label={field.label}
              autoFocus={autoFocus && index === 0}
              value={String(item[field.key] ?? "")}
              onChange={(value) => update(field.key, value)}
            />
          ))}
        {type === "profiles" && (
          <LinkFields
            value={item.website as Website}
            onChange={(value) =>
              update("website", { ...(item.website as Website), ...value })
            }
          />
        )}
      </div>
      {definition.dates && (
        <DateFields
          submitted={problem?.fieldId.startsWith(item.id + "-dates")}
          id={item.id + "-dates"}
          value={item.dates as ResumeDates | undefined}
          single={definition.dates === "date"}
          onChange={(value) => update("dates", value)}
        />
      )}
      {(optional.length > 0 ||
        definition.level ||
        (definition.website && type !== "profiles")) && (
        <MoreDetails
          populated={
            optional.some((field) => Boolean(item[field.key])) ||
            Boolean((item.website as Website | undefined)?.url) ||
            Boolean(item.level)
          }
        >
          {optional.map((field) => (
            <Field
              key={field.key}
              label={field.label}
              value={String(item[field.key] ?? "")}
              onChange={(value) => update(field.key, value)}
            />
          ))}
          {definition.website && type !== "profiles" && (
            <LinkFields
              value={item.website as Website}
              onChange={(value) =>
                update("website", { ...(item.website as Website), ...value })
              }
            />
          )}
          {definition.level && (
            <label className="profile-field">
              Numeric level
              <select
                value={Number(item.level)}
                onChange={(event) =>
                  update("level", Number(event.target.value))
                }
              >
                <option value={0}>No numeric indicator</option>
                {[1, 2, 3, 4, 5].map((level) => (
                  <option key={level} value={level}>
                    {level} of 5
                  </option>
                ))}
              </select>
            </label>
          )}
        </MoreDetails>
      )}
      {definition.keywords && (
        <Keywords
          value={item.keywords as string[]}
          onChange={(value) => update("keywords", value)}
        />
      )}
      {definition.rich && (
        <RichTextField
          label={definition.rich}
          value={String(
            item[type === "summary" ? "content" : "description"] ?? "",
          )}
          onChange={(value) =>
            update(type === "summary" ? "content" : "description", value)
          }
        />
      )}
    </>
  );
}
