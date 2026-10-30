import { ArrowUpRight } from "lucide-react";
import { publicJobUrl, type Fact, type JobDetails, type SourceReference } from "./model";
import { dateText } from "./presentation";
import { JobRequirements } from "./JobRequirements";
const groupNames: Record<string, string> = {
  identity: "Role details",
  location: "Location & workplace",
  responsibilities: "Responsibilities",
  required: "Required qualifications",
  preferred: "Preferred qualifications",
  skills: "Skills",
  benefits: "Benefits",
  schedule: "Schedule & travel",
  application: "Application details",
  additional: "Additional details",
};

function FactEvidence({ fact }: { fact: Fact }) {
  return fact.evidence.length ? (
    <details className="job-evidence">
      <summary>
        Source evidence
        {fact.kind === "normalized"
          ? " · normalized"
          : fact.kind === "conflicted"
            ? " · conflicting"
            : ""}
      </summary>
      {fact.evidence.map((source, index) => (
        <blockquote key={index}>{source.quote}</blockquote>
      ))}
    </details>
  ) : null;
}

export function JobOverview({
  details,
  url,
  importedAt,
  sources = [],
}: {
  details: JobDetails;
  url: string;
  importedAt?: string;
  sources?: SourceReference[];
}) {
  const sourceUrls = Object.fromEntries(sources.flatMap((source) => {
    try { return [[source.id, publicJobUrl(source.finalUrl)]]; } catch { return []; }
  }));
  return (
    <>
      <p className="jobs-eyebrow">
        SAVED OPPORTUNITY
        {details.availability === "possibly_closed"
          ? " · POSSIBLY CLOSED"
          : details.availability === "closed"
            ? " · CLOSED OR EXPIRED"
            : ""}
      </p>
      <h1>{details.title.value ?? "Untitled role"}</h1>
      <p className="job-company">
        {details.company.value ?? "Company not provided"}
      </p>
      <p className="job-location-summary">
        {details.facts
          .filter(
            (fact) =>
              (fact.category === "location" &&
                /location|workplace|arrangement/i.test(fact.label)) ||
              (fact.category === "identity" &&
                /employment type/i.test(fact.label)),
          )
          .slice(0, 3)
          .map((fact) => fact.value)
          .filter(Boolean)
          .join(" · ")}
      </p>
      <FactEvidence fact={details.title} />
      <FactEvidence fact={details.company} />
      <div className="job-key-facts">
        {details.compensation.map((salary, index) => (
          <span key={index}>{salary.raw}</span>
        ))}
        <span>Posted {details.postedDate?.raw ?? "date not provided"}</span>
        <a href={url} target="_blank" rel="noreferrer">
          View original posting
          <ArrowUpRight size={15} />
        </a>
      </div>
      {!details.compensation.length && (
        <p className="jobs-muted">Salary not provided in the source.</p>
      )}
      {details.warnings.length > 0 && (
        <div className="job-warnings" role="status">
          {details.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
      <section className="job-fact-section">
        <h2>Overview</h2>
        <p>{details.overview.value ?? "Overview not provided."}</p>
        <FactEvidence fact={details.overview} />
      </section>
      {details.requirementAnalysis ? (
        <JobRequirements key={url} analysis={details.requirementAnalysis} sourceUrls={sourceUrls} />
      ) : (
        <p className="job-requirements-legacy">This older import contains grouped facts. A source-reviewed requirement breakdown was not part of its import.</p>
      )}
      {Object.entries(groupNames).map(([group, name]) => {
        if (details.requirementAnalysis && ["required", "preferred", "responsibilities", "skills"].includes(group)) return null;
        const facts = details.facts.filter((fact) => fact.category === group);
        return facts.length ? (
          <section className="job-fact-section" key={group}>
            <h2>{name}</h2>
            <ul>
              {facts.map((fact, index) => (
                <li key={index}>
                  {fact.label && <strong>{fact.label}: </strong>}
                  {fact.value ?? "Not provided"}
                  <FactEvidence fact={fact} />
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {details.compensation.length > 0 && (
        <section className="job-fact-section">
          <h2>Compensation details</h2>
          {details.compensation.map((salary, index) => (
            <div key={index}>
              <p>{salary.raw}</p>
              <p className="jobs-muted">
                {salary.component} ·{" "}
                {salary.currency ?? "currency not provided"} ·{" "}
                {salary.period ?? "period not provided"}
                {salary.appliesTo ? ` · ${salary.appliesTo}` : ""}
              </p>
              <FactEvidence
                fact={{
                  value: salary.raw,
                  evidence: salary.evidence,
                  kind: "stated",
                }}
              />
            </div>
          ))}
        </section>
      )}
      {details.postedDate && (
        <FactEvidence
          fact={{
            value: details.postedDate.raw,
            evidence: details.postedDate.evidence,
            kind: details.postedDate.derived ? "normalized" : "stated",
          }}
        />
      )}
      {importedAt && (
        <p className="job-imported">
          Imported {dateText(importedAt)}. This is a saved snapshot of the
          source.
        </p>
      )}
    </>
  );
}
