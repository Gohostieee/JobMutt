import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, Trash2 } from "lucide-react";
import type { ExperienceItem, RoleItem } from "@reactive-resume/schema/resume/data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readableError, type ResumeRecord } from "./repository";

function BulletFields({ bullets, onChange, id }: { bullets: string[]; onChange: (bullets: string[]) => void; id: string }) {
  function move(index: number, direction: number) {
    const next = [...bullets];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }
  return <div className="bullet-fields">
    <p className="bullet-guidance" id={`${id}-guide`}>Start with an action. Describe what you did and the result. Add numbers only when you know them.</p>
    {bullets.length === 0 && <p className="editor-empty">Add a responsibility or achievement to this position.</p>}
    <ol className="bullet-inputs">
      {bullets.map((bullet, index) => <li key={index}>
        <span className="bullet-marker" aria-hidden="true">•</span>
        <div className="bullet-input">
          <label htmlFor={`${id}-${index}`}>Bullet {index + 1}</label>
          <textarea id={`${id}-${index}`} aria-describedby={`${id}-guide`} rows={2} value={bullet}
            placeholder="e.g. Improved the onboarding process by creating a clear step-by-step guide."
            onChange={(event) => onChange(bullets.map((value, i) => i === index ? event.target.value.replace(/[\r\n]+/g, " ") : value))} />
        </div>
        <div className="bullet-actions">
          <Button type="button" variant="ghost" size="icon" aria-label={`Move bullet ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`Move bullet ${index + 1} down`} disabled={index === bullets.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove bullet ${index + 1}`} onClick={() => onChange(bullets.filter((_, i) => i !== index))}><Trash2 /></Button>
        </div>
      </li>)}
    </ol>
    <Button type="button" variant="outline" onClick={() => onChange([...bullets, ""])}><Plus /> Add bullet</Button>
  </div>;
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="position-field"><span>{label}</span><Input value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

export default function ExperienceEditor({ record, onSave, onCancel }: {
  record: ResumeRecord;
  onSave: (draft: ResumeRecord) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(record));
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  const pending = useRef(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(record);
  const sections = [
    { id: "experience", title: draft.data.sections.experience.title || "Work experience", items: draft.data.sections.experience.items },
    ...draft.data.customSections.filter((section) => section.type === "experience").map((section) => ({ id: section.id, title: section.title || "Additional experience", items: section.items as ExperienceItem[] })),
  ];
  function update(sectionId: string, change: (items: ExperienceItem[]) => ExperienceItem[]) {
    setDraft((current) => {
      const next = structuredClone(current);
      const section = sectionId === "experience" ? next.data.sections.experience : next.data.customSections.find((value) => value.id === sectionId);
      if (section) section.items = change(section.items as ExperienceItem[]);
      return next;
    });
    setError("");
  }
  function updateItem(sectionId: string, itemId: string, change: (item: ExperienceItem) => ExperienceItem) {
    update(sectionId, (items) => items.map((item) => item.id === itemId ? change(item) : item));
  }
  function updateRole(sectionId: string, itemId: string, roleId: string, change: (role: RoleItem) => RoleItem) {
    updateItem(sectionId, itemId, (item) => ({ ...item, roles: item.roles.map((role) => role.id === roleId ? change(role) : role) }));
  }
  async function save() {
    if (pending.current) return;
    pending.current = true;
    setSaving(true); setError("");
    try {
      const next = structuredClone(draft);
      const clean = (entry: { bullets: string[] }) => { entry.bullets = entry.bullets.map((value) => value.trim()).filter(Boolean); };
      for (const section of [next.data.sections.experience, ...next.data.customSections.filter((value) => value.type === "experience")]) {
        for (const item of section.items as ExperienceItem[]) { clean(item); item.roles.forEach(clean); }
      }
      next.updatedAt = new Date().toISOString();
      await onSave(next);
    } catch (cause) { setError(readableError(cause, "Your changes could not be saved. Please try again.")); }
    finally { pending.current = false; setSaving(false); }
  }
  return <section className="experience-editor" aria-label="Guided work experience editor">
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <header className="editor-heading"><p className="eyebrow">ONE POSITION AT A TIME</p><h2>Build your work experience</h2><p>Keep each position clear with individual responsibilities and achievements.</p></header>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <fieldset disabled={saving} className="editor-fields">
        {sections.map((section) => <section key={section.id} className="experience-group" aria-label={section.title}>
          <h3>{section.title}</h3>
          {section.items.map((item, itemIndex) => <article className="position-card" key={item.id}>
            <header><h4>{item.company || `Position ${itemIndex + 1}`}{item.hidden && <span className="sample-badge">Hidden from resume</span>}</h4>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove position ${itemIndex + 1}`} onClick={() => update(section.id, (items) => items.filter((value) => value.id !== item.id))}><Trash2 /></Button></header>
            <div className="position-details">
              <Field label="Company" value={item.company} onChange={(company) => updateItem(section.id, item.id, (value) => ({ ...value, company }))} />
              <Field label="Job title" value={item.position} onChange={(position) => updateItem(section.id, item.id, (value) => ({ ...value, position }))} />
              <Field label="Location" value={item.location} onChange={(location) => updateItem(section.id, item.id, (value) => ({ ...value, location }))} />
              <Field label="Dates / period" value={item.period} onChange={(period) => updateItem(section.id, item.id, (value) => ({ ...value, period, dates: { start: null, end: null, present: false, raw: period } }))} />
            </div>
            <h5>{item.roles.length ? "Shared responsibilities & achievements" : "Responsibilities & achievements"}</h5>
            <BulletFields id={`${section.id}-${item.id}`} bullets={item.bullets} onChange={(bullets) => updateItem(section.id, item.id, (value) => ({ ...value, bullets }))} />
            {item.roles.map((role, roleIndex) => <section className="role-card" key={role.id} aria-label={`Role ${roleIndex + 1}`}>
              <header><h5>Role {roleIndex + 1}</h5><Button type="button" variant="ghost" size="icon" aria-label={`Remove role ${roleIndex + 1}`} onClick={() => updateItem(section.id, item.id, (value) => ({ ...value, roles: value.roles.filter((entry) => entry.id !== role.id) }))}><Trash2 /></Button></header>
              <div className="position-details">
                <Field label="Role title" value={role.position} onChange={(position) => updateRole(section.id, item.id, role.id, (value) => ({ ...value, position }))} />
                <Field label="Role dates / period" value={role.period} onChange={(period) => updateRole(section.id, item.id, role.id, (value) => ({ ...value, period, dates: { start: null, end: null, present: false, raw: period } }))} />
              </div>
              <BulletFields id={`${section.id}-${item.id}-${role.id}`} bullets={role.bullets} onChange={(bullets) => updateRole(section.id, item.id, role.id, (value) => ({ ...value, bullets }))} />
            </section>)}
            <Button type="button" className="add-role" variant="ghost" onClick={() => updateItem(section.id, item.id, (value) => ({ ...value, roles: [...value.roles, { id: crypto.randomUUID(), position: "", period: "", bullets: [] }] }))}><Plus /> Add another role at this company</Button>
          </article>)}
          <Button type="button" variant="outline" onClick={() => update(section.id, (items) => [...items, { id: crypto.randomUUID(), hidden: false, company: "", position: "", location: "", period: "", website: { url: "", label: "", inlineLink: false }, bullets: [], roles: [] }])}><Plus /> Add position</Button>
        </section>)}
      </fieldset>
      <footer className="editor-footer"><span>{dirty ? "Unsaved changes" : "All changes saved"}</span><Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Discard</Button><Button type="submit" className="primary-action" disabled={saving || !dirty}>{saving && <LoaderCircle className="animate-spin" />}{saving ? "Saving…" : "Save changes"}</Button></footer>
    </form>
  </section>;
}
