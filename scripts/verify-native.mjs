// Drive the real Tauri WebView2 app through its debug protocol, using isolated files.
// This is separate from the collaborative browser preview; no production data is touched.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { verifyProfile } from "./verify-profile.mjs";
import { verifyJobs } from "./verify-jobs.mjs";

const executable = path.resolve(process.env.JOBMUTT_TEST_EXECUTABLE ?? "src-tauri/target/debug/jobmutt.exe");
const editsOnly = process.argv.includes("--edits-only");
const profileOnly = process.argv.includes("--profile-only");
const jobsOnly = process.argv.includes("--jobs-only");
const port = 9225;
const root = await fs.mkdtemp(path.join(os.tmpdir(), "jobmutt-workflow-"));
const runnable = path.join(root, "jobmutt-verification.exe");
await fs.copyFile(executable, runnable);
if (jobsOnly && process.env.JOBMUTT_TEST_IMPORT_SEED) {
  const seed = path.resolve(process.env.JOBMUTT_TEST_IMPORT_SEED);
  if (!seed.startsWith(path.resolve(os.tmpdir()) + path.sep + "jobmutt-workflow-") || path.basename(seed) !== "job-imports") throw new Error("Import seeds must come from an isolated native verification run.");
  await fs.cp(seed, path.join(root, "job-imports"), { recursive: true });
}
const resumes = path.join(root, "resumes");
const output = path.resolve(jobsOnly ? ".verification/native-jobs" : profileOnly ? ".verification/native-profile" : editsOnly ? ".verification/native-edits" : ".verification/native");
await fs.mkdir(output, { recursive: true });
const receipt = { root, executable, checks: [], requests: [], errors: [] };
let appProcess, connection;
let denyFonts = false;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}

class DebugConnection {
  pending = new Map();
  nextId = 1;
  constructor(socket) {
    this.socket = socket;
    socket.addEventListener("message", ({ data }) => {
      const event = JSON.parse(data);
      if (event.id) {
        const pending = this.pending.get(event.id);
        if (!pending) return;
        this.pending.delete(event.id);
        event.error
          ? pending.reject(new Error(JSON.stringify(event.error)))
          : pending.resolve(event.result);
      } else if (event.method === "Fetch.requestPaused") {
        const url = event.params.request.url;
        receipt.requests.push(url);
        const local =
          ["tauri.localhost", "ipc.localhost"].includes(
            new URL(url).hostname,
          ) && !(denyFonts && new URL(url).pathname.startsWith("/fonts/"));
        void this.send(
          local ? "Fetch.continueRequest" : "Fetch.failRequest",
          local
            ? { requestId: event.params.requestId }
            : {
                requestId: event.params.requestId,
                errorReason: "InternetDisconnected",
              },
          event.sessionId,
        );
      } else if (event.method === "Target.attachedToTarget") {
        void this.configure(event.params.sessionId)
          .then(() =>
            this.send(
              "Runtime.runIfWaitingForDebugger",
              {},
              event.params.sessionId,
            ),
          )
          .catch((error) => receipt.errors.push(error.message));
      } else if (event.method === "Runtime.consoleAPICalled") {
        if (event.params.args[0]?.value === "JOBMUTT_ASSET_REQUEST")
          receipt.requests.push(event.params.args[1].value);
      } else if (event.method === "Runtime.exceptionThrown") {
        receipt.errors.push(
          event.params.exceptionDetails.exception?.description ??
            event.params.exceptionDetails.text,
        );
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Debug command timed out: ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.socket.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  }
  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result.value;
  }
  async configure(sessionId) {
    await this.send("Runtime.enable", {}, sessionId);
    if (sessionId) {
      // WebView2 worker targets expose Runtime, but do not expose the Fetch domain.
      await this.send(
        "Runtime.evaluate",
        {
          expression: `(() => { const fetchAsset = globalThis.fetch; globalThis.fetch = (input, options) => { const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString(), globalThis.location.href); console.info('JOBMUTT_ASSET_REQUEST', url.href); if (!['tauri.localhost', 'ipc.localhost'].includes(url.hostname) || (${denyFonts} && url.pathname.startsWith('/fonts/'))) return Promise.reject(new Error('Internet disconnected for verification')); return fetchAsset(input, options); }; })()`,
        },
        sessionId,
      );
    } else {
      await this.send("Fetch.enable", {
        patterns: [{ urlPattern: "*", requestStage: "Request" }],
      });
    }
  }
}

async function launch() {
  appProcess = spawn(runnable, [], {
    windowsHide: true,
    env: {
      ...globalThis.process.env,
      JOBMUTT_TEST_RESUME_DIR: resumes,
      JOBMUTT_TEST_PROFILE_DIR: path.join(root, "profile"),
      JOBMUTT_TEST_IMPORT_DIR: path.join(root, "job-imports"),
      WEBVIEW2_USER_DATA_FOLDER: path.join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  appProcess.stdout?.on("data", (chunk) => {
    (receipt.nativeLogs ??= []).push(String(chunk));
  });
  appProcess.stderr?.on("data", (chunk) => {
    (receipt.nativeLogs ??= []).push(String(chunk));
  });
  appProcess.once("error", (error) => {
    (receipt.nativeLogs ??= []).push(error.message);
  });
  appProcess.once("exit", (code, signal) => {
    (receipt.nativeExits ??= []).push({ code, signal });
  });
  receipt.pid = appProcess.pid;
  await fs.writeFile(
    path.join(output, "active-process.json"),
    JSON.stringify({ pid: appProcess.pid, root, executable }),
  );
  let target;
  await until(async () => {
    try {
      const targets = await (
        await fetch(`http://localhost:${port}/json/list`)
      ).json();
      receipt.lastTargets = targets.map(({type,url}) => ({type,url}));
      if (
        targets.some(
          (t) => t.type === "page" && t.url.startsWith("http://localhost:1420"),
        )
      )
        throw new Error(
          "The debug executable uses the dev server. Run tauri build --debug --no-bundle after Cargo tests, then rerun native verification.",
        );
      target = targets.find(
        (t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"),
      );
      return !!target;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("The debug executable")
      )
        throw error;
      return false;
    }
  }, "native app startup", 90000);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  connection = new DebugConnection(socket);
  // A target can advertise its URL before the initial navigation commits.
  // Reloading that empty document races WebView2 startup on a cold machine.
  await until(() => connection.evaluate("document.readyState === 'complete' && !!document.getElementById('root')"), "native initial document", 60000);
  await connection.configure();
  await connection.send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  });
  await connection.send("Emulation.setDeviceMetricsOverride", {
    width: 800,
    height: 600,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await connection.send("Page.reload", { ignoreCache: true });
  await until(() => connection.evaluate("!!document.querySelector('.jobs-main')"), "job homepage load");
  if (!jobsOnly) await connection.evaluate("[...document.querySelectorAll('.jobs-header nav button')].find(button=>button.textContent==='Resumes').click()");
  await until(
    () =>
      connection.evaluate(
        jobsOnly ? `!!document.querySelector('.jobs-main')` : `!!document.querySelector('.library-main') && !document.querySelector('.state-panel[role="status"]')`,
      ),
    "library load",
  );
}

async function close(graceful = false) {
  if (graceful && appProcess && appProcess.exitCode === null) {
    await connection.evaluate("void window.__TAURI_INTERNALS__.invoke('plugin:window|close', {label:'main'})");
    await until(() => appProcess.exitCode !== null, "normal native window close");
  }
  connection?.socket.close();
  if (appProcess && appProcess.exitCode === null) {
    const ended = new Promise((resolve) => appProcess.once("exit", resolve));
    if (process.platform === "win32") {
      // Only our copied, isolated app tree; leave development apps untouched.
      await new Promise((resolve) => { const killer = spawn("taskkill", ["/PID",String(appProcess.pid),"/T","/F"],{windowsHide:true}); killer.once("exit",resolve); killer.once("error",resolve); });
    } else appProcess.kill();
    await ended;
  }
  await until(async () => {
    try { await fetch("http://localhost:" + port + "/json/list", {signal: AbortSignal.timeout(500)}); return false; }
    catch { return true; }
  }, "WebView2 shutdown");
  await delay(1000);
}
async function click(label) {
  await connection.evaluate(
    `(() => { const button = [...document.querySelectorAll('button')].find(x => (x.getAttribute('aria-label') ?? x.textContent.trim()) === ${JSON.stringify(label)}); if (!button || button.disabled) throw new Error('Unavailable action: ' + ${JSON.stringify(label)}); button.click(); })()`,
  );
}
async function ready() {
  await until(
    async () => {
      const error = await connection.evaluate(
        `document.querySelector('.viewer-overlay[role="alert"]')?.textContent`,
      );
      if (error) throw new Error(error);
      return connection.evaluate(
        `!!document.querySelector('.textLayer span[role="presentation"]') && !document.querySelector('.viewer-overlay')`,
      );
    },
    "PDF rendering",
    60000,
  );
}
async function capture(name) {
  const result = await connection.send("Page.captureScreenshot", {
    format: "png",
  });
  await fs.writeFile(
    path.join(output, `${name}.png`),
    Buffer.from(result.data, "base64"),
  );
}
async function invoke(command, args = {}) {
  return connection.evaluate(
    `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`,
  );
}
async function library() {
  await click("My resumes");
  await until(
    () => connection.evaluate(`!!document.querySelector('.library-main')`),
    "return to library",
  );
}
async function open(record) {
  await until(
    () =>
      connection.evaluate(
        `!!document.getElementById(${JSON.stringify("resume-" + record.id)})`,
      ),
    "saved library entry",
  );
  await connection.evaluate(
    `document.getElementById(${JSON.stringify("resume-" + record.id)}).click()`,
  );
  await ready();
}

async function verifyCodexEditing() {
  await until(() => connection.evaluate(`document.body.innerText.includes('Codex connected')`), "local Codex connection", 60000);
  await click("New resume"); await ready();
  const first = (await invoke("list_resumes")).records[0];
  await library(); await click("New resume"); await ready();
  const other = (await invoke("list_resumes")).records.find(record=>record.id!==first.id);
  await library(); await open(first);
  const bullet = first.data.sections.experience.items[0].bullets[0];
  await until(() => connection.evaluate(`Array.from(document.querySelectorAll('#edit-target-chooser option')).some(x => x.textContent.startsWith('Bullet 1'))`), "individual bullet geometry");
  const options = await connection.evaluate(`Array.from(document.querySelectorAll('#edit-target-chooser option')).map(x=>x.textContent)`);
  assert(options.some(x => x.startsWith("Experience section")));
  assert(options.some(x => x.startsWith("Summary section")));
  assert(options.some(x => x.startsWith("Text") && x.includes("Summary")), "Summary paragraph maps to canonical summary.content");
  async function selectBulletWithPointer() {
    await connection.evaluate(`getSelection().removeAllRanges(); Array.from(document.querySelectorAll('.textLayer span[role="presentation"]')).find(x=>x.textContent.includes(${JSON.stringify(bullet.slice(0,24))}))?.scrollIntoView({block:'center'})`);
    await delay(150);
    const box = await connection.evaluate(`(() => { const e=Array.from(document.querySelectorAll('.textLayer span[role="presentation"]')).find(x=>x.textContent.includes(${JSON.stringify(bullet.slice(0,24))})); if(!e) throw new Error('Bullet text not rendered'); const r=e.getBoundingClientRect(); return {x:r.x+Math.min(r.width/2,30),y:r.y+r.height/2}; })()`);
    receipt.pointer = box;
    await connection.evaluate(`(() => {const c=document.getElementById('edit-target-chooser');c.value=Array.from(c.options).find(x=>x.textContent.startsWith('Bullet 1')).value;c.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await delay(100);
    receipt.targetGeometry = await connection.evaluate(`({outlines:Array.from(document.querySelectorAll('.target-outline')).map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}),page:document.querySelector('.page')?.getBoundingClientRect().toJSON(),scroll:document.querySelector('.viewer-scroll')?.getBoundingClientRect().toJSON()})`);
    await click('Close change input');
    await connection.send("Input.dispatchMouseEvent", {type:"mouseMoved",...box});
    await until(() => connection.evaluate(`document.querySelector('.target-tooltip')?.textContent.startsWith('Bullet 1')`), "pointer identifies bullet");
    await connection.send("Input.dispatchMouseEvent", {type:"mousePressed",button:"left",clickCount:1,...box});
    await connection.send("Input.dispatchMouseEvent", {type:"mouseReleased",button:"left",clickCount:1,...box});
    await until(() => connection.evaluate(`!!document.querySelector('.edit-popover')`), "anchored instruction input");
  }
  await selectBulletWithPointer();
  assert.match(await connection.evaluate(`document.querySelector('[aria-label="Edit scope"]').selectedOptions[0].textContent`), /^Bullet 1/);
  const scopes = await connection.evaluate(`Array.from(document.querySelector('[aria-label="Edit scope"]').options).map(x=>x.textContent)`);
  assert(scopes.some(x=>x.startsWith("Entry"))); assert(scopes.includes("Experience section"));
  await until(() => connection.evaluate(`(() => {const r=document.querySelector('.edit-popover').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()`), "popover fits 800 by 600");
  assert.equal(await connection.evaluate(`document.activeElement.id`), "edit-instruction");
  await capture("bullet-popover-800x600");
  await click("Close change input");
  await click("Zoom in"); await delay(250); await selectBulletWithPointer(); await click("Close change input");
  await click("Fit width"); await delay(250); await selectBulletWithPointer();
  const instruction = "Replace this bullet with exactly: Collaborated with teammates to improve accessible operations.";
  await connection.evaluate(`(() => {const t=document.getElementById('edit-instruction');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,${JSON.stringify(instruction)});t.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.codex-consent input')?.click();})()`);
  await delay(100); await click("Apply change");
  await until(async()=> (await invoke("list_edit_jobs")).length===1, "durable submission");
  await click("My resumes");
  await until(() => connection.evaluate(`!!document.querySelector('.resume-job-status')`), "library background state");
  await open(other);
  await until(async () => {const job=(await invoke("list_edit_jobs"))[0];if(["failed","conflicted","interrupted"].includes(job.status))throw new Error(job.error);return job.status==="succeeded";}, "live Codex edit publication", 180000);
  const saved = await invoke("open_resume",{id:first.id});
  const expected = structuredClone(first.data); expected.sections.experience.items[0].bullets[0]="Collaborated with teammates to improve accessible operations.";
  assert.deepEqual(saved.data,expected);
  assert.equal(await connection.evaluate(`document.querySelector('.document-title, .document-heading h1').textContent`),other.name,"Off-page completion preserves the unrelated open resume");
  await library();
  await open(saved);
  await until(() => connection.evaluate(`document.querySelector('.pdfViewer').textContent.includes('Collaborated with teammates')`), "saved result displayed in PDF");
  await capture("completed-edit-800x600");
  await close(); await launch(); await open(saved);
  assert.equal((await invoke("list_edit_jobs"))[0].status,"succeeded");
  await click("Undo change");
  await until(async()=>JSON.stringify((await invoke("open_resume",{id:first.id})).data)===JSON.stringify(first.data), "checked undo persisted");
  assert.equal((await invoke("list_edit_jobs"))[0].undone,true);
  const current = await invoke("open_resume",{id:first.id});
  await invoke("submit_edit",{request:{id:randomUUID(),previous:current,target:{sectionId:"experience",itemId:current.data.sections.experience.items[0].id,bullet:0},instruction:"Rewrite this bullet as a detailed 250-word single plain-text paragraph using only existing information. Do not add facts."}});
  let active;
  await until(async()=>{active=(await invoke("list_edit_jobs")).at(-1);return !!active.providerTurnId||["succeeded","failed"].includes(active.status);},"actual Codex turn started",60000);
  assert.equal(active.status,"running","Cancellation check reaches a live active turn");
  assert.equal((await invoke("cancel_edit",{id:active.id})).status,"cancelled");
  await delay(1500);
  assert.deepEqual((await invoke("open_resume",{id:first.id})).data,first.data);
  assert.equal((await invoke("list_edit_jobs")).at(-1).status,"cancelled");
  receipt.checks.push("Actual native Codex turn cancellation prevents publication; background completion leaves an unrelated open resume unchanged");
  receipt.checks.push("Native Codex connection; pointer bullet targeting at default zoom, zoom in and fit width; entry/section escalation; keyboard focus; popover fits 800x600; live edit continues across library/viewer navigation; exact scoped saved result and regenerated PDF; executable restart recovers receipt; checked undo");
}

try {
  // Refuse to attach to someone else's debug session on our test port.
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () =>
      reject(new Error(`Debug port ${port} is already in use.`)),
    );
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
  await launch();
  if (jobsOnly) {
    await verifyJobs({ getConnection: () => connection, click, invoke, until, capture, close, launch, receipt, root });
  } else if (profileOnly) {
    await verifyProfile({ getConnection: () => connection, click, invoke, until, capture, close, launch, receipt, root });
  } else if (editsOnly) {
    await verifyCodexEditing();
  } else {
  assert.equal(
    await connection.evaluate(`document.querySelector('h1').textContent`),
    "My resumes",
  );
  assert.match(
    await connection.evaluate(`document.body.innerText`),
    /Saved on this device/,
  );
  assert.equal((await invoke("list_resumes")).records.length, 0);
  await capture("empty-800x600");
  await connection.evaluate(
    `(() => { const button = [...document.querySelectorAll('button')].find(x => x.textContent === 'New resume'); button.click(); button.click(); })()`,
  );
  await ready();
  const saved = (await invoke("list_resumes")).records;
  assert.equal(saved.length, 1);
  const first = saved[0];
  const originalBytes = await fs.readFile(
    path.join(resumes, first.id + ".json"),
  );
  await capture("sample-800x600");
  const selection = await connection.evaluate(
    `(() => { const text = [...document.querySelectorAll('.textLayer span[role="presentation"]')].find(x => x.textContent.includes(${JSON.stringify(first.data.basics.name)})); const range = document.createRange(); range.selectNodeContents(text); getSelection().removeAllRanges(); getSelection().addRange(range); return getSelection().toString(); })()`,
  );
  assert.equal(selection, first.data.basics.name);
  const before = await connection.evaluate(
    `({zoom:document.querySelector('output').textContent,width:document.querySelector('.page').getBoundingClientRect().width})`,
  );
  await click("Zoom in");
  await until(
    () =>
      connection.evaluate(
        `document.querySelector('.page').getBoundingClientRect().width > ${before.width}`,
      ),
    "zoom redraw",
  );
  await click("Fit width");
  await until(
    () =>
      connection.evaluate(
        `document.querySelector('.viewer-scroll').scrollWidth === document.querySelector('.viewer-scroll').clientWidth`,
      ),
    "fit width",
  );
  receipt.checks.push(
    "Native empty library, double-click creates one file, PDF rendering, selectable text, zoom, fit width at 800x600",
  );
  await library();
  await capture("library-800x600");
  await close();
  await launch();
  assert.equal(
    await connection.evaluate(`document.querySelector('h1').textContent`),
    "My resumes",
  );
  assert.deepEqual((await invoke("list_resumes")).records, [first]);
  assert.deepEqual(
    await fs.readFile(path.join(resumes, first.id + ".json")),
    originalBytes,
  );
  await connection.evaluate(
    `document.getElementById(${JSON.stringify("resume-" + first.id)}).focus()`,
  );
  await connection.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    text: "\r",
    windowsVirtualKeyCode: 13,
  });
  await connection.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
  });
  await ready();
  receipt.checks.push(
    "Real executable closed and relaunched; same native record bytes and identity; starts on library; keyboard opening works",
  );
  await library();

  const complete = JSON.parse(
    await fs.readFile("tests/fixtures/upstream-sample.json", "utf8"),
  );
  complete.picture.hidden = true;
  complete.metadata.notes = "<p>AUTHOR_ONLY_SENTINEL</p>";
  complete.summary.content +=
    "<p><strong>RICH_TEXT_SENTINEL</strong></p><ul><li>Nested list<ul><li>Nested detail</li></ul></li></ul>";
  complete.sections.skills.items.push({
    ...complete.sections.skills.items[0],
    id: randomUUID(),
    hidden: true,
    name: "HIDDEN_ITEM_SENTINEL",
  });
  const all = {
    ...first,
    id: randomUUID(),
    name: "All sections · A4",
    data: complete,
  };
  await invoke("create_resume", { record: all });
  await click("Refresh resumes");
  await open(all);
  const pageCount = await connection.evaluate(
    `document.querySelectorAll('.pdfViewer .page').length`,
  );
  assert.ok(pageCount >= 3);
  const pageTexts = [];
  for (let page = 1; page <= pageCount; page++) {
    await until(
      () =>
        connection.evaluate(
          `!!document.querySelector('.page[data-page-number="${page}"] .textLayer span[role="presentation"]')`,
        ),
      `text on page ${page}`,
    );
    pageTexts.push(
      await connection.evaluate(
        `[...document.querySelectorAll('.page[data-page-number="${page}"] .textLayer span[role="presentation"]')].map(x => x.textContent).join(' ')`,
      ),
    );
    await capture(`complete-page-${page}`);
    if (page < pageCount) await click("Next page");
  }
  const text = pageTexts.join("\n");
  await fs.writeFile(path.join(output, "complete-pdf-text.txt"), text);
  for (const [type, section] of Object.entries(complete.sections)) {
    const expected =
      section.items[0].name ??
      section.items[0].company ??
      section.items[0].school ??
      section.items[0].network ??
      section.items[0].language ??
      section.items[0].title ??
      section.items[0].organization;
    assert.ok(
      text.replace(/\s/g, "").includes(expected.replace(/\s/g, "")),
      `Visible ${type} content: ${expected}`,
    );
  }
  assert.ok(
    !text.includes("AUTHOR_ONLY_SENTINEL") &&
      !text.includes("HIDDEN_ITEM_SENTINEL"),
  );
  assert.ok(
    text.includes("RICH_TEXT_SENTINEL") && text.includes("Nested detail"),
  );
  receipt.checks.push(
    `Complete upstream fixture: ${pageCount} pages, all twelve built-in sections, custom section, hidden item and author notes omitted`,
  );
  await library();

  for (const format of ["letter", "free-form", "a4"]) {
    const data = structuredClone(first.data);
    data.metadata.page.format = format;
    data.basics.name = "Avery Alexandra Reed With A Longer Fictional Name";
    data.basics.website = {
      label: "Portfolio",
      url: "https://example.com/a-long-portfolio-address/with/additional/project/details",
    };
    if (format !== "letter")
      data.sections.experience.items[0].description += Array.from(
        { length: 30 },
        (_, i) =>
          `<p>Continuation ${i}: A detailed fictional project description with clear decisions, useful findings, and thoughtful collaboration.</p>`,
      ).join("");
    const record = {
      ...first,
      id: randomUUID(),
      name: `Layout · ${format}`,
      data,
    };
    await invoke("create_resume", { record });
    await click("Refresh resumes");
    await open(record);
    await capture(`layout-${format}`);
    await connection.evaluate(
      `document.querySelector('.viewer-scroll').scrollTop = document.querySelector('.viewer-scroll').scrollHeight`,
    );
    if (format !== "letter")
      await until(
        () =>
          connection.evaluate(
            `document.querySelector('.pdfViewer').textContent.includes('Continuation 29')`,
          ),
        "long document final paragraph",
      );
    await delay(300);
    await capture(`layout-${format}-bottom`);
    const pdfText = await connection.evaluate(
      `[...document.querySelectorAll('.pdfViewer .textLayer span[role="presentation"]')].map(x => x.textContent).join(' ')`,
    );
    assert.ok(
      pdfText.replace(/\s/g, "").includes(data.basics.name.replace(/\s/g, "")),
    );
    if (format !== "letter") assert.ok(pdfText.includes("Continuation 29"));
    if (format === "a4")
      assert.ok(
        await connection.evaluate(
          `document.querySelectorAll('.pdfViewer .page').length > 1`,
        ),
      );
    receipt.checks.push(
      `Native ${format} metadata, long name and URL; complete scrollable content`,
    );
    await library();
  }
  await connection.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await open(first);
  await capture("sample-1280x800");
  await library();
  denyFonts = true;
  await connection.evaluate(
    `document.getElementById(${JSON.stringify("resume-" + first.id)}).click()`,
  );
  await until(
    () =>
      connection.evaluate(
        `!!document.querySelector('.viewer-overlay[role="alert"]')`,
      ),
    "font error recovery",
  );
  assert.match(
    await connection.evaluate(
      `document.querySelector('.viewer-overlay').textContent`,
    ),
    /Your saved resume is safe/,
  );
  assert.deepEqual(await invoke("open_resume", { id: first.id }), first);
  await capture("font-failure");
  denyFonts = false;
  await click("Try again");
  await ready();
  receipt.checks.push(
    "Font-loading failure is distinct from saved data; retry recovers without changing the native record",
  );
  receipt.checks.push(
    "Viewer and fit at 1280x800; all network requests outside embedded app origin blocked for page and PDF workers",
  );
  assert.ok(receipt.requests.length > 0);
  assert.deepEqual(
    receipt.requests.filter(
      (url) =>
        !["tauri.localhost", "ipc.localhost"].includes(new URL(url).hostname),
    ),
    [],
  );
  assert.deepEqual(receipt.errors, []);
  }
  receipt.status = "passed";
} catch (error) {
  receipt.status = "failed";
  receipt.failure = error.stack;
  try {
    receipt.pageAtFailure = await connection.evaluate(
      "({text:document.body.innerText,active:document.activeElement?.outerHTML})",
    );
    await capture("failure");
  } catch {
    /* The startup itself may have failed. */
  }
  throw error;
} finally {
  await fs.writeFile(
    path.join(output, "receipt.json"),
    JSON.stringify(receipt, null, 2),
  );
  await close();
  console.log(
    JSON.stringify(
      { status: receipt.status, checks: receipt.checks, output, root },
      null,
      2,
    ),
  );
}
