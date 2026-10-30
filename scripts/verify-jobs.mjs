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
  const resumed = initial.jobs.length > 0 || initial.runs.some(run => run.url.endsWith("fictional-jobmutt-designer"));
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
  const source = `FICTIONAL VERIFICATION POSTING. Synthetic test data, not a real vacancy.
Job title: Senior Release Engineer
Hiring company: Example Studio
Overview: Improve the speed and safety of software delivery for other developers.
Location: Boston, MA. Hybrid, three office days weekly. Applicants must be eligible to work in Massachusetts.
Employment type: Full-time. Department: Engineering. Requisition ID: TEST-RELEASE-104.
Base salary: USD 120,000 to 150,000 per year. Bonus and equity are not specified.
Date posted: 2026-10-21.
Responsibilities:
- Work with colleagues to improve build tooling and deployment automation.
- Design CI/CD pipelines that protect release quality and security.
- Lead complicated projects involving several contributors and stakeholders.
- Join the on-call rota and respond to production alerts for our services.
- Mentor and coach engineers.
- Encourage sound engineering practices.
Required qualifications:
- At least five years of software engineering experience.
- Proficiency in Go, Java/Kotlin or another modern language, with knowledge of testing, software quality and engineering best practices.
- Comfort tackling varied problems across programming languages.
- Motivation to improve delivery workflows and the developer experience.
- Interest in using AI efficiently for colleagues and customers.
- An agile approach focused on usable software.
Preferred qualifications:
- Experience managing AWS or other cloud infrastructure.
- Experience creating CI/CD solutions.
Our technology stack:
- Go and Java/Kotlin backend services.
- GitHub Actions with TypeScript custom actions.
- PostgreSQL and DynamoDB storage.
- Backstage developer portal.
- Extensive AWS integrations.
- Claude Code and comparable AI tools in everyday development.
Working expectations: Build scalable and reliable delivery systems; continue learning as our tools change.
Benefits: Health insurance, retirement plan, and paid leave.
Application: Complete interviews and assessments independently. Live AI tools and transcription bots are prohibited unless we authorize them in advance.
Apply through https://example.com/apply/TEST-RELEASE-104. Sponsorship is not specified.
Repeated responsibilities from the same role:
- Mentor and coach engineers.
Unrelated recommended vacancy: Data Scientist at Other Company. That OTHER job requires ten years of Python and a PhD. Do not treat it as this vacancy.`;
  if (!resumed) {
    await fill("job-source-text", source);
    await capture("import-dialog-800x600");
    await click("Start import");
  }
  await until(
    async () => (await invoke("list_imports")).runs.some(run => run.url.endsWith("fictional-jobmutt-designer")),
    "native import acceptance",
    60000,
  );
  const accepted = (await invoke("list_imports")).runs.find((run) =>
    run.url.endsWith("fictional-jobmutt-designer"),
  );
  assert.equal(accepted.attempts[0].model, model.model);
  assert.equal(accepted.attempts[0].effort, effort);
  const retried = resumed && accepted.status !== "succeeded";
  if (retried) {
    await invoke("retry_import", { id: accepted.id, request: { id: randomUUID(), url: accepted.url, model: model.model, effort, text: null } });
  }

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
  assert.equal(saved.details.title.value, "Senior Release Engineer");
  assert.equal(saved.details.company.value, "Example Studio");
  assert.ok(
    saved.details.compensation.some(
      (component) => component.currency === "USD",
    ),
  );
  const analysis = saved.details.requirementAnalysis;
  assert.equal(analysis.version, 2);
  assert.ok(analysis.review.sourceIds.length >= 1);
  const items = analysis.items;
  assert.ok(items.some(item => item.category === "required" && /five|5/i.test(item.text)), "experience threshold");
  const languages = items.filter(item => item.category === "required" && /\bGo\b/.test(item.text));
  assert.equal(languages.length, 1, "language alternatives stay together");
  assert.match(languages[0].text, /or/i);
  assert.match(languages[0].text, /Java|Kotlin/i);
  assert.ok(items.some(item => item.category === "preferred" && /AWS|cloud/i.test(item.text)));
  assert.ok(items.some(item => item.category === "technology" && /Backstage/i.test(item.text)));
  assert.ok(!items.some(item => item.category === "required" && /Backstage|PhD|ten years|10 years/i.test(item.text)), "stack and other vacancies are not prerequisites");
  assert.ok(items.some(item => item.category === "responsibility" && /mentor/i.test(item.text)), "mentoring duty retained");
  assert.ok(items.some(item => item.category === "responsibility" && /coach/i.test(item.text)), "coaching duty retained");
  assert.ok(items.some(item => item.category === "condition" && /AI/i.test(item.text) && /unless|authoriz|permission/i.test(item.text)), "preserve interview exception");
  receipt.requirementAnalysis = { points: items.length, sources: analysis.review.sourceIds.length, categories: [...new Set(items.map(item => item.category))] };
  const history = await invoke("read_import", { id: accepted.id, after: 0 });
  assert.equal(history.source.kind, "paste");
  assert.ok(history.source.text.includes("FICTIONAL VERIFICATION"));
  assert.ok(history.attempts[0].providerThreadId);
  assert.ok(history.attempts[0].providerTurnId);
  assert.ok(history.attempts[0].sources.length >= 1);
  assert.ok(history.events.some(event => event.kind === "tool" && event.status === "completed" && event.text.includes("jobmutt_check_job")), "agent checks its draft using the native validation tool");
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
    providerTurns: history.attempts.at(-1).providerTurnIds ?? [],
    repairedFinals: history.events.filter(event => event.title === "Agent is revising the job record").length,
    draftChecks: history.events.filter(event => event.kind === "tool" && event.text.includes("jobmutt_check_job")).map(event => ({status:event.status,feedback:event.text})),
    reasoningSummaries: history.events.filter(
      (event) => event.kind === "reasoning",
    ).length,
    savedJobId: saved.id,
  };
  await until(
    () =>
      evaluate(
        `!![...document.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')===${JSON.stringify("Open Senior Release Engineer at Example Studio")})`,
      ),
    "off-page saved job card",
  );
  await click("Open Senior Release Engineer at Example Studio");
  await until(
    () =>
      evaluate(
        "document.querySelector('.job-reading h1')?.textContent==='Senior Release Engineer'",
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
  await evaluate("document.querySelector('.job-requirements').scrollIntoView({block:'start'})");
  await capture("requirements-desktop");
  await evaluate("document.querySelector('.job-requirement-point summary').click()");
  assert.equal(await evaluate("document.querySelector('.job-requirement-point').open"), true);
  await capture("requirements-source-expanded");
  await evaluate("document.querySelector('.job-requirement-point summary').focus()");
  const pressEnter = async () => {
    await getConnection().send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await getConnection().send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  };
  await pressEnter();
  await until(() => evaluate("!document.querySelector('.job-requirement-point').open"), "keyboard collapses source");
  await pressEnter();
  await until(() => evaluate("document.querySelector('.job-requirement-point').open"), "keyboard expands source");
  await evaluate("(() => { const select=document.querySelector('.job-requirements-tools select'); select.value='technology'; select.dispatchEvent(new Event('change',{bubbles:true})); })()");
  await until(() => evaluate("document.querySelectorAll('.job-requirement-group').length===1 && document.querySelector('.job-requirement-group h3').textContent.includes('Technology')"), "filter requirements");
  await capture("requirements-tools-filter");
  await evaluate("(() => { const select=document.querySelector('.job-requirements-tools select'); select.value='all'; select.dispatchEvent(new Event('change',{bubbles:true})); })()");
  await evaluate("(() => { const input=document.querySelector('.job-requirements-tools input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Backstage'); input.dispatchEvent(new Event('input',{bubbles:true})); })()");
  await until(() => evaluate("document.querySelectorAll('.job-requirement-point').length===1"), "search requirements");
  await evaluate("(() => { const input=document.querySelector('.job-requirements-tools input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,''); input.dispatchEvent(new Event('input',{bubbles:true})); })()");
  await until(() => evaluate("document.querySelectorAll('.job-requirement-group').length>1"), "clear requirement search");
  receipt.checks.push("Requirement semantics: alternatives, preferences, stack-only tools, independent duties, interview exceptions, and unrelated vacancies; category filtering, quote search, keyboard source expansion, and saved analysis reopening");

  await click("Use dark theme");
  await capture("job-saved-dark-1505x1045");
  await resize(420, 800);
  assert.equal(
    await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
    false,
  );
  await evaluate("document.querySelector('.job-requirements').scrollIntoView({block:'start'})");
  await capture("job-saved-dark-420x800");
  await resize(320, 800);
  await until(() => evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "320px requirements fit");
  await capture("requirements-dark-320x800");
  await resize(420, 800);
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
    resumed && !retried ? "Restored previously live-qualified Codex result and cancelled receipt; live catalog, settings/source provenance, navigation, and saved-job UI rechecked without repeating extraction" : "Actual Codex catalog and chosen model/effort; native acceptance, streamed activity, Profile/Resumes navigation, evidence-validated saved Job, and late-result cancellation fence",
  );
  await close(true);
  await launch();
  const reopened = await invoke("list_imports");
  assert.equal(reopened.jobs.length, 1);
  assert.equal(reopened.jobs[0].id, saved.id);
  assert.deepEqual(reopened.jobs[0].details.requirementAnalysis, analysis);
  assert.equal(
    (await invoke("read_import", { id: second.id, after: 0 })).status,
    "cancelled",
  );
  await until(
    () =>
      evaluate(
        `!![...document.querySelectorAll('button')].find(button=>button.getAttribute('aria-label')===${JSON.stringify("Open Senior Release Engineer at Example Studio")})`,
      ),
    "reopened saved job card",
  );
  await click("Open Senior Release Engineer at Example Studio");
  await until(
    () => evaluate("!!document.querySelector('.job-captured-source')"),
    "restored source and activity",
  );
  await capture("job-reopened-800x600");
  receipt.checks.push(
    "Real native close/relaunch preserves the same Job, source, history and cancelled request; 800x600, target 1505x1045, 420x800, and light/dark captures",
  );
  if (process.env.JOBMUTT_TEST_REAL_JOB_URL) {
    const real = await invoke("submit_import", { request: { id: randomUUID(), url: process.env.JOBMUTT_TEST_REAL_JOB_URL, model: model.model, effort, text: null } });
    if (["failed","needs_source","interrupted","cancelled"].includes(real.status)) {
      await invoke("retry_import", {id:real.id,request:{id:randomUUID(),url:real.url,model:model.model,effort,text:null}});
    }

    await until(async () => {
      const run = await invoke("read_import", { id: real.id, after: 0 });
      if (["failed", "needs_source", "interrupted"].includes(run.status)) throw new Error(`Real URL agent import: ${run.error}`);
      return run.status === "succeeded";
    }, "agent investigates the real job URL", 600000);
    const history = await invoke("read_import", { id: real.id, after: 0 });
    const job = (await invoke("list_imports")).jobs.find(job => job.importId === real.id);
    assert.match(job.details.company.value, /toast/i);
    assert.match(job.details.title.value, /release engineering/i);
    assert.equal(job.details.requirementAnalysis.version, 2);
    const points = job.details.requirementAnalysis.items;
    assert.ok(points.some(item => item.category === "required" && /\b5\b|five/i.test(item.text)), "Toast experience threshold");
    assert.ok(points.some(item => item.category === "required" && /\bGo\b/.test(item.text) && /\bor\b/i.test(item.text)), "Toast language alternatives");
    assert.ok(points.some(item => item.category === "preferred" && /AWS|cloud/i.test(item.text)), "Toast cloud preference");
    assert.ok(points.some(item => item.category === "technology" && /Backstage/i.test(item.text)), "Toast stack tool");
    assert.ok(points.some(item => item.category === "responsibility" && /on.call/i.test(item.text)), "Toast on-call duty");
    assert.ok(history.attempts.at(-1).sources.some(source => source.kind === "web"));
    assert.ok(history.events.some(event => event.kind === "tool" && event.text.includes("jobmutt_fetch_page")));
    const captures = await Promise.all(history.attempts.at(-1).sources.map(source => invoke("read_import_source", { id: real.id, sourceId: source.id })));
    receipt.realAgentImport = { url: real.url, title: job.details.title.value, company: job.details.company.value, points: job.details.requirementAnalysis.items.length, sources: captures.map(source => ({ id: source.id, url: source.finalUrl, characters: source.text.length, passages: source.text.split(/\r?\n/).filter(line => line.trim()).length })), webSearchItems: history.events.filter(event => event.title === "Browsing job sources").length };
    await click("All jobs");
    await until(() => evaluate(`!![...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label')===${JSON.stringify("Open " + job.details.title.value + " at " + job.details.company.value)})`), "real job card");
    await click("Open " + job.details.title.value + " at " + job.details.company.value);
    await until(() => evaluate("!!document.querySelector('.job-requirements')"), "real job requirements view");
    await resize(1505,1045);
    await evaluate("document.querySelector('.job-requirements').scrollIntoView({block:'start'})");
    await capture("real-agent-job-requirements");
    await evaluate("document.querySelector('.job-requirement-point summary').click()");
    await capture("real-agent-job-source");
    await resize(320,800);
    await evaluate("document.querySelector('.job-requirements').scrollIntoView({block:'start'})");
    assert.equal(await evaluate("document.documentElement.scrollWidth > innerWidth+1"), false);
    await capture("real-agent-job-320x800");
    receipt.checks.push("Real Toast URL handled by the import agent without supplied text; sources retrieved, archived, validated, and rendered");
  }

}
