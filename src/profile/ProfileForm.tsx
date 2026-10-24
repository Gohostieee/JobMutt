import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProfileRecord } from "./model";
import {
  createCustomSection,
  getSection,
  hasContent,
  itemSummary,
  newItem,
  sectionDefinitions,
  sectionTitle,
  visibleSections,
  type ContentType,
  type Item,
} from "./sections";
import { Field, focusField, Modal, moved, OrderButtons } from "./controls";
import EntryFields from "./EntryFields";
import PersonalDetails from "./PersonalDetails";
import RichTextField from "./RichTextField";
import { LinkFields } from "./ContentFields";

export type ProfileProblem = {
  sectionId: string;
  itemId?: string;
  fieldId: string;
  message: string;
};
type Change = (recipe: (current: ProfileRecord) => ProfileRecord) => void;
type DialogState =
  | { kind: "add" | "custom" }
  | { kind: "rename"; id: string }
  | { kind: "remove"; title: string; action: () => void }
  | null;

export default function ProfileForm({
  profile,
  onChange,
  problem,
  onPhotoBusy,
}: {
  profile: ProfileRecord;
  onChange: Change;
  problem: ProfileProblem | null;
  onPhotoBusy: (busy: boolean) => void;
}) {
  const [active, setActive] = useState("basics");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    new Set(),
  );
  const [newlyAdded, setNewlyAdded] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [name, setName] = useState("");
  const [customType, setCustomType] = useState<ContentType>("experience");
  const completionFocus = useRef<{ selector: string; kind?: string } | null>(
    null,
  );
  function takeCompletionFocus(kind?: string) {
    if (!completionFocus.current || completionFocus.current.kind !== kind)
      return null;
    const { selector } = completionFocus.current;
    completionFocus.current = null;
    return selector ? document.querySelector<HTMLElement>(selector) : null;
  }
  function finishDialog(selector: string) {
    completionFocus.current = { selector, kind: dialog?.kind };
    setDialog(null);
    if (!dialog) requestAnimationFrame(() => takeCompletionFocus()?.focus());
  }
  const ids = visibleSections(profile);
  const selected =
    active === "basics" || ids.includes(active) ? active : "basics";
  const found = getSection(profile.data, selected);
  const title =
    selected === "basics"
      ? "Personal details"
      : sectionTitle(profile.data, selected);

  useEffect(() => {
    if (!problem) return;
    setActive(problem.sectionId);
    setCollapsedSections((current) => {
      const next = new Set(current);
      next.delete(problem.sectionId);
      return next;
    });
    if (problem.itemId)
      setExpanded((current) => new Set(current).add(problem.itemId!));
    focusField(problem.fieldId);
  }, [problem]);

  function edit(change: (next: ProfileRecord) => void) {
    onChange((current) => {
      const next = structuredClone(current);
      change(next);
      return next;
    });
  }
  function select(id: string) {
    setActive(id);
    setCollapsedSections((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    focusField("profile-section-heading");
  }
  function confirm(title: string, action: () => void) {
    setDialog({ kind: "remove", title, action });
  }
  function addSection(type: ContentType | "notes") {
    let focus = "#profile-section-heading";
    if (!ids.includes(type)) {
      const item =
        type !== "summary" && type !== "notes" ? newItem(type) : null;
      edit((next) => {
        next.sectionOrder = [...ids, type];
        if (item)
          (getSection(next.data, type)!.section.items as Item[]).push(item);
      });
      if (item) {
        setExpanded((current) => new Set(current).add(item.id));
        setNewlyAdded(item.id);
        focus = '[id="' + item.id + '-content"] input';
      } else focus = '#profile-section-content [contenteditable="true"]';
    }
    setActive(type);
    finishDialog(focus);
    setCollapsedSections((current) => {
      const next = new Set(current);
      next.delete(type);
      return next;
    });
  }
  function changeItems(change: (items: Item[]) => Item[]) {
    edit((next) => {
      const section = getSection(next.data, selected)!.section;
      section.items = change(section.items as Item[]) as typeof section.items;
    });
  }
  function removeSection() {
    const remove = () => {
      edit((next) => {
        next.sectionOrder = ids.filter((id) => id !== selected);
        if (selected === "summary") next.data.summary.content = "";
        else if (selected === "notes") next.data.metadata.notes = "";
        else if (selected in next.data.sections)
          getSection(next.data, selected)!.section.items = [];
        else {
          next.data.customSections = next.data.customSections.filter(
            (section) => section.id !== selected,
          );
          for (const page of next.data.metadata.layout.pages) {
            page.main = page.main.filter((id) => id !== selected);
            page.sidebar = page.sidebar.filter((id) => id !== selected);
          }
        }
      });
      setActive("basics");
      focusField("profile-section-heading");
    };
    const populated =
      selected === "summary"
        ? hasContent(profile.data.summary.content)
        : selected === "notes"
          ? hasContent(profile.data.metadata.notes)
          : found?.section.items.some((item) => hasContent(item));
    if (populated) confirm("Remove " + title + " and its entries?", remove);
    else remove();
  }

  return (
    <div className="profile-layout">
      <aside className="profile-navigation">
        <p className="profile-nav-caption">YOUR PROFILE</p>
        <nav aria-label="Profile sections">
          <button
            type="button"
            aria-current={selected === "basics" ? "page" : undefined}
            onClick={() => select("basics")}
          >
            Personal details
          </button>
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={selected === id ? "page" : undefined}
              onClick={() => select(id)}
            >
              <span>{sectionTitle(profile.data, id)}</span>
              {getSection(profile.data, id) && (
                <span className="profile-count">
                  {getSection(profile.data, id)!.section.items.length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <Button
          type="button"
          variant="outline"
          className="profile-add-section"
          id="profile-add-section"
          onClick={() => setDialog({ kind: "add" })}
        >
          <Plus />
          Add section
        </Button>
      </aside>
      <div className="profile-mobile-nav">
        <label htmlFor="profile-section-select">Section</label>
        <select
          id="profile-section-select"
          value={selected}
          onChange={(event) => select(event.target.value)}
        >
          <option value="basics">Personal details</option>
          {ids.map((id) => (
            <option key={id} value={id}>
              {sectionTitle(profile.data, id)}
            </option>
          ))}
        </select>
      </div>
      <section className="profile-section" aria-label={title}>
        <div className="profile-section-heading">
          <div>
            <h2 id="profile-section-heading" tabIndex={-1}>
              {title}
            </h2>
            <p className="profile-help">
              {selected === "basics"
                ? "Start with the essentials. Add more when you need it."
                : selected === "notes"
                  ? "Private notes stay with your Profile and are not printed."
                  : found
                    ? sectionDefinitions[found.type].hint
                    : "A short introduction in your own words."}
            </p>
          </div>
          {selected !== "basics" && (
            <details className="profile-section-menu">
              <summary aria-label={"Manage " + title}>•••</summary>
              <div>
                {selected !== "notes" && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setName(title);
                      setDialog({ kind: "rename", id: selected });
                    }}
                  >
                    Rename section
                  </Button>
                )}
                <OrderButtons
                  name={title + " section"}
                  index={ids.indexOf(selected)}
                  count={ids.length}
                  onMove={(direction) =>
                    edit((next) => {
                      next.sectionOrder = moved(
                        ids,
                        ids.indexOf(selected),
                        direction,
                      );
                    })
                  }
                  onRemove={removeSection}
                />
              </div>
            </details>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          className="profile-collapse-section"
          aria-expanded={!collapsedSections.has(selected)}
          aria-controls="profile-section-content"
          onClick={() =>
            setCollapsedSections((current) => {
              const next = new Set(current);
              if (next.has(selected)) next.delete(selected);
              else next.add(selected);
              return next;
            })
          }
        >
          {collapsedSections.has(selected)
            ? "Expand section"
            : "Collapse section"}
        </Button>
        <div
          id="profile-section-content"
          hidden={collapsedSections.has(selected)}
        >
          {problem?.sectionId === selected && (
            <p role="alert" className="profile-field-error">
              {problem.message}
            </p>
          )}
          {selected === "basics" ? (
            <>
              <PersonalDetails
                data={profile.data}
                onChange={(data) =>
                  edit((next) => {
                    next.data = data;
                  })
                }
                onPhotoChange={(url) =>
                  edit((next) => {
                    next.data.picture.url = url;
                  })
                }
                onPhotoBusy={onPhotoBusy}
                confirm={confirm}
              />
              <div className="profile-start-sections">
                <h3>Build out your profile</h3>
                <p className="profile-help">
                  Choose the sections that tell your story.
                </p>
                <div>
                  {(
                    [
                      "experience",
                      "education",
                      "skills",
                      "profiles",
                    ] as ContentType[]
                  )
                    .filter((type) => !ids.includes(type))
                    .map((type) => (
                      <Button
                        key={type}
                        type="button"
                        variant="outline"
                        aria-label={"Add " + sectionDefinitions[type].title}
                        onClick={() => addSection(type)}
                      >
                        <Plus />
                        {sectionDefinitions[type].title}
                      </Button>
                    ))}
                </div>
              </div>
            </>
          ) : selected === "summary" ? (
            <RichTextField
              label="Professional summary"
              value={profile.data.summary.content}
              onChange={(content) =>
                edit((next) => {
                  next.data.summary.content = content;
                })
              }
            />
          ) : selected === "notes" ? (
            <RichTextField
              label="Private notes"
              value={profile.data.metadata.notes}
              onChange={(content) =>
                edit((next) => {
                  next.data.metadata.notes = content;
                })
              }
            />
          ) : (
            found && (
              <>
                {found.type === "profiles" && (
                  <details className="profile-more">
                    <summary>Main website</summary>
                    <div className="profile-fields">
                      <LinkFields
                        prefix="Main website"
                        value={profile.data.basics.website}
                        onChange={(website) =>
                          edit((next) => {
                            next.data.basics.website = website;
                          })
                        }
                      />
                    </div>
                  </details>
                )}
                {found.section.hidden && (
                  <p className="profile-help">
                    This section is marked hidden in resume content. All its
                    information remains editable here.
                  </p>
                )}
                <div className="profile-entry-list">
                  {(found.section.items as Item[]).map((item, index) => {
                    const open = expanded.has(item.id);
                    return (
                      <fieldset
                        key={item.id}
                        className="profile-entry"
                        aria-label={
                          (found.type === "experience"
                            ? "Experience"
                            : sectionDefinitions[found.type].noun) +
                          " entry " +
                          (index + 1)
                        }
                      >
                        <div className="profile-entry-heading">
                          <button
                            id={item.id + "-toggle"}
                            className="profile-entry-toggle"
                            type="button"
                            aria-expanded={open}
                            aria-controls={item.id + "-content"}
                            onClick={() =>
                              setExpanded((current) => {
                                const next = new Set(current);
                                if (next.has(item.id)) next.delete(item.id);
                                else next.add(item.id);
                                return next;
                              })
                            }
                          >
                            {open ? (
                              <ChevronDown size={16} />
                            ) : (
                              <ChevronRight size={16} />
                            )}
                            <span>
                              <strong>{itemSummary(found.type, item)}</strong>
                              <small>
                                {String(item.period || item.date || "")}
                                {Array.isArray(item.bullets) &&
                                  " · " + item.bullets.length + " bullets"}
                                {item.hidden && " · Hidden in resume content"}
                              </small>
                            </span>
                          </button>
                          <OrderButtons
                            name={
                              sectionDefinitions[found.type].noun +
                              " " +
                              (index + 1)
                            }
                            index={index}
                            count={found.section.items.length}
                            onMove={(direction) => {
                              changeItems((items) =>
                                moved(items, index, direction),
                              );
                              focusField(item.id + "-toggle");
                            }}
                            onRemove={() => {
                              const remove = () => {
                                changeItems((items) =>
                                  items.filter((entry) => entry.id !== item.id),
                                );
                                focusField("profile-add-entry");
                              };
                              if (hasContent(item))
                                confirm(
                                  "Remove this " +
                                    sectionDefinitions[found.type].noun +
                                    "?",
                                  remove,
                                );
                              else remove();
                            }}
                          />
                        </div>
                        {open && (
                          <div
                            id={item.id + "-content"}
                            className="profile-entry-content"
                          >
                            <EntryFields
                              problem={problem}
                              type={found.type}
                              item={item}
                              onChange={(item) =>
                                changeItems((items) =>
                                  items.map((entry) =>
                                    entry.id === item.id ? item : entry,
                                  ),
                                )
                              }
                              autoFocus={newlyAdded === item.id}
                              confirm={confirm}
                            />
                          </div>
                        )}
                      </fieldset>
                    );
                  })}
                </div>
                <Button
                  id="profile-add-entry"
                  type="button"
                  variant="outline"
                  className="profile-add-entry"
                  onClick={() => {
                    const item = newItem(found.type);
                    changeItems((items) => [...items, item]);
                    setExpanded((current) => new Set(current).add(item.id));
                    setNewlyAdded(item.id);
                    finishDialog(
                      '[id="' +
                        item.id +
                        '-content"] :is(input, [contenteditable="true"])',
                    );
                  }}
                >
                  <Plus />
                  {"Add " + sectionDefinitions[found.type].noun}
                </Button>
              </>
            )
          )}
        </div>
      </section>
      {dialog?.kind === "add" && (
        <Modal
          focusOnComplete={() => takeCompletionFocus("add")}
          title="Add a section"
          description="Add only what you need. You can come back for more at any time."
          onClose={() => setDialog(null)}
        >
          <div className="profile-section-picker">
            {(Object.keys(sectionDefinitions) as ContentType[]).map((type) => (
              <button
                type="button"
                key={type}
                aria-label={"Add " + sectionDefinitions[type].title}
                onClick={() => addSection(type)}
              >
                <strong>
                  {sectionDefinitions[type].title}
                  {ids.includes(type) && <span> · Already added</span>}
                </strong>
                <small>{sectionDefinitions[type].hint}</small>
              </button>
            ))}
            <button
              type="button"
              aria-label="Add Private notes"
              onClick={() => addSection("notes")}
            >
              <strong>Private notes</strong>
              <small>Supporting information that is not printed</small>
            </button>
            <button
              type="button"
              aria-label="Custom section"
              onClick={() => {
                setName("");
                setDialog({ kind: "custom" });
              }}
            >
              <strong>Custom section</strong>
              <small>Your own category, using familiar fields</small>
            </button>
          </div>
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialog(null)}
            >
              Close
            </Button>
          </div>
        </Modal>
      )}
      {dialog?.kind === "custom" && (
        <Modal
          focusOnComplete={() => takeCompletionFocus("custom")}
          title="Create a custom section"
          fallbackFocusId="profile-add-section"
          description="Give this section a name and choose the kind of entries it contains."
          onClose={() => setDialog(null)}
        >
          <Field
            label="Section name"
            autoFocus
            value={name}
            onChange={setName}
          />
          <label className="profile-field">
            Section type
            <select
              value={customType}
              onChange={(event) =>
                setCustomType(event.target.value as ContentType)
              }
            >
              {(Object.keys(sectionDefinitions) as ContentType[]).map(
                (type) => (
                  <option key={type} value={type}>
                    {sectionDefinitions[type].title}
                  </option>
                ),
              )}
            </select>
          </label>
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialog(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!name.trim()}
              onClick={() => {
                const section = createCustomSection(customType, name.trim());
                edit((next) => {
                  next.data.customSections.push(section);
                  next.sectionOrder = [...ids, section.id];
                });
                setActive(section.id);
                setExpanded((current) =>
                  new Set(current).add(section.items[0].id),
                );
                setNewlyAdded(section.items[0].id);
                finishDialog(
                  '[id="' +
                    section.items[0].id +
                    '-content"] ' +
                    (customType === "summary"
                      ? '[contenteditable="true"]'
                      : "input"),
                );
              }}
            >
              Create section
            </Button>
          </div>
        </Modal>
      )}
      {dialog?.kind === "rename" && (
        <Modal
          title="Rename section"
          description="Change the heading without changing its entries."
          onClose={() => setDialog(null)}
        >
          <Field
            label="Section name"
            autoFocus
            value={name}
            onChange={setName}
          />
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialog(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!name.trim()}
              onClick={() => {
                const id = dialog.id;
                edit((next) => {
                  if (id === "summary") next.data.summary.title = name.trim();
                  else getSection(next.data, id)!.section.title = name.trim();
                });
                setDialog(null);
              }}
            >
              Rename
            </Button>
          </div>
        </Modal>
      )}
      {dialog?.kind === "remove" && (
        <Modal
          title={dialog.title}
          description="This removes the content from your draft. Discard changes restores your last saved Profile."
          onClose={() => setDialog(null)}
        >
          <div className="profile-dialog-actions">
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setDialog(null)}
            >
              Keep it
            </Button>
            <Button
              type="button"
              onClick={() => {
                dialog.action();
                setDialog(null);
              }}
            >
              Remove
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
