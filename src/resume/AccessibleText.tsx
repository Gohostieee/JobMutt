// Adapted from Reactive Resume at 190825cc; see vendor/reactive-resume/LICENSE.
import type {
  AwardItem,
  CertificationItem,
  CoverLetterItem,
  CustomSectionItem,
  CustomSectionType,
  EducationItem,
  ExperienceItem,
  InterestItem,
  LanguageItem,
  ProfileItem,
  ProjectItem,
  PublicationItem,
  ReferenceItem,
  ResumeData,
  SectionType,
  SkillItem,
  SummaryItem,
  VolunteerItem,
} from "@reactive-resume/schema/resume/data";
import type { ReactNode } from "react";
import { Fragment } from "react";
import type { ResumePresentation } from "./presentation";
import { resumeBlocks, type Block } from "./render/content";
const stripHtml = (html: string) =>
  new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
import { getResumeSectionTitle } from "@reactive-resume/pdf/section-title";
import { filterItems } from "@reactive-resume/pdf/templates/shared/filtering";

// Fixed reading order for built-in sections. The visual PDF column order can differ,
// but for a screen-reader mirror a stable, complete order matters more than column fidelity.
const SECTION_ORDER: SectionType[] = [
  "profiles",
  "experience",
  "education",
  "projects",
  "skills",
  "languages",
  "interests",
  "awards",
  "certifications",
  "publications",
  "volunteer",
  "references",
];

const joinInline = (...parts: (string | undefined | null | false)[]): string =>
  parts
    .filter(
      (part): part is string =>
        typeof part === "string" && part.trim().length > 0,
    )
    .join(" · ");

const isSafeHref = (value: string | undefined): string | undefined => {
  const href = value?.trim();
  if (!href || /^(?:javascript|data|vbscript):/i.test(href)) return undefined;
  if (/^(?:https?:|mailto:|tel:|\/|#|\?)/i.test(href)) return href;
  return undefined;
};

const RICH_TEXT_OMIT_TAGS = new Set([
  "base",
  "button",
  "embed",
  "form",
  "iframe",
  "input",
  "link",
  "meta",
  "object",
  "script",
  "select",
  "style",
  "template",
  "textarea",
]);

function renderRichTextNode(node: ChildNode, key: string): ReactNode {
  if (node.nodeType === 3) return node.textContent;
  if (node.nodeType !== 1) return null;

  const element = node as Element;
  const tagName = element.tagName.toLowerCase();
  if (RICH_TEXT_OMIT_TAGS.has(tagName)) return null;

  const children = Array.from(element.childNodes).map((child, index) =>
    renderRichTextNode(child, `${key}-${index}`),
  );

  switch (tagName) {
    case "a": {
      const href = isSafeHref(element.getAttribute("href") ?? undefined);
      return href ? (
        <a key={key} tabIndex={-1} href={href}>
          {children}
        </a>
      ) : (
        <Fragment key={key}>{children}</Fragment>
      );
    }
    case "br":
      return <br key={key} />;
    case "em":
    case "i":
      return <em key={key}>{children}</em>;
    case "strong":
    case "b":
      return <strong key={key}>{children}</strong>;
    case "del":
    case "s":
      return <del key={key}>{children}</del>;
    case "mark":
      return <mark key={key}>{children}</mark>;
    case "code":
      return <code key={key}>{children}</code>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "ol":
      return <ol key={key}>{children}</ol>;
    case "ul":
      return <ul key={key}>{children}</ul>;
    case "li":
      return <li key={key}>{children}</li>;
    case "p":
      return <p key={key}>{children}</p>;
    default:
      return <Fragment key={key}>{children}</Fragment>;
  }
}

function RichText({ html }: { html: string }) {
  if (!html.trim()) return null;

  const body = new DOMParser().parseFromString(html, "text/html").body;
  return Array.from(body.childNodes).map((node, index) =>
    renderRichTextNode(node, `rich-text-${index}`),
  );
}

function hasRenderableRichText(html: string): boolean {
  if (!html.trim()) return false;

  const body = new DOMParser().parseFromString(html, "text/html").body;
  const getText = (node: ChildNode): string => {
    if (node.nodeType === 3) return node.textContent ?? "";
    if (node.nodeType !== 1) return "";

    const element = node as Element;
    if (RICH_TEXT_OMIT_TAGS.has(element.tagName.toLowerCase())) return "";
    return Array.from(element.childNodes).map(getText).join("");
  };

  return Array.from(body.childNodes).some(
    (node) => getText(node).trim().length > 0,
  );
}

type ItemWebsite = { url?: string; label?: string };

type ItemBodyProps = {
  heading?: string;
  headingLevel?: 3 | 4;
  primary?: string;
  details?: string;
  description?: string;
  bullets?: string[];
  website?: ItemWebsite;
};

function ItemBody({
  heading,
  headingLevel = 3,
  primary,
  details,
  description,
  bullets,
  website,
}: ItemBodyProps) {
  const header = joinInline(primary, details);
  const headingText = heading?.trim();
  const websiteUrl = isSafeHref(website?.url);

  return (
    <>
      {headingText ? (
        headingLevel === 4 ? (
          <h4>{headingText}</h4>
        ) : (
          <h3>{headingText}</h3>
        )
      ) : null}
      {header ? <p>{header}</p> : null}
      {description ? <RichText html={description} /> : null}
      {bullets?.length ? <ul>{bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul> : null}
      {websiteUrl ? (
        <a tabIndex={-1} href={websiteUrl}>
          {website?.label?.trim() || websiteUrl}
        </a>
      ) : null}
    </>
  );
}

function renderItem(
  type: CustomSectionType,
  item: CustomSectionItem,
  keywordLayout?: "inline" | "list",
): ReactNode {
  switch (type) {
    case "experience": {
      const it = item as ExperienceItem;
      const roles = it.roles ?? [];

      return (
        <>
          <ItemBody
            heading={
              roles.length > 0
                ? it.company
                : joinInline(it.position, it.company)
            }
            details={joinInline(it.location, it.period)}
            bullets={it.bullets}
            website={it.website}
          />
          {roles.length > 0 ? (
            <ul>
              {roles.map((role) => (
                <li key={role.id}>
                  <ItemBody
                    heading={role.position}
                    headingLevel={it.company.trim() ? 4 : 3}
                    details={role.period}
                    bullets={role.bullets}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </>
      );
    }
    case "education": {
      const it = item as EducationItem;

      return (
        <ItemBody
          heading={it.school}
          details={joinInline(
            it.degree,
            it.area,
            it.grade,
            it.location,
            it.period,
          )}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "skills": {
      const it = item as SkillItem;

      if (keywordLayout === "list") {
        return (
          <>
            <ItemBody heading={it.name} details={it.proficiency} />
            {it.keywords.length > 0 && (
              <ul>
                {it.keywords.map((keyword, index) => (
                  <li key={index}>{keyword}</li>
                ))}
              </ul>
            )}
          </>
        );
      }
      return (
        <ItemBody
          heading={it.name}
          details={joinInline(it.proficiency, (it.keywords ?? []).join(", "))}
        />
      );
    }
    case "interests": {
      const it = item as InterestItem;

      return (
        <ItemBody heading={it.name} details={(it.keywords ?? []).join(", ")} />
      );
    }
    case "languages": {
      const it = item as LanguageItem;

      return <ItemBody heading={it.language} details={it.fluency} />;
    }
    case "profiles": {
      const it = item as ProfileItem;

      return (
        <ItemBody
          heading={joinInline(it.network, it.username)}
          website={it.website}
        />
      );
    }
    case "projects": {
      const it = item as ProjectItem;

      return (
        <ItemBody
          heading={it.name}
          details={it.period}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "awards": {
      const it = item as AwardItem;

      return (
        <ItemBody
          heading={it.title}
          details={joinInline(it.awarder, it.date)}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "certifications": {
      const it = item as CertificationItem;

      return (
        <ItemBody
          heading={it.title}
          details={joinInline(it.issuer, it.date)}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "publications": {
      const it = item as PublicationItem;

      return (
        <ItemBody
          heading={it.title}
          details={joinInline(it.publisher, it.date)}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "volunteer": {
      const it = item as VolunteerItem;

      return (
        <ItemBody
          heading={it.organization}
          details={joinInline(it.location, it.period)}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "references": {
      const it = item as ReferenceItem;

      return (
        <ItemBody
          heading={it.name}
          details={joinInline(it.position, it.phone)}
          description={it.description}
          website={it.website}
        />
      );
    }
    case "cover-letter": {
      const it = item as CoverLetterItem;

      return (
        <ItemBody
          description={joinInline(
            stripHtml(it.recipient),
            stripHtml(it.content),
          )}
        />
      );
    }
    case "summary": {
      const it = item as SummaryItem;

      return <ItemBody description={it.content} />;
    }
    default:
      return null;
  }
}

type AccessibleSectionProps = {
  type: CustomSectionType;
  title: string;
  hidden: boolean;
  showHeading?: boolean;
  items: CustomSectionItem[];
  keywordLayout?: "inline" | "list" | undefined;
};

function AccessibleSection({
  type,
  title,
  hidden,
  showHeading,
  items,
  keywordLayout,
}: AccessibleSectionProps) {
  if (hidden) return null;

  const visibleItems = filterItems(items, type);
  if (visibleItems.length === 0) return null;

  return (
    <section>
      {showHeading !== false && <h2>{title}</h2>}
      <ul>
        {visibleItems.map((item) => (
          <li key={item.id}>{renderItem(type, item, keywordLayout)}</li>
        ))}
      </ul>
    </section>
  );
}

type ResumeAccessibleTextProps = {
  data: ResumeData;
  presentation?: ResumePresentation;
};

function PdfkitReadingContent({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, index) => {
    if (block.kind === "group") return <Fragment key={index}>{block.items.map((item, itemIndex) => <PdfkitReadingContent key={itemIndex} blocks={item} />)}</Fragment>;
    if (block.kind === "list") {
      const List = block.ordered ? "ol" : "ul";
      return <List key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}><PdfkitReadingContent blocks={item} /></li>)}</List>;
    }
    const Tag = block.tag.toLowerCase() as "h1" | "h2" | "h3" | "p";
    return <Tag key={index}>{block.runs.map((run, runIndex) => {
      let content: ReactNode = run.text;
      if (run.bold) content = <strong>{content}</strong>;
      if (run.italic) content = <em>{content}</em>;
      return <Fragment key={runIndex}>{run.link ? <a tabIndex={-1} href={run.link}>{content}</a> : content}</Fragment>;
    })}</Tag>;
  });
}

/**
 * A semantic reading surface alongside PDF.js's selectable visual document.
 *
 * DOM-only: the PDF/export pipeline generates its own document and never reads this markup.
 */
export function ResumeAccessibleText({ data, presentation }: ResumeAccessibleTextProps) {
  if (presentation) return <section className="sr-only" aria-label="Resume content"><PdfkitReadingContent blocks={resumeBlocks(data, presentation.template === "classic-serif")} /></section>;
  const resumeData = data;

  const { basics, summary, sections, customSections } = resumeData;
  const orderedSections = [
    ...SECTION_ORDER.map((type) => ({
      id: type,
      type,
      section: sections[type],
    })),
    ...customSections.map((section) => ({
      id: section.id,
      type: section.type,
      section,
    })),
  ];
  const summaryText = summary && !summary.hidden ? summary.content : "";
  const website = basics.website;

  const contact: ReactNode[] = [];
  if (basics.email)
    contact.push(
      <a tabIndex={-1} href={isSafeHref(`mailto:${basics.email}`)}>
        {basics.email}
      </a>,
    );
  if (basics.phone)
    contact.push(
      <a tabIndex={-1} href={isSafeHref(`tel:${basics.phone}`)}>
        {basics.phone}
      </a>,
    );
  if (basics.location) contact.push(basics.location);
  const websiteUrl = isSafeHref(website?.url);
  if (websiteUrl)
    contact.push(
      <a tabIndex={-1} href={websiteUrl}>
        {website.label?.trim() || websiteUrl}
      </a>,
    );
  for (const field of basics.customFields ?? []) {
    if (!field.text?.trim()) continue;
    const fieldLink = isSafeHref(field.link);
    contact.push(
      fieldLink ? (
        <a tabIndex={-1} href={fieldLink}>
          {field.text}
        </a>
      ) : (
        field.text
      ),
    );
  }

  return (
    <section className="sr-only" aria-label="Resume content">
      <header>
        {basics.name ? <h1>{basics.name}</h1> : null}
        {basics.headline ? <p>{basics.headline}</p> : null}
        {contact.length > 0 ? (
          <ul>
            {contact.map((entry, index) => (
              <li key={index}>{entry}</li>
            ))}
          </ul>
        ) : null}
      </header>

      {hasRenderableRichText(summaryText) ? (
        <section>
          {summary.showHeading !== false && (
            <h2>
              {summary.title?.trim() ||
                getResumeSectionTitle(resumeData, "summary")}
            </h2>
          )}
          <RichText html={summaryText} />
        </section>
      ) : null}

      {orderedSections.map(({ id, type, section }) => (
        <AccessibleSection
          key={id}
          type={type}
          title={section.title?.trim() || getResumeSectionTitle(resumeData, id)}
          hidden={section.hidden}
          showHeading={section.showHeading}
          items={section.items}
          keywordLayout={
            "keywordLayout" in section ? section.keywordLayout : undefined
          }
        />
      ))}
    </section>
  );
}
