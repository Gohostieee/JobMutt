import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/** Real packaged WebView2 + native persistence + actual Codex, using only fictional supplied content. */
export async function verifyJobs({
  getConnection,
  click,
  invoke,
  until,
  capture,
  close,
  launch,
  receipt,
}) {
  const evaluate = (expression) => getConnection().evaluate(expression);
  const resize = (width, height) =>
    getConnection().send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const fill = (id, value) =>
    evaluate(
      `(() => {const element=document.getElementById(${JSON.stringify(id)}); if(!element) throw new Error('Missing field'); element.focus(); Object.getOwnPropertyDescriptor(element.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:element.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(element,${JSON.stringify(value)}); element.dispatchEvent(new Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
    );
  assert.equal(
    await evaluate("document.querySelector('h1').textContent"),
    "My jobs",
  );
  if (
    await evaluate(
      "document.querySelector('.jobs-theme')?.getAttribute('aria-label')==='Use light theme'",
    )
  )
    await click("Use light theme");
  const initial = await invoke("list_imports");
  const resumed = initial.jobs.length > 0;
  receipt.reusedExistingImport = resumed;
  await capture("jobs-empty-800x600");
  if (!resumed) await click("Import job");
  if (!resumed)
    await until(
      () =>
        evaluate(
          "!!document.querySelector('#job-model option[value]') && document.querySelector('#job-model').value!==''",
        ),
      "live model catalog",
      60000,
    );
  const catalog = await invoke("import_capabilities");
  assert.equal(catalog.status, "ready", catalog.message);
  const model =
    catalog.models.find((entry) => entry.isDefault) ?? catalog.models[0];
  const preferredEffort = process.env.JOBMUTT_TEST_REASONING_EFFORT ?? "low";
  const effort =
    model.supportedReasoningEfforts.find(
      (entry) => entry.reasoningEffort === preferredEffort,
    )?.reasoningEffort ?? model.defaultReasoningEffort;
  if (!resumed) {
    await fill("job-model", model.model);
    await fill("job-effort", effort);
    await fill("job-url", "https://example.com/fictional-jobmutt-designer");
    await click("Have the description? Paste it instead");
  }
  const source = `FICTIONAL VERIFICATION POSTING. This is synthetic test data, not a real vacancy.
Job title: Senior Product Designer
Hiring company: Northstar Studio
Overview: Design accessible product tools with engineers and researchers.
Location: Boston, MA. Hybrid, three days per week in the Boston office. Applicants must be eligible to work in Massachusetts.
Employment type: Full-time. Department: Product. Requisition ID: TEST-DESIGN-104.
Base salary: USD 120,000 to 150,000 per year. This is employer-stated base salary; bonus and equity are not specified.
Date posted: 2026-10-21. Application deadline: Not provided.
Responsibilities: Lead product discovery. Prototype accessible interfaces. Partner with engineering and research.
Required qualifications: Five years of product design experience. Experience designing accessible interfaces. A portfolio of shipped work.
Preferred qualifications: Experience in developer tools.
Benefits: Health insurance, retirement plan, and paid leave.
Application: Apply through https://example.com/apply/TEST-DESIGN-104. Sponsorship is not specified.
Additional detail: The interview process includes a portfolio discussion. No application has been submitted.`;
  if (!resumed) {
    await fill("job-source-text", source);
    await capture("import-dialog-800x600");
    await click("Start import");
  }
  await until(
    async () => (await invoke("list_imports")).runs.length >= 1,
    "native import acceptance",
    60000,
  );
  const accepted = (await invoke("list_imports")).runs.find((run) =>
    run.url.endsWith("fictional-jobmutt-designer"),
  );
  assert.equal(accepted.attempts[0].model, model.model);
  assert.equal(accepted.attempts[0].effort, effort);
  await click("Profile");
  await until(
    () => evaluate("!!document.getElementById('profile-name')"),
    "navigate to Profile during import",
  );
  await capture("profile-during-import");
  await click("Resumes");
  await until(
    () => evaluate("!!document.querySelector('.library-main')"),
    "navigate to existing resumes during import",
  );
  await capture("resumes-during-import");
  await click("My jobs");
  await until(
    async () => {
      const run = await invoke("read_import", { id: accepted.id, after: 0 });
      if (["failed", "needs_source", "interrupted"].includes(run.status))
        throw new Error(`Live extraction failed: ${run.error}`);
      return run.status === "succeeded";
    },
    "live extraction and native publication",
    600000,
  );
  const library = await invoke("list_imports");
  assert.equal(library.jobs.length, 1);
  const saved = library.jobs[0];
  assert.equal(saved.details.title.value, "Senior Product Designer");
  assert.equal(saved.details.company.value, "Northstar Studio");
  assert.ok(
    saved.details.compensation.some(
      (component) => component.currency === "USD",
    ),
  );
  assert.ok(saved.details.facts.some((fact) => fact.category === "required"));
  const history = await invoke("read_import", { id: accepted.id, after: 0 });
  assert.equal(history.source.kind, "paste");
  assert.ok(history.source.text.includes("FICTIONAL VERIFICATION"));
  assert.ok(history.attempts[0].providerThreadId);
  assert.ok(history.attempts[0].providerTurnId);
  if (!resumed) {
    assert.equal(history.attempts[0].effectiveModel, model.model);
    assert.equal(history.attempts[0].effectiveEffort, effort);
  }
  receipt.codexImport = {
    model: model.model,
    effort,
    effectiveModel: history.attempts[0].effectiveModel ?? null,
    effectiveEffort: history.attempts[0].effectiveEffort ?? null,
    source: "fictional user-supplied text",
    reasoningSummaries: history.events.filter(
      (event) => event.kind === "reasoning",
    ).length,
    savedJobId: saved.id,
  };
  await until(
    () =>
      evaluate(
        `!![...document.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')===${JSON.stringify("Open Senior Product Designer at Northstar Studio")})`,
      ),
    "off-page saved job card",
  );
  await click("Open Senior Product Designer at Northstar Studio");
  await until(
    () =>
      evaluate(
        "document.querySelector('.job-reading h1')?.textContent==='Senior Product Designer'",
      ),
    "saved job detail",
  );
  assert.equal(
    await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
    false,
  );
  await capture("job-saved-800x600");
  await resize(1505, 1045);
  await capture("job-saved-target-1505x1045");
  await click("Use dark theme");
  await capture("job-saved-dark-1505x1045");
  await resize(420, 800);
  assert.equal(
    await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
    false,
  );
  await capture("job-saved-dark-420x800");
  await click("Use light theme");
  const second = await invoke("submit_import", {
    request: {
      id: randomUUID(),
      url: "https://example.com/fictional-cancel",
      model: model.model,
      effort,
      text: source,
    },
  });
  await until(
    async () => {
      const run = await invoke("read_import", { id: second.id, after: 0 });
      if (run.status === "failed") throw new Error(run.error);
      return (
        Boolean(run.attempts[0].providerTurnId) || run.status === "succeeded"
      );
    },
    "second provider turn acceptance",
    90000,
  );
  const cancelled = await invoke("cancel_import", { id: second.id });
  assert.notEqual(cancelled.source.id, history.source.id);
  assert.equal(
    (
      await invoke("read_import_source", {
        id: second.id,
        sourceId: cancelled.source.id,
      })
    ).url,
    "https://example.com/fictional-cancel",
  );
  assert.equal(
    cancelled.status,
    "cancelled",
    "The controlled cancellation must arrive before publication.",
  );
  assert.equal((await invoke("list_imports")).jobs.length, 1);
  receipt.checks.push(
    resumed ? "Restored previously live-qualified Codex result and cancelled receipt; live catalog, settings/source provenance, navigation, and saved-job UI rechecked without repeating extraction" : "Actual Codex catalog and chosen model/effort; native acceptance, streamed activity, Profile/Resumes navigation, evidence-validated saved Job, and late-result cancellation fence",
  );
  await close(true);
  await launch();
  const reopened = await invoke("list_imports");
  assert.equal(reopened.jobs.length, 1);
  assert.equal(reopened.jobs[0].id, saved.id);
  assert.equal(
    (await invoke("read_import", { id: second.id, after: 0 })).status,
    "cancelled",
  );
  await until(
    () =>
      evaluate(
        `!![...document.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')===${JSON.stringify("Open Senior Product Designer at Northstar Studio")})`,
      ),
    "reopened saved job card",
  );
  await click("Open Senior Product Designer at Northstar Studio");
  await until(
    () => evaluate("!!document.querySelector('.job-captured-source')"),
    "restored source and activity",
  );
  await capture("job-reopened-800x600");
  receipt.checks.push(
    "Real native close/relaunch preserves the same Job, source, history and cancelled request; 800x600, target 1505x1045, 420x800, and light/dark captures",
  );
}
