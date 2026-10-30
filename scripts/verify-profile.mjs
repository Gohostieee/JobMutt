import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { encode } from "fast-png";

/** The same app-to-repository journey, inside the real packaged Windows WebView. */
export async function verifyProfile({
  getConnection,
  click,
  invoke,
  until,
  capture,
  close,
  launch,
  receipt,
  root,
}) {
  const evaluate = (expression) => getConnection().evaluate(expression);
  const send = (method, params) => getConnection().send(method, params);
  async function fill(label, value, scope = "document") {
    await evaluate(
      "(() => { const scope = " +
        scope +
        "; const field = [...scope.querySelectorAll('input,textarea,select')].find(x => [...(x.labels || [])].some(l => l.textContent.trim() === " +
        JSON.stringify(label) +
        ")); if (!field) throw new Error('Missing field: ' + " +
        JSON.stringify(label) +
        "); field.focus(); Object.getOwnPropertyDescriptor(field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : field.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(field, " +
        JSON.stringify(value) +
        "); field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', {bubbles:true})); })()",
    );
  }
  async function saved() {
    await until(
      () =>
        evaluate(
          "[...document.querySelectorAll('.profile-savebar [role=status]')].some(x=>x.textContent==='Saved on this device')",
        ),
      "Profile saved",
    );
  }
  async function openProfile() {
    await click("Profile");
    await until(
      () => evaluate("!!document.getElementById('profile-name')"),
      "Profile fields",
    );
  }
  async function addSection(name) {
    await click("Add section");
    await click("Add " + name);
    await until(
      () =>
        evaluate(
          "!document.querySelector('[role=dialog]') && (document.activeElement.tagName==='INPUT'||document.activeElement.isContentEditable)",
        ),
      "new section field focus",
    );
  }
  async function noOverflow() {
    assert.equal(
      await evaluate("document.documentElement.scrollWidth > innerWidth"),
      false,
    );
  }
  assert.equal(await invoke("load_profile"), null);
  const fixture = JSON.parse(
    await fs.readFile("tests/fixtures/upstream-sample.json", "utf8"),
  );
  const resume = {
    version: 2,
    id: "00000000-0000-4000-8000-000000000004",
    name: "Unrelated saved resume",
    createdAt: "2026-10-24T12:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z",
    data: fixture,
  };
  await invoke("create_resume", { record: resume });
  const resumePath = path.join(root, "resumes", resume.id + ".json");
  const resumeBytes = await fs.readFile(resumePath);
  await openProfile();
  await evaluate("document.documentElement.classList.remove('dark')");
  assert.equal(
    await evaluate("document.getElementById('profile-name').value"),
    "",
  );
  await capture("profile-first-use-800x600");
  await fill("Full name", "Alex Example");
  await fill("Headline", "Product engineer");
  await fill("Email", "alex@example.com");
  await evaluate(
    "[...document.querySelectorAll('summary')].find(x=>x.textContent.startsWith('More details')).click()",
  );
  await fill("Main website URL", "https://example.com");
  const photo = path.join(root, "synthetic-photo.png");
  await fs.writeFile(
    photo,
    encode({
      width: 2,
      height: 2,
      data: new Uint8Array([
        40, 100, 70, 255, 40, 100, 70, 255, 40, 100, 70, 255, 40, 100, 70, 255,
      ]),
      channels: 4,
    }),
  );
  const { root: dom } = await send("DOM.getDocument", {});
  const { nodeId } = await send("DOM.querySelector", {
    nodeId: dom.nodeId,
    selector: 'input[type="file"]',
  });
  await send("DOM.setFileInputFiles", { nodeId, files: [photo] });
  await until(
    () =>
      evaluate(
        "!!document.querySelector('.profile-photo img') && !document.querySelector('.profile-form-fields').disabled",
      ),
    "photograph decoded",
  );
  await click("Add Work experience");
  await fill("Company", "Example Studio");
  await fill("Job title", "Engineer");
  await fill("Start date", "2022");
  await evaluate(
    "[...document.querySelectorAll('label')].find(x=>x.textContent.trim()==='Currently ongoing').querySelector('input').click()",
  );
  await click("Add bullet");
  assert.match(
    await evaluate("document.activeElement.labels[0].textContent"),
    /Bullet 1/,
  );
  await fill(
    "Bullet 1 for Engineer at Example Studio",
    "Built accessible tools.",
  );
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
  });
  await fill(
    "Bullet 2 for Engineer at Example Studio",
    "Documented the workflow.",
  );
  await click("Move bullet 2 for Engineer at Example Studio up");
  await click("Add another role at this company");
  await fill("Role title", "Senior engineer");
  await evaluate(
    "[...document.querySelectorAll('.profile-role button')].find(x=>x.textContent.trim()==='Add bullet').click()",
  );
  await fill(
    "Bullet 1 for Senior engineer at Example Studio",
    "Supported the next release.",
  );
  await click("Add experience");
  await fill(
    "Company",
    "Next chapter",
    "document.querySelector('.profile-entry:last-child')",
  );
  await addSection("Education");
  await fill("Institution", "Example College");
  await fill("Degree or qualification", "Certificate");
  await addSection("Projects");
  await fill("Project name", "Community toolkit");
  await evaluate(
    "(() => { const editor=document.querySelector('[contenteditable=true]'); editor.innerHTML='<p>Built <strong>useful</strong> tools.</p>'; editor.dispatchEvent(new InputEvent('input',{bubbles:true})); })()",
  );
  await click("Save profile");
  await saved();
  const first = await invoke("load_profile");
  assert.equal(first.data.basics.name, "Alex Example");
  assert.deepEqual(first.data.sections.experience.items[0].bullets, [
    "Documented the workflow.",
    "Built accessible tools.",
  ]);
  assert.equal(
    first.data.sections.experience.items[0].roles[0].bullets[0],
    "Supported the next release.",
  );
  assert.equal(first.data.sections.experience.items[1].company, "Next chapter");
  assert.equal(
    first.data.sections.education.items[0].school,
    "Example College",
  );
  assert.match(first.data.picture.url, /^data:image\/png;base64,/);
  assert.equal(
    first.data.sections.projects.items[0].description,
    "<p>Built <strong>useful</strong> tools.</p>",
  );
  assert.deepEqual(await fs.readFile(resumePath), resumeBytes);
  await fs.unlink(photo);
  receipt.checks.push(
    "Blank Profile; personal details and managed photograph; multiple experiences, keyboard bullet insertion/reorder, nested role, education and rich project content saved without changing the resume library",
  );

  await click("Personal details");
  await fill("Headline", "Unsaved change");
  await invoke("plugin:window|close", { label: "main" });
  await until(
    () => evaluate("!!document.querySelector('[role=dialog]')"),
    "native close guard",
  );
  await click("Keep editing");
  assert.equal(
    await evaluate("document.getElementById('profile-name').value"),
    "Alex Example",
  );
  await click("Discard changes");
  await evaluate(
    "[...document.querySelectorAll('[role=dialog] button')].find(x=>x.textContent==='Discard changes').click()",
  );
  await saved();
  await close(true);
  await launch();
  await openProfile();
  assert.deepEqual(await invoke("load_profile"), first);
  await evaluate(
    "[...document.querySelectorAll('summary')].find(x=>x.textContent.startsWith('More details')).click()",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.profile-photo img').complete && document.querySelector('.profile-photo img').naturalWidth>0",
    ),
    true,
  );
  receipt.checks.push(
    "Real executable closed/relaunched offline; saved Profile and order unchanged; photo survives deleting source file; normal window-close request protects unsaved draft",
  );
  await evaluate("window.scrollTo(0,0)");
  await noOverflow();
  await capture("profile-saved-800x600");
  await evaluate(
    "[...document.querySelectorAll('.profile-navigation nav button')].find(x=>x.querySelector('span')?.textContent==='Work experience').click()",
  );
  await evaluate(
    "document.querySelector('.profile-entry-toggle').click(); window.scrollTo(0,0)",
  );
  await capture("profile-experience-800x600");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await noOverflow();
  await evaluate("document.documentElement.classList.remove('dark')");
  await capture("profile-experience-1280x800");
  await evaluate("document.documentElement.classList.add('dark')");
  await capture("profile-experience-dark-1280x800");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await noOverflow();
  await capture("profile-experience-320");
  await click("Add section");
  await capture("profile-add-section-320");
  assert.equal(
    await evaluate(
      "(() => {const r=document.querySelector('[role=dialog]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()",
    ),
    true,
  );
  await click("Close");
  receipt.checks.push(
    "Profile layout at 800x600, 1280x800, and 320px; dark theme; section dialog remains on screen; no horizontal page overflow",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 800,
    height: 600,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate("document.documentElement.classList.remove('dark')");

  // Manage the saved image entirely through the UI, including failure and discard.
  await click("Personal details");
  await evaluate(
    "[...document.querySelectorAll('summary')].find(x=>x.textContent.startsWith('More details')).click()",
  );
  const replacementPath = path.join(root, "replacement.png");
  await fs.writeFile(
    replacementPath,
    encode({
      width: 1,
      height: 1,
      data: new Uint8Array([100, 40, 80, 255]),
      channels: 4,
    }),
  );
  async function choose(file) {
    const { root: dom } = await send("DOM.getDocument", {});
    const { nodeId } = await send("DOM.querySelector", {
      nodeId: dom.nodeId,
      selector: 'input[type="file"]',
    });
    await send("DOM.setFileInputFiles", { nodeId, files: [file] });
    await until(
      () =>
        evaluate("!document.querySelector('.profile-form-fields').disabled"),
      "image processing completed",
    );
  }
  await choose(replacementPath);
  await until(
    () =>
      evaluate("document.querySelector('.profile-photo img').naturalWidth===1"),
    "replacement image preview",
  );
  await click("Discard changes");
  await evaluate(
    "[...document.querySelectorAll('[role=dialog] button')].find(x=>x.textContent==='Discard changes').click()",
  );
  await saved();
  await evaluate(
    "[...document.querySelectorAll('summary')].find(x=>x.textContent.startsWith('More details')).click()",
  );
  assert.equal(
    await evaluate("document.querySelector('.profile-photo img').src"),
    first.data.picture.url,
  );
  const invalidPath = path.join(root, "broken.png");
  await fs.writeFile(invalidPath, "not a picture");
  await choose(invalidPath);
  await until(
    () =>
      evaluate(
        "document.querySelector('.profile-photo [role=alert]')?.textContent.includes('could not be opened')",
      ),
    "invalid image feedback",
  );
  assert.equal(
    await evaluate("document.querySelector('.profile-photo img').src"),
    first.data.picture.url,
  );
  await choose(replacementPath);
  await until(
    () =>
      evaluate("document.querySelector('.profile-photo img').naturalWidth===1"),
    "replacement image",
  );
  await click("Save profile");
  await saved();
  assert.notEqual(
    (await invoke("load_profile")).data.picture.url,
    first.data.picture.url,
  );
  await click("Remove photograph");
  await click("Save profile");
  await saved();
  assert.equal((await invoke("load_profile")).data.picture.url, "");
  receipt.checks.push(
    "Photograph replacement, discard, invalid image recovery, saved replacement and saved removal",
  );

  // A long saved profile remains practical: only expanded entries mount fields.
  await click("My jobs");
  const previous = await invoke("load_profile");
  const long = structuredClone(previous);
  long.data.sections.experience.items = Array.from(
    { length: 50 },
    (_, index) => ({
      ...structuredClone(first.data.sections.experience.items[0]),
      id: randomUUID(),
      company: "Example company " + (index + 1),
      roles: [],
      bullets: Array.from(
        { length: 20 },
        (_, bullet) =>
          "Contribution " + (bullet + 1) + " for company " + (index + 1) + ".",
      ),
    }),
  );
  await invoke("save_profile", { candidate: long, previous });
  await openProfile();
  await evaluate(
    "[...document.querySelectorAll('.profile-navigation nav button')].find(x=>x.querySelector('span')?.textContent==='Work experience').click()",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('.profile-entry').length"),
    50,
  );
  assert.equal(
    await evaluate("document.querySelectorAll('textarea').length"),
    0,
  );
  await evaluate("document.querySelector('.profile-entry-toggle').click()");
  assert.equal(
    await evaluate("document.querySelectorAll('textarea').length"),
    20,
  );
  await fill(
    "Bullet 20 for Engineer at Example company 1",
    "A retained final contribution.",
  );
  await click("Move bullet 20 for Engineer at Example company 1 up");
  await click("Save profile");
  await saved();
  const longSaved = await invoke("load_profile");
  assert.equal(longSaved.data.sections.experience.items.length, 50);
  assert.equal(
    longSaved.data.sections.experience.items[0].bullets[18],
    "A retained final contribution.",
  );
  assert.deepEqual(
    longSaved.data.sections.experience.items.slice(1),
    long.data.sections.experience.items.slice(1),
  );
  await noOverflow();
  await evaluate(
    "document.querySelector('.profile-bullets').scrollIntoView({block:'start'})",
  );
  await capture("profile-long-career-bullets-800x600");
  receipt.checks.push(
    "50 experiences with 20 bullets each plus other sections: expand, edit, reorder, save, preserve untouched entries and avoid page overflow",
  );

  // Real keyboard events complete an edit and save without activating controls by mouse.
  await click("My jobs");
  async function key(key, code, windowsVirtualKeyCode) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode,
      ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode,
    });
  }
  async function tabTo(expression) {
    for (let index = 0; index < 90; index++) {
      if (await evaluate(expression)) return;
      await key("Tab", "Tab", 9);
    }
    throw new Error("Keyboard destination was unreachable: " + expression);
  }
  await tabTo("document.activeElement.textContent==='Profile'");
  await key("Enter", "Enter", 13);
  await until(
    () => evaluate("!!document.getElementById('profile-name')"),
    "keyboard Profile navigation",
  );
  await tabTo("document.activeElement.id==='profile-name'");
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "a",
    code: "KeyA",
    windowsVirtualKeyCode: 65,
    modifiers: 2,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "a",
    code: "KeyA",
    windowsVirtualKeyCode: 65,
    modifiers: 2,
  });
  await send("Input.insertText", { text: "Keyboard edited name" });
  await tabTo("document.activeElement.textContent==='Save profile'");
  await key("Enter", "Enter", 13);
  await saved();
  assert.equal(
    (await invoke("load_profile")).data.basics.name,
    "Keyboard edited name",
  );
  receipt.checks.push(
    "Keyboard-only Profile navigation, personal-details editing, tab order and Save profile",
  );

  const sourceProfile = await invoke("load_profile");
  // Relaunching the resume library earlier canonicalizes the upstream resume
  // fixture. Compare the multi-profile journey against that settled snapshot.
  const profileResumeBytes = await fs.readFile(resumePath);
  await click("New profile");
  await fill("Profile name", "Design", "document.querySelector('[role=dialog]')");
  await click("Create profile");
  await until(() => evaluate("!document.querySelector('[role=dialog]') && document.getElementById('profile-label').value==='Design'"), "new named profile");
  const design = await invoke("load_profile");
  assert.notEqual(design.id, sourceProfile.id);
  assert.equal(design.data.basics.name, "");
  assert.equal(design.data.sections.experience.items.length, 0);
  await fill("Full name", "Jamie Designer");
  await fill("Profile name", "Product design");
  await fill("Current profile", sourceProfile.id);
  await click("Keep editing");
  assert.equal(await evaluate("document.getElementById('profile-name').value"), "Jamie Designer");
  await fill("Current profile", sourceProfile.id);
  await click("Save and switch");
  await until(() => evaluate("document.getElementById('active-profile').value===" + JSON.stringify(sourceProfile.id)), "saved and switched profile");
  assert.deepEqual(await invoke("load_profile"), sourceProfile);
  await fill("Current profile", design.id);
  await until(() => evaluate("document.getElementById('profile-name').value==='Jamie Designer'"), "isolated second profile");
  await fill("Full name", "Discard this draft");
  await fill("Current profile", sourceProfile.id);
  await click("Discard and switch");
  await until(() => evaluate("document.getElementById('active-profile').value===" + JSON.stringify(sourceProfile.id)), "discarded draft and switched");
  await fill("Current profile", design.id);
  await until(() => evaluate("document.getElementById('profile-name').value==='Jamie Designer'"), "discard left saved second profile intact");
  await evaluate("window.scrollTo(0,0)");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await noOverflow();
  await capture("profiles-switcher-1280x800");
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 740, deviceScaleFactor: 1, mobile: false });
  await noOverflow();
  await capture("profiles-switcher-320");
  await click("New profile");
  await capture("profiles-create-320");
  await click("Cancel");
  await close();
  await launch();
  await openProfile();
  assert.equal(await evaluate("document.getElementById('active-profile').value"), design.id);
  assert.equal(await evaluate("document.getElementById('profile-label').value"), "Product design");
  assert.equal(await evaluate("document.getElementById('profile-name').value"), "Jamie Designer");
  const collection = await invoke("list_profiles");
  assert.equal(collection.profiles.length, 2);
  assert.deepEqual(collection.profiles.find(profile => profile.id === sourceProfile.id), sourceProfile);
  assert.deepEqual(await fs.readFile(resumePath), profileResumeBytes);
  receipt.checks.push("Multiple named Profiles: blank creation, rename, isolated content, keep editing/save/discard before switching, 1280px/320px controls, and selected Profile restored after native close/relaunch; original Profile and saved resume preserved");

  // Exercise the browser repository with real Web Locks in two same-origin contexts.
  // Build only the existing repository module; this test bundle is never shipped.
  const { build } = await import("vite");
  const { aliases } = await import("../aliases.ts");
  const built = await build({
    configFile: false,
    logLevel: "silent",
    resolve: { alias: aliases },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.resolve("src/profile/repository.ts"),
        name: "ProfileBrowserTest",
        formats: ["iife"],
      },
    },
  });
  const code = (Array.isArray(built) ? built[0] : built).output.find(
    (file) => file.type === "chunk",
  ).code;
  await evaluate(
    "(() => { window.profileTestFrames = [document.createElement('iframe'), document.createElement('iframe')]; for (const frame of profileTestFrames) { frame.hidden=true; document.body.append(frame); frame.contentWindow.eval(" +
      JSON.stringify(code) +
      "); } })()",
  );
  await evaluate(
    "(() => { const frame=profileTestFrames[0].contentWindow; return new Promise(ready => { window.profileTestHeld=frame.navigator.locks.request(frame.ProfileBrowserTest.profileStorageKey,()=>new Promise(release=>{window.profileTestRelease=release;ready();})); }); })()",
  );
  await evaluate(
    "(() => { const first=profileTestFrames[0].contentWindow, second=profileTestFrames[1].contentWindow; const a=" +
      JSON.stringify(first) +
      ", b=structuredClone(a); b.id=crypto.randomUUID(); window.profileBrowserResult=Promise.allSettled([first.ProfileBrowserTest.createBrowserProfileRepository(first.localStorage).save(a,null),second.ProfileBrowserTest.createBrowserProfileRepository(second.localStorage).save(b,null)]); })()",
  );
  assert.equal(
    await evaluate(
      "localStorage.getItem(profileTestFrames[0].contentWindow.ProfileBrowserTest.profileStorageKey)",
    ),
    null,
  );
  await evaluate("profileTestRelease(); profileTestHeld");
  const races = await evaluate(
    "profileBrowserResult.then(results=>results.map(x=>x.status))",
  );
  assert.deepEqual(races.sort(), ["fulfilled", "rejected"]);
  await evaluate("for (const frame of profileTestFrames) frame.remove()");
  receipt.checks.push(
    "Browser repository: actual Web Locks block writes held by another context, and concurrent first saves preserve one winner without overwrite",
  );
  assert.deepEqual(receipt.errors, []);
}
