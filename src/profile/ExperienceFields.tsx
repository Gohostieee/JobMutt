import type { ExperienceItem } from "@reactive-resume/schema/resume/data";
import BulletEditor from "./BulletEditor";
import {
  Field,
  MoreDetails,
  OrderButtons,
  moved,
  focusField,
} from "./controls";
import { DateFields, LinkFields } from "./ContentFields";
import { Button } from "@/components/ui/button";
import { hasContent } from "./sections";
import type { ProfileProblem } from "./ProfileForm";

export default function ExperienceFields({
  item,
  onChange,
  autoFocus = false,
  confirm,
  problem,
}: {
  item: ExperienceItem;
  onChange: (next: ExperienceItem) => void;
  autoFocus?: boolean;
  confirm: (title: string, action: () => void) => void;
  problem: ProfileProblem | null;
}) {
  const context =
    [item.position, item.company].filter(Boolean).join(" at ") ||
    "new experience";
  return (
    <>
      <div className="profile-fields">
        <Field
          label="Company"
          autoFocus={autoFocus}
          value={item.company}
          onChange={(company) => onChange({ ...item, company })}
        />
        <Field
          label="Job title"
          value={item.position}
          onChange={(position) => onChange({ ...item, position })}
        />
      </div>
      <DateFields
        submitted={problem?.fieldId.startsWith(item.id + "-dates")}
        id={item.id + "-dates"}
        value={item.dates}
        onChange={(dates) => onChange({ ...item, dates })}
      />
      <MoreDetails
        populated={Boolean(
          item.location || item.website.url || item.website.label,
        )}
      >
        <Field
          label="Location"
          value={item.location}
          onChange={(location) => onChange({ ...item, location })}
        />
        <LinkFields
          value={item.website}
          onChange={(website) =>
            onChange({ ...item, website: { ...item.website, ...website } })
          }
        />
      </MoreDetails>
      {item.roles.length > 0 && (
        <p className="profile-help">
          These bullets describe shared work at this company. Each role below
          has its own bullets.
        </p>
      )}
      <BulletEditor
        error={
          problem?.fieldId === item.id + "-bullets"
            ? problem.message
            : undefined
        }
        bullets={item.bullets}
        onChange={(bullets) => onChange({ ...item, bullets })}
        id={item.id + "-bullets"}
        context={context}
      />
      {item.roles.map((role, index) => (
        <fieldset
          className="profile-role"
          key={role.id}
          aria-label={
            "Role " + (index + 1) + " at " + (item.company || "this company")
          }
        >
          <div className="profile-entry-heading">
            <h4>{role.position || "Additional role"}</h4>
            <OrderButtons
              name={
                "role " +
                (index + 1) +
                " at " +
                (item.company || "this company")
              }
              index={index}
              count={item.roles.length}
              onMove={(direction) => {
                onChange({
                  ...item,
                  roles: moved(item.roles, index, direction),
                });
                focusField(role.id + "-title");
              }}
              onRemove={() => {
                const remove = () => {
                  onChange({
                    ...item,
                    roles: item.roles.filter((entry) => entry.id !== role.id),
                  });
                  focusField(item.id + "-add-role");
                };
                if (hasContent(role)) confirm("Remove this role?", remove);
                else remove();
              }}
            />
          </div>
          <Field
            id={role.id + "-title"}
            label="Role title"
            value={role.position}
            onChange={(position) =>
              onChange({
                ...item,
                roles: item.roles.map((entry) =>
                  entry.id === role.id ? { ...entry, position } : entry,
                ),
              })
            }
          />
          <DateFields
            submitted={problem?.fieldId.startsWith(role.id + "-dates")}
            id={role.id + "-dates"}
            value={role.dates}
            onChange={(dates) =>
              onChange({
                ...item,
                roles: item.roles.map((entry) =>
                  entry.id === role.id ? { ...entry, dates } : entry,
                ),
              })
            }
          />
          <BulletEditor
            error={
              problem?.fieldId === role.id + "-bullets"
                ? problem.message
                : undefined
            }
            id={role.id + "-bullets"}
            context={
              (role.position || "Additional role") +
              " at " +
              (item.company || "this company")
            }
            bullets={role.bullets}
            onChange={(bullets) =>
              onChange({
                ...item,
                roles: item.roles.map((entry) =>
                  entry.id === role.id ? { ...entry, bullets } : entry,
                ),
              })
            }
          />
        </fieldset>
      ))}
      <Button
        id={item.id + "-add-role"}
        type="button"
        variant="ghost"
        onClick={() => {
          const id = crypto.randomUUID();
          onChange({
            ...item,
            roles: [
              ...item.roles,
              {
                id,
                position: "",
                period: "",
                dates: { start: null, end: null, present: false },
                bullets: [],
              },
            ],
          });
          focusField(id + "-title");
        }}
      >
        Add another role at this company
      </Button>
    </>
  );
}
