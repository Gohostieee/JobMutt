import { useRef, useState } from "react";
import type { ResumeData } from "@reactive-resume/schema/resume/data";
import { Button } from "@/components/ui/button";
import {
  Field,
  MoreDetails,
  OrderButtons,
  moved,
  focusField,
} from "./controls";
import { LinkFields, urlWarning } from "./ContentFields";

export default function PersonalDetails({
  data,
  onChange,
  onPhotoChange,
  onPhotoBusy,
  confirm,
}: {
  data: ResumeData;
  onChange: (data: ResumeData) => void;
  onPhotoChange: (url: string) => void;
  onPhotoBusy: (busy: boolean) => void;
  confirm: (title: string, action: () => void) => void;
}) {
  const basics = data.basics;
  const [photoError, setPhotoError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  function update(key: string, value: unknown) {
    onChange({ ...data, basics: { ...basics, [key]: value } });
  }
  async function choosePhoto(file?: File) {
    if (!file) return;
    setPhotoError("");
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      setPhotoError("Choose a PNG, JPEG or WebP image up to 10 MB.");
      return;
    }
    onPhotoBusy(true);
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new Error("The image could not be read."));
        reader.readAsDataURL(file);
      });
      const image = new Image();
      image.src = url;
      await image.decode();
      onPhotoChange(url);
    } catch {
      setPhotoError(
        "That image could not be opened. Choose another PNG, JPEG or WebP image.",
      );
    } finally {
      onPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  }
  return (
    <>
      <div className="profile-fields">
        <Field
          label="Full name"
          id="profile-name"
          value={basics.name}
          placeholder="Your full name"
          onChange={(value) => update("name", value)}
        />
        <Field
          label="Headline"
          value={basics.headline}
          placeholder="What you do"
          onChange={(value) => update("headline", value)}
        />
        <Field
          label="Email"
          value={basics.email}
          placeholder="you@example.com"
          warning={
            basics.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(basics.email)
              ? "Check that this email address is complete."
              : ""
          }
          onChange={(value) => update("email", value)}
        />
        <Field
          label="Phone"
          value={basics.phone}
          onChange={(value) => update("phone", value)}
        />
        <Field
          label="Location"
          value={basics.location}
          placeholder="City, region"
          onChange={(value) => update("location", value)}
        />
      </div>
      <MoreDetails
        populated={Boolean(
          basics.website.url || basics.customFields.length || data.picture.url,
        )}
      >
        <LinkFields
          prefix="Main website"
          value={basics.website}
          onChange={(value) => update("website", value)}
        />
        <div className="profile-full-width profile-photo">
          <h3>
            Photograph <span className="profile-help">Optional</span>
          </h3>
          {data.picture.url && (
            <img src={data.picture.url} alt="Profile photograph" />
          )}
          <label className="profile-field">
            Choose photograph
            <input
              ref={photoInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                void choosePhoto(event.target.files?.[0]);
              }}
            />
          </label>
          <p className="profile-help">
            PNG, JPEG or WebP, up to 10 MB. Saved with your Profile on this
            device.
          </p>
          {photoError && (
            <p role="alert" className="profile-field-error">
              {photoError}
            </p>
          )}
          {data.picture.url && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => onPhotoChange("")}
            >
              Remove photograph
            </Button>
          )}
        </div>
        <div className="profile-full-width">
          <h3>Custom contact information</h3>
          {basics.customFields.map((field, index) => (
            <div className="profile-contact" key={field.id}>
              <Field
                id={field.id}
                label={"Contact text " + (index + 1)}
                value={field.text}
                onChange={(text) =>
                  update(
                    "customFields",
                    basics.customFields.map((entry) =>
                      entry.id === field.id ? { ...entry, text } : entry,
                    ),
                  )
                }
              />
              <Field
                label={"Contact link " + (index + 1)}
                value={field.link}
                warning={urlWarning(field.link)}
                onChange={(link) =>
                  update(
                    "customFields",
                    basics.customFields.map((entry) =>
                      entry.id === field.id ? { ...entry, link } : entry,
                    ),
                  )
                }
              />
              <OrderButtons
                name={"contact field " + (index + 1)}
                index={index}
                count={basics.customFields.length}
                onMove={(direction) => {
                  update(
                    "customFields",
                    moved(basics.customFields, index, direction),
                  );
                  focusField(field.id);
                }}
                onRemove={() => {
                  const remove = () => {
                    update(
                      "customFields",
                      basics.customFields.filter(
                        (entry) => entry.id !== field.id,
                      ),
                    );
                    focusField("add-contact");
                  };
                  if (field.text || field.link)
                    confirm("Remove this contact field?", remove);
                  else remove();
                }}
              />
            </div>
          ))}
          <Button
            id="add-contact"
            type="button"
            variant="outline"
            onClick={() => {
              const id = crypto.randomUUID();
              update("customFields", [
                ...basics.customFields,
                { id, icon: "", text: "", link: "" },
              ]);
              focusField(id);
            }}
          >
            Add contact field
          </Button>
        </div>
      </MoreDetails>
    </>
  );
}
