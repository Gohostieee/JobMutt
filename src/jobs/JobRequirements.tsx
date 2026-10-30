import { useId, useState } from "react";
import type { RequirementAnalysis, RequirementCategory } from "./model";

const groups: { category: RequirementCategory; title: string; note: string }[] = [
  { category: "required", title: "Required qualifications", note: "What the posting asks applicants to bring." },
  { category: "preferred", title: "Preferred qualifications", note: "Additional experience the employer would value." },
  { category: "responsibility", title: "Responsibilities", note: "What you would do in this role." },
  { category: "technology", title: "Technology & tools", note: "The working environment; familiarity with every tool is not necessarily required." },
  { category: "condition", title: "Conditions & application rules", note: "Eligibility, working arrangements, and hiring obligations." },
  { category: "expectation", title: "Other expectations", note: "Stated ways of working and delivery expectations." },
];

export function JobRequirements({ analysis, sourceUrls = {} }: { analysis: RequirementAnalysis; sourceUrls?: Record<string, string> }) {
  const [filter, setFilter] = useState<RequirementCategory | "all">("all");
  const [query, setQuery] = useState("");
  const id = useId();
  const term = query.trim().toLocaleLowerCase();
  const matching = analysis.items.filter((item) =>
    (filter === "all" || item.category === filter) &&
    (!term || `${item.text} ${item.evidence.map((source) => source.quote).join(" ")}`.toLocaleLowerCase().includes(term)),
  );
  const context = analysis.version === 1 ? analysis.coverage.filter((block) => block.disposition === "context") : [];
  return (
    <section className="job-requirements" aria-labelledby={`${id}-title`}>
      <div className="job-requirements-heading">
        <h2 id={`${id}-title`}>What they’re looking for</h2>
        <span>{analysis.items.length} {analysis.items.length === 1 ? "point" : "points"}</span>
      </div>
      <p className="job-requirements-intro">The posting, broken into individual expectations. Open any point to see the employer’s wording.</p>
      <div className="job-requirements-tools">
        <label htmlFor={`${id}-filter`}>Show
          <select id={`${id}-filter`} value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
            <option value="all">All categories ({analysis.items.length})</option>
            {groups.map(({ category, title }) => <option key={category} value={category}>
              {title} ({analysis.items.filter((item) => item.category === category).length})
            </option>)}
          </select>
        </label>
        <label htmlFor={`${id}-search`}>Find a point
          <input id={`${id}-search`} type="search" placeholder="Search expectations or source wording" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      <p className="job-requirements-count" role="status">Showing {matching.length} of {analysis.items.length} points</p>
      {!analysis.items.length ? <p className="jobs-muted">No candidate expectations were identified in the captured text. Check the original posting if its description is incomplete.</p>
        : !matching.length ? <p className="jobs-muted">No points match this view. Choose another category or clear your search.</p>
        : groups.map(({ category, title, note }) => {
          const items = matching.filter((item) => item.category === category);
          return items.length ? <section className="job-requirement-group" key={category} aria-labelledby={`${id}-${category}`}>
            <h3 id={`${id}-${category}`}>{title}<span>{items.length}</span></h3>
            <p>{note}</p>
            <ul>
              {items.map((item) => <li key={item.id}>
                <details className="job-requirement-point">
                  <summary>{item.text}<span className="job-requirement-source-hint">Source</span></summary>
                  <div className="job-requirement-quotes">
                    <p>Original wording · {new Set(item.evidence.map((entry) => entry.sourceId)).size} saved source(s)</p>
                    {item.evidence.map((source, index) => <div key={`${source.sourceId}-${index}`}>
                      <blockquote>{source.quote}</blockquote>
                      {sourceUrls[source.sourceId] && <a href={sourceUrls[source.sourceId]} target="_blank" rel="noreferrer">{sourceUrls[source.sourceId]}</a>}
                    </div>)}
                  </div>
                </details>
              </li>)}
            </ul>
          </section> : null;
        })}
      <details className="job-requirements-review">
        {analysis.version === 1 ? <>
          <summary>Source review · {analysis.coverage.length} passages accounted for</summary>
          <p>This older extraction accounted for captured passages. Citation checks do not guarantee the extraction interpreted every clause correctly.</p>
          <p>{analysis.coverage.length - context.length} passages support points; {context.length} are context.</p>
          {!!context.length && <ul>{context.map((block) => <li key={block.blockId}>{block.reason}</li>)}</ul>}
        </> : <>
          <summary>Source review · {analysis.review.sourceIds.length} saved sources reviewed</summary>
          <p>The import agent reviewed the selected job description and checked its requirement points against saved source wording. Check the quotes and any limitations below when reviewing the role.</p>
          {analysis.review.notes.map((note, index) => <p key={index}>{note}</p>)}
        </>}
      </details>
    </section>
  );
}
