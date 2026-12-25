import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";

const PLANS_KEY = "acta-diurna.plans.v1";
const ACTIVITIES_KEY = "acta-diurna.activities.v1";
const LEGACY_KEY = "training-planner.scheduled-activities.v1";
const STONES_KEY = "acta-diurna.stones.v1";
const DRAFT_KEY = "acta-diurna.draft.v1";
const FIRE_KEY = "acta-diurna.fire.v1";
const source = (file) => readFileSync(new URL(`../src/scripts/${file}`, import.meta.url), "utf8");
const appSource = [
  source("locale.js").replace("export { locales, messages, translate };", ""),
  `const domain = (() => { ${source("domain.js").replace("export const", "const")} return plannerDomain; })();`,
  source("weekly-summary.js").replace("export { renderWeeklySummary };", ""),
  source("app.js").replace(/^import .*;\r?$/gm, ""),
  "({state,domain,locales,messages,t,changeLocale,landings,render,readRoute,createBackup,parseBackup,isValidPlan,migrateLegacyPlans,formatTime,getUpcomingPlan,pruneCooledFireLogs})",
].join("\n");
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function createBrowser() {
  const values = new Map();
  const queues = new Map();
  const browser = {
    values, writes: [], downloads: [], lockRequests: [], failWrites: false,
    failKeys: new Set(), blockedReads: new Set(),
    localStorage: {
      getItem(key) {
        if (browser.blockedReads.has(key)) throw new Error("Read unavailable");
        return values.get(key) ?? null;
      },
      setItem(key, value) {
        browser.writes.push({ key, value });
        if (browser.failWrites || browser.failKeys.has(key)) throw new Error("Storage quota exceeded");
        values.set(key, value);
      },
    },
    locks: {
      request(key, options, callback) {
        browser.lockRequests.push({ key, mode: options.mode });
        const result = (queues.get(key) ?? Promise.resolve()).then(callback);
        queues.set(key, result.catch(() => {}));
        return result;
      },
    },
  };
  return browser;
}

function openTab(browser, initialTime = "2026-12-07T09:00:00") {
  let now = new Date(initialTime).getTime();
  const windowEvents = new Map();
  const documentEvents = new Map();
  const appEvents = new Map();
  class Element {
    constructor(dataset = {}) { this.dataset = dataset; this.disabled = false; this.id = ""; }
    closest() { return this; }
    focus() { document.activeElement = this; }
    setAttribute(name, value) { this[name] = value; }
    removeAttribute(name) { delete this[name]; }
    querySelector(selector) { const element = new Element(); if (selector.startsWith("#")) element.id = selector.slice(1); return element; }
    querySelectorAll() { return []; }
  }
  class Form extends Element {}
  class Textarea extends Element {}
  class DownloadBlob { constructor(parts, options) { this.parts = parts; this.type = options.type; } }
  const objectUrls = new Map();
  const root = new Element();
  root.addEventListener = (name, listener) => {
    const listeners = appEvents.get(name) ?? [];
    listeners.push(listener);
    appEvents.set(name, listeners);
  };
  const dispatchApp = (name, event) => Promise.all((appEvents.get(name) ?? []).map((listener) => listener(event)));
  const status = new Element();
  const closingLine = new Element();
  const metadata = new Element();
  const document = {
    documentElement: new Element(), body: new Element(), activeElement: null, visibilityState: "visible",
    querySelector: (selector) => selector === "#app" ? root : selector === 'meta[name="description"]' ? metadata : status,
    getElementById: (id) => id === "site-closing-line" ? closingLine : null,
    createElement: () => {
      const element = new Element();
      element.click = () => {
        const blob = objectUrls.get(element.href);
        browser.downloads.push({ name: element.download, text: blob.parts.join(""), type: blob.type });
      };
      return element;
    },
    addEventListener: (name, listener) => documentEvents.set(name, listener),
  };
  const window = {
    localStorage: browser.localStorage, location: { hash: "#home" },
    history: {
      replaceState(data, title, hash) { window.location.hash = hash; },
      pushState(data, title, hash) { window.location.hash = hash; },
    },
    addEventListener: (name, listener) => windowEvents.set(name, listener),
    scrollTo() {}, setInterval() {}, setTimeout() {},
  };
  let nextId = 0;
  const tabId = openTab.nextTab = (openTab.nextTab ?? 0) + 1;
  const errors = [];
  const globals = {
    window, document, Blob: DownloadBlob,
    URL: {
      createObjectURL(blob) { const url = `blob:test-${objectUrls.size}`; objectUrls.set(url, blob); return url; },
      revokeObjectURL(url) { objectUrls.delete(url); },
    },
    navigator: { locks: browser.locks }, console: { error: (...args) => errors.push(args) },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    crypto: { randomUUID: () => `test-${tabId}-${++nextId}` },
    HTMLElement: Element, Element, HTMLButtonElement: Element, HTMLInputElement: Element,
    HTMLSelectElement: Element, HTMLTextAreaElement: Textarea, HTMLFormElement: Form,
    FormData: class { constructor(form) { this.form = form; } get(key) { return this.form.data[key] ?? null; } },
  };
  const tab = runInNewContext(appSource, globals, { filename: "app-under-test.js" });
  function submit(id, data) {
    const form = new Form(); form.id = id; form.data = data;
    return dispatchApp("submit", { target: form, preventDefault() {} });
  }
  return Object.assign(tab, {
    root, status, closingLine, errors, globals,
    setTime(value) { now = new Date(value).getTime(); },
    click(action, dataset = {}) { return dispatchApp("click", { target: new Element({ action, ...dataset }) }); },
    submit(text) { return submit("stone-form", { text }); },
    submitFire(text) { return submit("fire-log-form", { text }); },
    submitPlan(fields = {}) { return submit("plan-form", { title: "A plan", date: "2026-12-07", time: "", notes: "", ...fields }); },
    input(text) { const control = new Textarea(); control.id = "stone-text"; control.value = text; return dispatchApp("input", { target: control }); },
    inputPlan(field, value) {
      const control = field === "notes" ? new Textarea({ planField: field }) : new Element({ planField: field });
      control.id = `plan-${field}`; control.value = value;
      return dispatchApp("input", { target: control });
    },
    chooseBackup(text, name = "backup.json") {
      const control = new Element(); control.id = "backup-file";
      control.files = text === undefined ? [] : [{ name, text: async () => { if (text instanceof Error) throw text; return text; } }];
      return dispatchApp("change", { target: control });
    },
    fire(name, event = {}) { return windowEvents.get(name)?.(event); },
    show(screen) { tab.state.screen = screen; tab.render(); },
  });
}

const saved = (browser, key) => JSON.parse(browser.values.get(key) ?? '{"items":[]}').items;
function store(browser, key, items) { browser.values.set(key, JSON.stringify({ version: 1, items })); }
function plan(id, overrides = {}) { return { id, title: `Plan ${id}`, date: "2026-12-07", time: "10:30", notes: "", ...overrides }; }
function activity(id, overrides = {}) { return { id, title: `Activity ${id}`, notes: "", ...overrides }; }
function activityBackup(activities = [], plans = [], stones = [], kept = null) {
  return JSON.stringify({ ...JSON.parse(backup(plans, stones, kept)), version: 3, activities });
}
function stone(id, text = id) { return { id, kind: "own", sourceId: null, text, createdAt: "2026-12-07T09:00:00.000Z" }; }
function checkpoint(text = "A checkpoint") { return { id: "draft", text, savedAt: "2026-12-07T09:00:00.000Z" }; }
function legacy(activityId = "walk", time = "10:30", date = "2026-12-07") { return { slotId: `${date}|${time}`, date, time, activityId }; }
function backup(plans = [], stones = [], kept = null) {
  return JSON.stringify({ format: "acta-diurna-backup", version: 2, exportedAt: "2026-12-07T09:00:00.000Z", plans, stones, checkpoint: kept, sources: [] });
}
function writingBackup(stones = [], kept = null) {
  return JSON.stringify({ format: "acta-diurna-writing", version: 1, exportedAt: "2026-12-07T09:00:00.000Z", stones, checkpoint: kept, sources: [] });
}
const visibleText = (html) => html.replace(/<[^>]*>/g, " ")
  .replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[entity])
  .replace(/\s+/g, " ").trim();
function assertUnloadWarning(tab, expected) {
  let prevented = false;
  tab.fire("beforeunload", { preventDefault() { prevented = true; } });
  assert.equal(prevented, expected);
}

for (const locale of ["en", "sv"]) {
  test(`${locale}: general planner saves arbitrary words with an optional time and notes`, async () => {
    const browser = createBrowser(); browser.values.set("acta-diurna.locale.v1", locale);
    const tab = openTab(browser); tab.show("planner");
    const fields = { title: "  Draw a plupp 中文 𝄞  ", date: "2026-12-08", time: "", notes: "First line\n  keep these spaces." };
    await tab.submitPlan(fields);
    const [item] = saved(browser, PLANS_KEY);
    assert.deepEqual({ ...item, id: "id" }, { id: "id", ...fields, time: null });
    assert.equal(tab.state.planDraft.title, "");
    assert.equal(tab.state.storageWarning, null);
    assert.ok(tab.status.textContent.includes(fields.title));
    assert.equal(openTab(browser).state.plans[0].id, item.id);
    assertUnloadWarning(tab, false);
  });
  test(`${locale}: every screen renders without missing translations`, () => {
    const browser = createBrowser(); browser.values.set("acta-diurna.locale.v1", locale);
    store(browser, PLANS_KEY, [plan("one", { time: null, notes: "Keep these words" })]);
    const tab = openTab(browser);
    for (const screen of ["home", "planner", "pile", "write", "paths", "fire"]) {
      tab.show(screen);
      assert.doesNotMatch(tab.root.innerHTML, /\b(?:planner|plan|plans|backup|week|notice|warning)\.[A-Za-z]|\{(?:count|title|date|time)\}/);
    }
    assert.equal(tab.closingLine.textContent, tab.t("app.footer"));
    assert.equal(tab.formatTime("16:30"), "16:30");
  });
}

test("fresh startup and a new empty planner write no collections", async () => {
  const browser = createBrowser(); const tab = openTab(browser); await settle(); tab.show("planner");
  assert.equal(browser.writes.length, 0);
  assert.deepEqual(plain(tab.state.plans), []);
  assert.match(tab.root.innerHTML, /id="plan-form"/);
  assert.doesNotMatch(tab.root.innerHTML, /show-times|select-activity|context-equipment|Reset sample/);
});

test("typing, navigation and language changes preserve both unfinished forms without autosave", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner");
  await tab.inputPlan("title", "A private plan 中文"); await tab.inputPlan("notes", "Still unfinished");
  await tab.click("navigate", { screen: "write" }); await tab.input("A separate unfinished stone");
  tab.changeLocale("sv"); await tab.click("navigate", { screen: "planner" });
  assert.equal(tab.state.planDraft.title, "A private plan 中文"); assert.equal(tab.state.draft, "A separate unfinished stone");
  assert.equal(browser.values.has(PLANS_KEY), false); assert.equal(browser.values.has(STONES_KEY), false);
  assertUnloadWarning(tab, true);
  assert.ok(browser.writes.every(({ key }) => key === "acta-diurna.locale.v1"));
});

test("general plans have independent identities even at the same date and time", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner");
  await tab.submitPlan({ title: "One", time: "10:30" }); await tab.submitPlan({ title: "Two", time: "10:30" });
  const plans = saved(browser, PLANS_KEY); assert.equal(plans.length, 2); assert.notEqual(plans[0].id, plans[1].id);
});

test("untimed plans remain upcoming throughout their date and earlier plans are not completion records", () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("today", { time: null }), plan("past", { date: "2026-12-06", time: null }), plan("elapsed", { time: "08:00" })]);
  const tab = openTab(browser, "2026-12-07T23:00:00"); tab.show("planner");
  assert.equal(tab.getUpcomingPlan().id, "today"); assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("plans.earlierNote")));
  tab.setTime("2026-12-08T00:00:00"); tab.fire("focus"); assert.equal(tab.getUpcomingPlan(), null);
});

test("the current local week count excludes adjacent weeks and supports more than seven plans", () => {
  const tab = openTab(createBrowser());
  const plans = [...Array.from({ length: 10 }, (_, index) => plan(String(index))), plan("before", { date: "2026-12-06" }), plan("after", { date: "2026-12-14" })];
  assert.equal(tab.domain.getWeeklyPlanCount(plans), 10);
  assert.equal(tab.domain.localDateKey(tab.domain.startOfWeek(new tab.globals.Date("2026-12-13T23:59:59"))), "2026-12-07");
});

test("saving and removal update the week, upcoming preview and home without placing counts on Home", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner");
  await tab.submitPlan({ title: "Visit the stand", time: "11:00" });
  assert.ok(tab.root.innerHTML.includes(tab.t("week.one"))); assert.match(tab.root.innerHTML, /week-calendar__marker is-active/);
  tab.show("home"); assert.match(tab.root.innerHTML, /Visit the stand/); assert.doesNotMatch(tab.root.innerHTML, /weekly-summary|saved-plans/);
  tab.show("planner"); await tab.click("remove-plan", { planId: saved(browser, PLANS_KEY)[0].id }); await tab.click("confirm-plan-removal");
  assert.equal(saved(browser, PLANS_KEY).length, 0); assert.ok(tab.root.innerHTML.includes(tab.t("week.many", { count: 0 })));
});

test("invalid entries change nothing and retain their original fields", async () => {
  for (const fields of [{ title: " " }, { title: "x".repeat(161) }, { date: "2026-02-30" }, { date: "2026-2-07" }, { time: "25:00" }, { time: "9:00" }, { notes: "x".repeat(4001) }]) {
    const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); await tab.submitPlan(fields);
    assert.equal(browser.values.has(PLANS_KEY), false); assert.equal(tab.state.storageWarning, "warning.planInvalid");
    for (const [field, value] of Object.entries(fields)) assert.equal(tab.state.planDraft[field], value);
  }
});

test("titles, notes and imported identities are escaped in all planner HTML", async () => {
  const browser = createBrowser(); const item = plan('id" onclick="alert(1)', { title: '<img src=x onerror=alert(1)>', notes: '</p><script>alert(1)</script>\n原文' });
  store(browser, PLANS_KEY, [item]); const tab = openTab(browser); tab.show("planner");
  assert.match(tab.root.innerHTML, /&lt;img src=x/); assert.match(tab.root.innerHTML, /&lt;script&gt;/);
  assert.doesNotMatch(tab.root.innerHTML, /<script>|<img src=x|data-plan-id="id" onclick/);
  await tab.click("remove-plan", { planId: item.id }); assert.doesNotMatch(tab.root.innerHTML, /<script>|<img src=x/);
  tab.show("home"); assert.doesNotMatch(tab.root.innerHTML, /<img src=x/);
});

test("failed saves preserve stored plans and unfinished fields, then retry safely", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("planner");
  browser.failWrites = true; await tab.submitPlan({ title: "Keep these words", notes: "A note" });
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("existing")]); assert.equal(tab.state.planDraft.title, "Keep these words");
  assert.equal(tab.state.storageWarning, "warning.planSave"); assertUnloadWarning(tab, true);
  browser.failWrites = false; await tab.submitPlan({ title: "Keep these words", notes: "A note" }); assert.equal(saved(browser, PLANS_KEY).length, 2);
});

test("unavailable locking refuses plan saves without losing fields", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); tab.globals.navigator.locks = undefined;
  await tab.submitPlan({ title: "Not safely saved" }); assert.equal(browser.values.has(PLANS_KEY), false);
  assert.equal(tab.state.storageWarning, "warning.planLock"); assert.equal(tab.state.planDraft.title, "Not safely saved");
});

test("malformed stored plans are not replaced and cannot yield an incomplete backup", async () => {
  const browser = createBrowser(); browser.values.set(PLANS_KEY, "not-json"); const tab = openTab(browser); tab.show("planner");
  await tab.submitPlan({ title: "Don't overwrite" }); await tab.click("export-backup");
  assert.equal(browser.values.get(PLANS_KEY), "not-json"); assert.equal(browser.writes.length, 0); assert.equal(browser.downloads.length, 0);
  assert.equal(tab.state.backupWarning, "backup.unreadable"); assert.ok(tab.root.innerHTML.includes(tab.t("plans.unavailable")));
  assert.doesNotMatch(tab.root.innerHTML, /0 plans this week|Nothing coming up/);
});

test("two already-open tabs saving concurrently retain both plans", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); first.show("planner"); second.show("planner");
  await Promise.all([first.submitPlan({ title: "First" }), second.submitPlan({ title: "Second" })]);
  assert.deepEqual(saved(browser, PLANS_KEY).map(({ title }) => title).sort(), ["First", "Second"]);
});

test("a pending save blocks double submission and rereads after taking its lock", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); let release;
  const hold = browser.locks.request(PLANS_KEY, {}, () => new Promise((resolve) => { release = resolve; })); await Promise.resolve();
  const first = tab.submitPlan({ title: "One submission" }); assert.equal(tab.state.saving, true); assertUnloadWarning(tab, true);
  await tab.submitPlan({ title: "A duplicate" }); store(browser, PLANS_KEY, [plan("newer")]); release(); await Promise.all([hold, first]);
  assert.equal(saved(browser, PLANS_KEY).length, 2); assert.equal(saved(browser, PLANS_KEY)[1].title, "One submission"); assert.equal(tab.state.saving, false);
});

test("storage refresh preserves unfinished planner and writing fields", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); await tab.inputPlan("title", "Still typing");
  store(browser, PLANS_KEY, [plan("new")]); tab.fire("storage", { storageArea: browser.localStorage, key: PLANS_KEY });
  assert.equal(tab.state.planDraft.title, "Still typing"); assert.match(tab.root.innerHTML, /value="Still typing"/);
  tab.show("write"); await tab.input("Own unfinished words"); store(browser, PLANS_KEY, [plan("new"), plan("another")]);
  tab.fire("storage", { storageArea: browser.localStorage, key: PLANS_KEY }); assert.equal(tab.state.draft, "Own unfinished words");
});

test("removal cancellation writes nothing and confirmation preserves every other collection", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("one"), plan("two")]); store(browser, STONES_KEY, [stone("mine")]); store(browser, DRAFT_KEY, [checkpoint()]);
  const tab = openTab(browser); tab.show("planner"); const before = [...browser.values];
  await tab.click("remove-plan", { planId: "one" }); await tab.click("cancel-plan-removal"); assert.deepEqual([...browser.values], before);
  await tab.click("remove-plan", { planId: "one" }); await tab.click("confirm-plan-removal");
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("two")]); assert.deepEqual(saved(browser, STONES_KEY), [stone("mine")]); assert.deepEqual(saved(browser, DRAFT_KEY), [checkpoint()]);
});

test("stale removal refuses a changed target and preserves unrelated additions", async () => {
  for (const changed of [{ title: "Changed" }, { notes: "Changed" }, { date: "2026-12-08" }, { time: null }]) {
    const browser = createBrowser(); store(browser, PLANS_KEY, [plan("target")]); const tab = openTab(browser); tab.show("planner");
    await tab.click("remove-plan", { planId: "target" }); const newer = [plan("target", changed), plan("another")]; store(browser, PLANS_KEY, newer);
    await tab.click("confirm-plan-removal"); assert.deepEqual(saved(browser, PLANS_KEY), newer); assert.equal(browser.writes.length, 0);
    assert.equal(tab.state.storageWarning, "warning.planChanged"); assert.equal(tab.state.removingPlan, null);
  }
});

test("a stale missing removal is a no-write success", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("target")]); const tab = openTab(browser); tab.show("planner");
  await tab.click("remove-plan", { planId: "target" }); store(browser, PLANS_KEY, []); await tab.click("confirm-plan-removal");
  assert.equal(browser.writes.length, 0); assert.equal(tab.status.textContent, tab.t("notice.planAlreadyRemoved"));
});

test("a queued removal keeps a concurrently added plan and its unsaved form", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("target")]); const tab = openTab(browser); tab.show("planner"); await tab.inputPlan("notes", "Keep this draft");
  await tab.click("remove-plan", { planId: "target" }); let release;
  const hold = browser.locks.request(PLANS_KEY, {}, () => new Promise((resolve) => { release = resolve; })); await Promise.resolve();
  const removing = tab.click("confirm-plan-removal"); store(browser, PLANS_KEY, [plan("target"), plan("new")]); release(); await Promise.all([hold, removing]);
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("new")]); assert.equal(tab.state.planDraft.notes, "Keep this draft");
});

test("failed removal retains the record and can be retried", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("target")]); const tab = openTab(browser); tab.show("planner");
  await tab.click("remove-plan", { planId: "target" }); browser.failWrites = true; await tab.click("confirm-plan-removal");
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("target")]); assert.equal(tab.state.removingPlan.id, "target");
  browser.failWrites = false; await tab.click("confirm-plan-removal"); assert.deepEqual(saved(browser, PLANS_KEY), []);
});

test("navigation and history cancel removal without saving unfinished entries", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("one")]); const tab = openTab(browser); tab.show("planner"); await tab.inputPlan("title", "Unsaved");
  await tab.click("remove-plan", { planId: "one" }); await tab.click("navigate", { screen: "home" }); assert.equal(tab.state.removingPlan, null);
  tab.globals.window.location.hash = "#planner"; tab.fire("popstate"); assert.equal(tab.state.planDraft.title, "Unsaved"); assert.equal(browser.writes.length, 0);
});

for (const locale of ["en", "sv"]) {
  test(`${locale}: migration preserves every legacy activity, date, time and original collection`, async () => {
    const browser = createBrowser(); browser.values.set("acta-diurna.locale.v1", locale);
    const originals = ["cycle", "walk", "cross-trainer", "bodyweight"].map((id, index) => legacy(id, `${10 + index}:30`)); store(browser, LEGACY_KEY, originals);
    const raw = browser.values.get(LEGACY_KEY); const tab = openTab(browser); await settle();
    const converted = saved(browser, PLANS_KEY); assert.equal(converted.length, 4); assert.equal(browser.values.get(LEGACY_KEY), raw);
    for (let index = 0; index < originals.length; index++) {
      assert.equal(converted[index].id, `legacy:${originals[index].slotId}`); assert.equal(converted[index].date, originals[index].date);
      assert.equal(converted[index].time, originals[index].time); assert.equal(converted[index].title, tab.domain.getLegacyActivityTitle(originals[index].activityId, locale));
    }
    assert.ok(browser.writes.every(({ key }) => key === PLANS_KEY)); assert.equal(tab.state.plansMigrating, false);
  });
}

test("concurrent migrations use stable IDs and write the new collection once", async () => {
  const browser = createBrowser(); store(browser, LEGACY_KEY, [legacy()]); const first = openTab(browser); const second = openTab(browser); await settle();
  assert.equal(saved(browser, PLANS_KEY).length, 1); assert.equal(browser.writes.length, 1);
  assert.deepEqual(plain(first.state.plans), plain(second.state.plans));
});

test("migration waits for the original writer's lock and reads its final plans", async () => {
  const browser = createBrowser(); store(browser, LEGACY_KEY, [legacy()]); let release;
  const hold = browser.locks.request(LEGACY_KEY, {}, () => new Promise((resolve) => { release = resolve; })); await Promise.resolve();
  const tab = openTab(browser); assert.equal(tab.state.plansMigrating, true); assert.equal(browser.values.has(PLANS_KEY), false);
  store(browser, LEGACY_KEY, [legacy(), legacy("cycle", "11:30")]); release(); await hold; await settle(); assert.equal(saved(browser, PLANS_KEY).length, 2);
});

test("an existing new collection, including an empty one, is authoritative", async () => {
  for (const items of [[], [plan("new")]]) {
    const browser = createBrowser(); store(browser, PLANS_KEY, items); browser.values.set(LEGACY_KEY, "not-json"); const tab = openTab(browser); await settle();
    assert.deepEqual(plain(tab.state.plans), items); assert.equal(browser.writes.length, 0);
  }
});

test("removing the last migrated plan does not resurrect it on reload", async () => {
  const browser = createBrowser(); store(browser, LEGACY_KEY, [legacy()]); const tab = openTab(browser); await settle(); tab.show("planner");
  await tab.click("remove-plan", { planId: saved(browser, PLANS_KEY)[0].id }); await tab.click("confirm-plan-removal");
  assert.deepEqual(plain(openTab(browser).state.plans), []); assert.equal(saved(browser, LEGACY_KEY).length, 1);
});

test("invalid legacy records and duplicate slots are left untouched", async () => {
  for (const items of [[{ ...legacy(), activityId: "unknown" }], [{ ...legacy(), date: "2026-02-30" }], [legacy(), legacy()]]) {
    const browser = createBrowser(); store(browser, LEGACY_KEY, items); const raw = browser.values.get(LEGACY_KEY); const tab = openTab(browser); await settle();
    assert.equal(browser.values.get(LEGACY_KEY), raw); assert.equal(browser.values.has(PLANS_KEY), false); assert.equal(browser.writes.length, 0); assert.equal(tab.state.storageWarning, "warning.planRead");
  }
});

test("failed migration preserves its originals and retries without duplicates", async () => {
  const browser = createBrowser(); store(browser, LEGACY_KEY, [legacy()]); const raw = browser.values.get(LEGACY_KEY); browser.failKeys.add(PLANS_KEY);
  const tab = openTab(browser); await settle(); assert.equal(browser.values.has(PLANS_KEY), false); assert.equal(browser.values.get(LEGACY_KEY), raw);
  assert.equal(tab.state.storageWarning, "warning.planMigration"); browser.failKeys.clear(); await tab.click("retry-plan-migration");
  assert.equal(saved(browser, PLANS_KEY).length, 1); assert.equal(tab.state.storageWarning, null);
});

test("migration never replaces a new collection that arrived while it was waiting", async () => {
  const browser = createBrowser(); store(browser, LEGACY_KEY, [legacy()]); let release;
  const hold = browser.locks.request(LEGACY_KEY, {}, () => new Promise((resolve) => { release = resolve; })); await Promise.resolve();
  const tab = openTab(browser); store(browser, PLANS_KEY, [plan("already-new")]); release(); await hold; await settle();
  assert.deepEqual(plain(tab.state.plans), [plan("already-new")]); assert.equal(browser.writes.length, 0);
});

test("backup export includes fresh saved plans and writing, but no unfinished fields or fire logs", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("one", { time: null, notes: "原文\n  spaces" })]); store(browser, STONES_KEY, [stone("mine", "My exact words")]); store(browser, DRAFT_KEY, [checkpoint()]);
  const tab = openTab(browser); await settle(); tab.state.draft = "UNKEPT-WRITING"; tab.state.planDraft.title = "UNKEPT-PLAN";
  store(browser, PLANS_KEY, [plan("newer", { notes: "Fresh data" })]); store(browser, FIRE_KEY, [{ id: "fire", text: "FIRE-WORDS", createdAt: "2026-12-07T09:00:00Z" }]);
  tab.show("planner"); const before = [...browser.values]; await tab.click("export-backup");
  const [download] = browser.downloads; const data = JSON.parse(download.text);
  assert.equal(data.format, "acta-diurna-backup"); assert.equal(data.version, 3); assert.deepEqual(data.plans, [plan("newer", { notes: "Fresh data" })]);
  assert.deepEqual(data.stones, [stone("mine", "My exact words")]); assert.deepEqual(data.checkpoint, checkpoint());
  assert.doesNotMatch(download.text, /UNKEPT-WRITING|UNKEPT-PLAN|FIRE-WORDS|user-preferences/); assert.match(download.name, /^acta-diurna-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepEqual([...browser.values], before);
});

test("backup export preserves excerpt attribution and its source-reference snapshot", () => {
  const browser = createBrowser(); store(browser, STONES_KEY, [{ ...stone("excerpt", "Words"), kind: "saved", sourceId: "size" }]);
  const data = openTab(browser).createBackup(); assert.equal(data.sources[0].author, "New Traveler"); assert.equal(data.sources[0].title, "A Note On Size");
});

test("preview and cancellation restore nothing and preserve both unfinished forms", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.state.draft = "Own unfinished words"; tab.state.planDraft.notes = "Own unfinished plan"; tab.show("planner");
  await tab.chooseBackup(backup([plan("incoming")], [stone("incoming")], checkpoint()));
  assert.equal(browser.writes.length, 0); assert.equal(tab.state.backupImport.backup.plans.length, 1); assert.match(tab.root.innerHTML, /restore-plans/);
  await tab.click("cancel-backup-import"); assert.equal(tab.state.backupImport, null); assert.equal(tab.state.draft, "Own unfinished words"); assert.equal(tab.state.planDraft.notes, "Own unfinished plan");
});

test("plans, stones and checkpoint restore separately and round-trip original fields", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("pile");
  const item = plan("incoming", { title: "  Åäö 中文 𝄞  ", time: null, notes: "Line one\n  Line two" });
  await tab.chooseBackup(backup([item], [stone("s")], checkpoint())); await tab.click("restore-plans");
  assert.deepEqual(saved(browser, PLANS_KEY), [item]); assert.equal(browser.values.has(STONES_KEY), false); assert.equal(browser.values.has(DRAFT_KEY), false);
  await tab.click("restore-stones"); assert.deepEqual(saved(browser, STONES_KEY), [stone("s")]); assert.equal(browser.values.has(DRAFT_KEY), false);
  await tab.click("restore-checkpoint"); assert.deepEqual(saved(browser, DRAFT_KEY), [checkpoint()]);
  const next = createBrowser(); const other = openTab(next); other.show("planner"); await other.chooseBackup(JSON.stringify(tab.createBackup())); await other.click("restore-plans"); assert.deepEqual(saved(next, PLANS_KEY), [item]);
});

test("old writing backups import without implying or replacing plans", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("pile");
  await tab.chooseBackup(writingBackup([stone("old")], checkpoint())); assert.equal(tab.state.backupImport.backup.hasPlans, false);
  assert.doesNotMatch(tab.root.innerHTML, /data-action="restore-plans"/); await tab.click("restore-stones"); await tab.click("restore-checkpoint");
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("existing")]); assert.deepEqual(saved(browser, STONES_KEY), [stone("old")]);
});

test("matching plan IDs are idempotent and new IDs are additive", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("planner");
  const text = backup([plan("existing"), plan("new")]); await tab.chooseBackup(text); await tab.click("restore-plans");
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("existing"), plan("new")]); const writes = browser.writes.length;
  await tab.chooseBackup(text); await tab.click("restore-plans"); assert.equal(browser.writes.length, writes); assert.equal(tab.state.backupNotice.values.count, 0);
});

test("every conflicting plan field prevents all additions to that collection", async () => {
  for (const changed of [{ title: "Other" }, { date: "2026-12-08" }, { time: null }, { notes: "Other" }]) {
    const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("planner");
    await tab.chooseBackup(backup([plan("new"), plan("existing", changed)])); await tab.click("restore-plans");
    assert.equal(tab.state.backupWarning, "backup.planConflict"); assert.deepEqual(saved(browser, PLANS_KEY), [plan("existing")]); assert.equal(browser.writes.length, 0);
  }
});

test("concurrent plan restorations retain one copy of each ID", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); first.show("planner"); second.show("planner");
  await first.chooseBackup(backup([plan("one")])); await second.chooseBackup(backup([plan("one"), plan("two")]));
  await Promise.all([first.click("restore-plans"), second.click("restore-plans")]); assert.deepEqual(saved(browser, PLANS_KEY).map(({ id }) => id), ["one", "two"]);
});

test("restoration rereads a queued plan conflict under its lock", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); await tab.chooseBackup(backup([plan("incoming")])); let release;
  const hold = browser.locks.request(PLANS_KEY, {}, () => new Promise((resolve) => { release = resolve; })); await Promise.resolve();
  const restoring = tab.click("restore-plans"); store(browser, PLANS_KEY, [plan("incoming", { notes: "Newer" })]); release(); await Promise.all([hold, restoring]);
  assert.equal(tab.state.backupWarning, "backup.planConflict"); assert.equal(browser.writes.length, 0);
});

test("invalid backup formats, plans and duplicate IDs never change storage", async () => {
  const valid = JSON.parse(backup([plan("one")]));
  const invalid = ["not-json", "null", ...[{ ...valid, version: 3 }, { ...valid, format: "other" }, { ...valid, plans: null }, { ...valid, plans: [plan("same"), plan("same")] }, { ...valid, plans: [plan("bad", { date: "2026-02-30" })] }, { ...valid, plans: [plan("bad", { time: "" })] }, { ...valid, plans: [plan("bad", { title: " " })] }, { ...valid, plans: [plan("bad", { notes: "x".repeat(4001) })] }, { ...valid, checkpoint: { ...checkpoint(), id: "other" } }, { ...valid, sources: null }].map(JSON.stringify)];
  for (const text of invalid) {
    const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("planner"); await tab.chooseBackup(text);
    assert.equal(tab.state.backupImport, null); assert.equal(tab.state.backupWarning, "backup.invalid"); assert.equal(browser.writes.length, 0);
  }
});

test("read, write and lock failures do not overwrite plans during restoration", async () => {
  for (const failure of ["read", "write", "lock"]) {
    const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("planner"); await tab.chooseBackup(backup([plan("incoming")]));
    if (failure === "read") browser.blockedReads.add(PLANS_KEY); if (failure === "write") browser.failKeys.add(PLANS_KEY); if (failure === "lock") tab.globals.navigator.locks = undefined;
    await tab.click("restore-plans"); assert.deepEqual(saved(browser, PLANS_KEY), [plan("existing")]); assert.equal(tab.state.backupImport.plansRestored, false);
    assert.equal(tab.state.backupWarning, { read: "backup.unreadable", write: "backup.restoreFailed", lock: "backup.lock" }[failure]);
  }
});

test("partial restore success is reported per part, never as an all-or-nothing success", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("existing")]); const tab = openTab(browser); tab.show("pile");
  await tab.chooseBackup(backup([plan("existing", { title: "Conflicting" })], [stone("new")])); await tab.click("restore-stones"); await tab.click("restore-plans");
  assert.equal(tab.state.backupImport.stonesRestored, true); assert.equal(tab.state.backupImport.plansRestored, false); assert.equal(saved(browser, STONES_KEY).length, 1); assert.equal(tab.state.backupWarning, "backup.planConflict");
});

test("empty backups never erase any existing collection or unfinished form", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("p")]); store(browser, STONES_KEY, [stone("s")]); store(browser, DRAFT_KEY, [checkpoint()]);
  const tab = openTab(browser); tab.state.draft = "Unfinished"; tab.state.planDraft.title = "Another unfinished"; tab.show("pile"); const before = [...browser.values];
  await tab.chooseBackup(backup()); await tab.click("restore-plans"); await tab.click("restore-stones"); await tab.click("restore-checkpoint");
  assert.deepEqual([...browser.values], before); assert.equal(browser.writes.length, 0); assert.equal(tab.state.planDraft.title, "Another unfinished");
});

test("backup filenames are text, and a failed or slow read preserves the chosen route", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); await tab.chooseBackup(backup([plan("p")]), '<img src=x onerror=alert(1)>.json');
  assert.match(tab.root.innerHTML, /&lt;img src=x/); assert.doesNotMatch(tab.root.innerHTML, /<img src=x/);
  await tab.chooseBackup(new Error("Failed read")); assert.equal(tab.state.backupWarning, "backup.fileReadFailed");
  let finish; const reading = tab.chooseBackup(new Promise((resolve) => { finish = resolve; })); await tab.click("navigate", { screen: "write" }); finish(backup()); await reading;
  assert.equal(tab.state.screen, "write"); assert.equal(browser.writes.length, 0);
});

test("a removal read failure remains visible and retries without losing its unfinished form", async () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("target")]); const tab = openTab(browser); tab.show("planner");
  await tab.inputPlan("title", "An unfinished plan"); await tab.click("remove-plan", { planId: "target" }); browser.blockedReads.add(PLANS_KEY);
  await tab.click("confirm-plan-removal"); assert.ok(visibleText(tab.root.innerHTML).includes(tab.t(tab.state.storageWarning))); assert.equal(tab.state.planDraft.title, "An unfinished plan");
  browser.blockedReads.clear(); tab.fire("focus"); await tab.click("confirm-plan-removal"); assert.deepEqual(saved(browser, PLANS_KEY), []);
});

test("redrawing the planner preserves an active field and its text selection", () => {
  const tab = openTab(createBrowser()); tab.show("planner"); tab.state.planDraft.title = "Keep my cursor";
  const active = new tab.globals.HTMLInputElement({ planField: "title" }); active.id = "plan-title"; active.selectionStart = 2; active.selectionEnd = 5;
  const replacement = new tab.globals.HTMLInputElement({ planField: "title" }); replacement.id = "plan-title";
  replacement.setSelectionRange = (start, end) => { replacement.selectionStart = start; replacement.selectionEnd = end; };
  tab.globals.document.activeElement = active; tab.globals.document.getElementById = () => replacement; tab.render();
  assert.equal(tab.globals.document.activeElement, replacement); assert.equal(replacement.selectionStart, 2); assert.equal(replacement.selectionEnd, 5); assert.equal(tab.state.planDraft.title, "Keep my cursor");
});

test("locale catalogs have matching keys and interpolation fields", () => {
  const tab = openTab(createBrowser()); assert.deepEqual(Object.keys(tab.messages.en).sort(), Object.keys(tab.messages.sv).sort());
  for (const key of Object.keys(tab.messages.en)) {
    const fields = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(fields(tab.messages.en[key]), fields(tab.messages.sv[key]), key);
  }
});

test("language changes preserve personal plan titles, words and all saved collections", () => {
  const browser = createBrowser(); store(browser, PLANS_KEY, [plan("one", { title: "My untranslated title" })]); store(browser, STONES_KEY, [stone("one", "Original words")]); const tab = openTab(browser); tab.show("planner");
  const before = [...browser.values]; tab.state.planDraft.notes = "Own notes"; tab.state.draft = "Own writing"; tab.changeLocale("sv");
  assert.equal(tab.state.planDraft.notes, "Own notes"); assert.equal(tab.state.draft, "Own writing"); assert.match(tab.root.innerHTML, /My untranslated title/);
  assert.deepEqual([...browser.values].filter(([key]) => key !== "acta-diurna.locale.v1"), before);
});

test("unknown saved locales and failed locale saves remain usable", () => {
  const browser = createBrowser(); browser.values.set("acta-diurna.locale.v1", "unknown"); const tab = openTab(browser); assert.equal(tab.state.locale, "en");
  browser.failWrites = true; tab.changeLocale("sv"); assert.equal(tab.state.locale, "sv"); assert.equal(tab.state.localeWarning, "locale.saveWarning");
});

test("two tabs save different stones without overwriting and duplicate excerpts stay unique", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); first.show("write"); second.show("write");
  await Promise.all([first.submit("First"), second.submit("Second")]); assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text).sort(), ["First", "Second"]);
  first.show("home"); second.show("home"); await Promise.all([first.click("keep-landing"), second.click("keep-landing")]); assert.equal(saved(browser, STONES_KEY).filter(({ sourceId }) => sourceId === "size").length, 1);
});

test("stale stone deletion does not remove another tab's new stone or change plans", async () => {
  const browser = createBrowser(); store(browser, STONES_KEY, [stone("old")]); store(browser, PLANS_KEY, [plan("p")]); const tab = openTab(browser); tab.show("pile");
  await tab.click("remove-stone", { stoneId: "old" }); store(browser, STONES_KEY, [stone("new"), stone("old")]); await tab.click("confirm-removal");
  assert.deepEqual(saved(browser, STONES_KEY), [stone("new")]); assert.deepEqual(saved(browser, PLANS_KEY), [plan("p")]);
});

test("literal writing and explicit checkpoints round-trip exact words without autosave", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("write"); const text = " \t中文 Åäö 𝄞\n <script>literal</script> "; await tab.input(text);
  assert.equal(browser.writes.length, 0); assertUnloadWarning(tab, true); await tab.click("keep-draft"); assert.equal(saved(browser, DRAFT_KEY)[0].text, text); assertUnloadWarning(tab, false);
  const restored = openTab(browser); assert.equal(restored.state.draft, text); await tab.submit(text); assert.equal(saved(browser, STONES_KEY)[0].text, text); assert.deepEqual(saved(browser, DRAFT_KEY), []);
  assert.doesNotMatch(tab.root.innerHTML, /<script>literal/); assert.match(tab.root.innerHTML, /&lt;script&gt;literal/);
});

test("checkpoint conflicts and failed note saves preserve the writer's current words", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); first.show("write"); second.show("write"); await first.input("First checkpoint"); await second.input("Second words");
  await first.click("keep-draft"); await second.click("keep-draft"); assert.equal(second.state.draftWarning, "warning.draftChanged"); assert.equal(second.state.draft, "Second words");
  browser.failWrites = true; await second.submit("Second words"); assert.equal(second.state.draft, "Second words"); assert.equal(saved(browser, DRAFT_KEY)[0].text, "First checkpoint"); assert.equal(browser.values.has(STONES_KEY), false);
});

test("saving a stone preserves a newer other-tab checkpoint", async () => {
  const browser = createBrowser(); store(browser, DRAFT_KEY, [checkpoint("Original")]); const first = openTab(browser); const second = openTab(browser); first.show("write"); second.show("write");
  await second.input("Newer checkpoint"); await second.click("keep-draft"); await first.submit("A finished stone"); assert.equal(saved(browser, DRAFT_KEY)[0].text, "Newer checkpoint"); assert.equal(first.state.draft, "");
});

test("checkpoint-clear failure reports partial success without discarding the checkpoint", async () => {
  const browser = createBrowser(); store(browser, DRAFT_KEY, [checkpoint()]); const tab = openTab(browser); tab.show("write"); browser.failKeys.add(DRAFT_KEY); await tab.submit("Saved stone");
  assert.equal(saved(browser, STONES_KEY)[0].text, "Saved stone"); assert.equal(saved(browser, DRAFT_KEY)[0].text, "A checkpoint"); assert.equal(tab.state.draftWarning, "warning.draftClear");
});

test("stone and checkpoint restoration keep their original no-overwrite boundaries", async () => {
  const browser = createBrowser(); store(browser, STONES_KEY, [stone("s")]); store(browser, DRAFT_KEY, [checkpoint("Current")]); const tab = openTab(browser); tab.state.draft = "Unfinished"; tab.show("pile");
  await tab.chooseBackup(backup([], [stone("new"), stone("s", "Different")], checkpoint("Different"))); await tab.click("restore-stones");
  assert.equal(tab.state.backupWarning, "backup.stoneConflict"); assert.deepEqual(saved(browser, STONES_KEY), [stone("s")]);
  await tab.click("restore-checkpoint"); assert.equal(tab.state.backupWarning, "backup.draftConflict"); assert.equal(tab.state.draft, "Unfinished");
});

test("restoring a checkpoint does not replace unfinished writing", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.state.draft = "My unfinished words"; tab.show("pile"); await tab.chooseBackup(writingBackup([], checkpoint())); await tab.click("restore-checkpoint");
  assert.equal(tab.state.draft, "My unfinished words"); assert.deepEqual(saved(browser, DRAFT_KEY), [checkpoint()]); assert.equal(tab.state.backupNotice.key, "backup.checkpointRestoredWithDraft");
});

test("the fire retains its seven-day window, explicit clearing and separate storage", async () => {
  const browser = createBrowser(); const now = new Date("2026-12-07T09:00:00").getTime();
  store(browser, FIRE_KEY, [{ id: "warm", text: "Still warm", createdAt: new Date(now - 5 * 86400000).toISOString() }, { id: "edge", text: "Exactly seven days", createdAt: new Date(now - 7 * 86400000).toISOString() }]); store(browser, PLANS_KEY, [plan("p")]);
  const tab = openTab(browser); await settle(); tab.show("fire"); assert.deepEqual(saved(browser, FIRE_KEY).map(({ id }) => id), ["warm"]);
  await tab.click("clear-fire"); await tab.click("cancel-fire-clear"); assert.equal(saved(browser, FIRE_KEY).length, 1);
  await tab.click("clear-fire"); await tab.click("confirm-fire-clear"); assert.deepEqual(saved(browser, FIRE_KEY), []); assert.deepEqual(saved(browser, PLANS_KEY), [plan("p")]);
});

test("concurrent fire saves retain both logs and a failed save keeps its words", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); await settle(); first.show("fire"); second.show("fire");
  await Promise.all([first.submitFire("First"), second.submitFire("Second")]); assert.equal(saved(browser, FIRE_KEY).length, 2);
  browser.failWrites = true; await first.submitFire("Unsaved log"); assert.equal(first.state.fireDraft, "Unsaved log"); assert.equal(first.state.fireWarning, "warning.fireSave");
});

test("unknown routes return to Home and removed training routes are not kept as dead screens", () => {
  const tab = openTab(createBrowser()); for (const hash of ["#unknown", "#times", "#activities", "#confirmation"]) { tab.globals.window.location.hash = hash; tab.readRoute(); assert.equal(tab.state.screen, "home"); }
});

for (const locale of ["en", "sv"]) {
  test(`${locale}: keeping an activity preserves fields without scheduling a plan`, async () => {
    const browser = createBrowser(); browser.values.set("acta-diurna.locale.v1", locale); const tab = openTab(browser); tab.show("planner");
    tab.state.planDraft = { title: "  Drawing 中文  ", date: "", time: "", notes: "Pencils\n  usual notes" }; const draft = plain(tab.state.planDraft);
    await tab.click("keep-activity"); const [item] = saved(browser, ACTIVITIES_KEY);
    assert.deepEqual({ ...item, id: "id" }, { id: "id", title: draft.title, notes: draft.notes }); assert.deepEqual(plain(tab.state.planDraft), draft);
    assert.equal(browser.values.has(PLANS_KEY), false); assert.ok(tab.root.innerHTML.includes(tab.t("activities.title"))); assert.ok(tab.root.innerHTML.includes(tab.t("activity.kept")));
    assert.doesNotMatch(tab.root.innerHTML, /\b(?:activity|activities)\.[A-Za-z]/);
  });
}

test("keeping unchanged activities is idempotent and dates are never template fields", async () => {
  const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); tab.state.planDraft.title = "Drawing"; tab.state.planDraft.notes = "Pencils";
  await tab.click("keep-activity"); const first = saved(browser, ACTIVITIES_KEY)[0]; const writes = browser.writes.length;
  tab.state.planDraft.date = "2026-12-23"; tab.state.planDraft.time = "14:30"; await tab.click("keep-activity");
  assert.equal(browser.writes.length, writes); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [first]); assert.deepEqual(Object.keys(first).sort(), ["id", "notes", "title"]);
  tab.state.planDraft.notes = "Charcoal"; await tab.click("keep-activity"); assert.equal(saved(browser, ACTIVITIES_KEY).length, 2);
});

test("using an activity fills only its name and notes without saving anything", async () => {
  const browser = createBrowser(); const item = activity("drawing", { title: "Drawing", notes: "Use pencils" }); store(browser, ACTIVITIES_KEY, [item]);
  const tab = openTab(browser); tab.show("planner"); tab.state.planDraft = { title: "", date: "2026-12-10", time: "01:37", notes: "" };
  await tab.click("use-activity", { activityId: item.id }); assert.deepEqual(plain(tab.state.planDraft), { title: item.title, notes: item.notes, date: "2026-12-10", time: "01:37" });
  assert.equal(tab.state.pendingUseActivity, null); assert.equal(browser.writes.length, 0); assert.equal(browser.values.has(PLANS_KEY), false);
});

test("using an activity asks before replacing unfinished words, including whitespace", async () => {
  for (const words of [{ title: "My words", notes: "Keep these notes" }, { title: "", notes: "  \n " }]) {
    const browser = createBrowser(); const item = activity("one", { notes: "Usual notes" }); store(browser, ACTIVITIES_KEY, [item]); const tab = openTab(browser); tab.show("planner");
    tab.state.planDraft = { ...words, date: "2026-12-23", time: "15:00" }; const draft = plain(tab.state.planDraft);
    await tab.click("use-activity", { activityId: item.id }); assert.equal(tab.state.pendingUseActivity.id, item.id); assert.deepEqual(plain(tab.state.planDraft), draft);
    await tab.click("cancel-use-activity"); assert.deepEqual(plain(tab.state.planDraft), draft); assert.equal(browser.writes.length, 0);
    await tab.click("use-activity", { activityId: item.id }); await tab.click("confirm-use-activity");
    assert.deepEqual(plain(tab.state.planDraft), { title: item.title, notes: item.notes, date: draft.date, time: draft.time }); assert.equal(browser.writes.length, 0);
  }
});

test("a changed or missing activity cannot replace current words after confirmation", async () => {
  for (const newer of [[], [activity("one", { notes: "Changed notes" })]]) {
    const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("one")]); const tab = openTab(browser); tab.show("planner");
    tab.state.planDraft.title = "My unfinished words"; await tab.click("use-activity", { activityId: "one" }); store(browser, ACTIVITIES_KEY, newer);
    await tab.click("confirm-use-activity"); assert.equal(tab.state.planDraft.title, "My unfinished words"); assert.equal(tab.state.pendingUseActivity, null);
    assert.equal(tab.state.savedActivitiesWarning, "warning.activityChanged"); assert.equal(browser.writes.length, 0);
  }
});

test("using a stale activity reads fresh storage and refuses different words", async () => {
  const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("one")]); const tab = openTab(browser); tab.show("planner");
  store(browser, ACTIVITIES_KEY, [activity("one", { title: "A changed title" })]); await tab.click("use-activity", { activityId: "one" });
  assert.equal(tab.state.planDraft.title, ""); assert.equal(tab.state.savedActivitiesWarning, "warning.activityChanged"); assert.equal(browser.writes.length, 0);
});

test("removing a saved activity never changes plans or words already copied from it", async () => {
  const browser = createBrowser(); const item = activity("one", { notes: "Original notes" }); store(browser, ACTIVITIES_KEY, [item]); const tab = openTab(browser); tab.show("planner");
  await tab.click("use-activity", { activityId: item.id }); await tab.submitPlan(plain(tab.state.planDraft)); const plans = saved(browser, PLANS_KEY);
  await tab.click("remove-activity", { activityId: item.id }); await tab.click("cancel-activity-removal"); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [item]);
  await tab.click("use-activity", { activityId: item.id }); const draft = plain(tab.state.planDraft); await tab.click("remove-activity", { activityId: item.id }); await tab.click("confirm-activity-removal");
  assert.deepEqual(saved(browser, ACTIVITIES_KEY), []); assert.deepEqual(saved(browser, PLANS_KEY), plans); assert.deepEqual(plain(tab.state.planDraft), draft);
  assert.deepEqual(plain(openTab(browser).state.savedActivities), []);
});

test("two tabs keeping the same activity retain one stable record", async () => {
  const browser = createBrowser(); const first = openTab(browser); const second = openTab(browser); first.show("planner"); second.show("planner");
  first.state.planDraft.title = "Drawing"; second.state.planDraft.title = "Drawing";
  await Promise.all([first.click("keep-activity"), second.click("keep-activity")]); assert.equal(saved(browser, ACTIVITIES_KEY).length, 1);
  assert.equal(browser.writes.filter(({ key }) => key === ACTIVITIES_KEY).length, 1); assert.deepEqual(plain(first.state.savedActivities), plain(second.state.savedActivities));
});

test("invalid saved-activity fields change nothing and retain the current form", async () => {
  for (const fields of [{ title: " " }, { title: "x".repeat(161) }, { notes: "x".repeat(4001) }]) {
    const browser = createBrowser(); const tab = openTab(browser); tab.show("planner"); tab.state.planDraft = { title: "Drawing", date: "", time: "", notes: "", ...fields };
    const draft = plain(tab.state.planDraft); await tab.click("keep-activity"); assert.equal(browser.values.has(ACTIVITIES_KEY), false);
    assert.equal(tab.state.savedActivitiesWarning, "warning.activityInvalid"); assert.deepEqual(plain(tab.state.planDraft), draft);
  }
});

test("activity save read, write and lock failures do not overwrite data or fields", async () => {
  for (const failure of ["read", "write", "lock"]) {
    const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("existing")]); const tab = openTab(browser); tab.show("planner"); tab.state.planDraft.title = "New activity";
    if (failure === "read") browser.blockedReads.add(ACTIVITIES_KEY); if (failure === "write") browser.failKeys.add(ACTIVITIES_KEY); if (failure === "lock") tab.globals.navigator.locks = undefined;
    await tab.click("keep-activity"); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [activity("existing")]); assert.equal(tab.state.planDraft.title, "New activity");
    assert.equal(tab.state.savedActivitiesWarning, { read: "warning.activitiesRead", write: "warning.activitiesSave", lock: "warning.activitiesLock" }[failure]);
  }
});

test("a malformed activity collection does not prevent saving an independent plan", async () => {
  const browser = createBrowser(); browser.values.set(ACTIVITIES_KEY, "not-json"); const tab = openTab(browser); tab.show("planner"); await tab.submitPlan({ title: "An independent plan" });
  assert.equal(saved(browser, PLANS_KEY).length, 1); assert.equal(browser.values.get(ACTIVITIES_KEY), "not-json"); assert.equal(tab.state.savedActivitiesWarning, "warning.activitiesRead");
  await tab.click("export-backup"); assert.equal(tab.state.backupWarning, "backup.unreadable"); assert.equal(browser.downloads.length, 0);
});

test("stale activity removal preserves a changed target and another tab's addition", async () => {
  const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("target")]); const tab = openTab(browser); tab.show("planner"); await tab.click("remove-activity", { activityId: "target" });
  const newer = [activity("target", { notes: "Changed" }), activity("new")]; store(browser, ACTIVITIES_KEY, newer); await tab.click("confirm-activity-removal");
  assert.deepEqual(saved(browser, ACTIVITIES_KEY), newer); assert.equal(browser.writes.length, 0); assert.equal(tab.state.removingActivity, null); assert.equal(tab.state.savedActivitiesWarning, "warning.activityChanged");
});

test("activity storage refresh preserves the form and cancels a stale use prompt", async () => {
  const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("one")]); const tab = openTab(browser); tab.show("planner"); await tab.inputPlan("title", "Own words");
  await tab.click("use-activity", { activityId: "one" }); store(browser, ACTIVITIES_KEY, []); tab.fire("storage", { storageArea: browser.localStorage, key: ACTIVITIES_KEY });
  assert.equal(tab.state.planDraft.title, "Own words"); assert.equal(tab.state.pendingUseActivity, null); assert.equal(tab.state.savedActivitiesWarning, "warning.activityChanged");
});

test("saved-activity titles, notes and identities stay literal in every list and prompt", async () => {
  const browser = createBrowser(); const item = activity('id" onclick="bad()', { title: '<img src=x onerror=bad()>', notes: '</p><script>bad()</script>' }); store(browser, ACTIVITIES_KEY, [item]);
  const tab = openTab(browser); tab.show("planner"); assert.match(tab.root.innerHTML, /&lt;img src=x/); assert.doesNotMatch(tab.root.innerHTML, /<img src=x|<script>bad|data-activity-id="id" onclick/);
  tab.state.planDraft.title = "Own words"; await tab.click("use-activity", { activityId: item.id }); assert.doesNotMatch(tab.root.innerHTML, /<img src=x|<script>bad/);
});

test("version 3 backups round-trip saved activities separately from plans and writing", async () => {
  const browser = createBrowser(); const item = activity("one", { title: "  Drawing 中文  ", notes: "Usual notes\n  keep spaces" }); store(browser, ACTIVITIES_KEY, [item]); store(browser, PLANS_KEY, [plan("p")]);
  const tab = openTab(browser); tab.show("planner"); tab.state.planDraft.title = "UNKEPT-ACTIVITY"; await tab.click("export-backup"); const data = JSON.parse(browser.downloads[0].text);
  assert.equal(data.version, 3); assert.deepEqual(data.activities, [item]); assert.doesNotMatch(browser.downloads[0].text, /UNKEPT-ACTIVITY/);
  const next = createBrowser(); const other = openTab(next); other.show("planner"); await other.chooseBackup(browser.downloads[0].text); assert.equal(next.writes.length, 0);
  await other.click("restore-activities"); assert.deepEqual(saved(next, ACTIVITIES_KEY), [item]); assert.equal(next.values.has(PLANS_KEY), false); assert.equal(next.values.has(STONES_KEY), false);
  await other.click("restore-plans"); assert.deepEqual(saved(next, PLANS_KEY), [plan("p")]);
});

test("version 1 and 2 backups leave existing saved activities untouched", async () => {
  for (const text of [writingBackup(), backup([plan("incoming")])]) {
    const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("existing")]); const tab = openTab(browser); tab.show("pile"); await tab.chooseBackup(text);
    assert.equal(tab.state.backupImport.backup.hasActivities, false); assert.doesNotMatch(tab.root.innerHTML, /data-action="restore-activities"/);
    await tab.click("restore-activities"); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [activity("existing")]); assert.equal(browser.writes.length, 0);
  }
});

test("activity restoration is additive and idempotent, with no silent identity conflicts", async () => {
  const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("existing")]); const tab = openTab(browser); tab.show("planner"); const text = activityBackup([activity("existing"), activity("new")]);
  await tab.chooseBackup(text); await tab.click("restore-activities"); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [activity("existing"), activity("new")]); const writes = browser.writes.length;
  await tab.chooseBackup(text); await tab.click("restore-activities"); assert.equal(browser.writes.length, writes);
  await tab.chooseBackup(activityBackup([activity("another"), activity("existing", { notes: "Different" })])); await tab.click("restore-activities");
  assert.equal(tab.state.backupWarning, "backup.activityConflict"); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [activity("existing"), activity("new")]); assert.equal(browser.writes.length, writes);
});

test("invalid activity payloads reject the whole preview without changing any collection", async () => {
  const valid = JSON.parse(activityBackup([activity("one")]));
  for (const data of [{ ...valid, activities: null }, { ...valid, activities: [activity("same"), activity("same")] }, { ...valid, activities: [activity("bad", { title: " " })] }, { ...valid, activities: [activity("bad", { notes: "x".repeat(4001) })] }, { ...valid, version: 4 }]) {
    const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("existing")]); const tab = openTab(browser); tab.show("planner"); await tab.chooseBackup(JSON.stringify(data));
    assert.equal(tab.state.backupImport, null); assert.equal(tab.state.backupWarning, "backup.invalid"); assert.equal(browser.writes.length, 0);
  }
});

test("activity restore failures preserve the collection and keep independent success flags", async () => {
  const browser = createBrowser(); store(browser, ACTIVITIES_KEY, [activity("existing")]); const tab = openTab(browser); tab.show("pile"); await tab.chooseBackup(activityBackup([activity("new")], [plan("p")]));
  await tab.click("restore-plans"); browser.failKeys.add(ACTIVITIES_KEY); await tab.click("restore-activities");
  assert.deepEqual(saved(browser, PLANS_KEY), [plan("p")]); assert.deepEqual(saved(browser, ACTIVITIES_KEY), [activity("existing")]);
  assert.equal(tab.state.backupImport.plansRestored, true); assert.equal(tab.state.backupImport.activitiesRestored, false); assert.equal(tab.state.backupWarning, "backup.restoreFailed");
});

test("the runnable training snapshot retains the removed source and its assets", () => {
  const root = new URL("../Older%20Builds/2026-12-19-training-planner/", import.meta.url);
  assert.match(readFileSync(new URL("src/scripts/domain.js", root), "utf8"), /getRecommendations/);
  assert.match(readFileSync(new URL("src/scripts/app.js", root), "utf8"), /function renderTimeScreen/);
  assert.ok(readFileSync(new URL("assets/2.png", root)).length > 0);
  assert.ok(readFileSync(new URL("tests/reliability.test.mjs", root), "utf8").includes("chooseBooking"));
  assert.doesNotMatch(source("domain.js"), /getRecommendations|createTimeSlots/);
});

test("the static package includes only app files, never Older Builds or docs", (t) => {
  const temporary = mkdtempSync(join(tmpdir(), "acta-static-")); t.after(() => rmSync(temporary, { recursive: true })); const output = join(temporary, "site");
  const script = fileURLToPath(new URL("../tools/prepare-static.mjs", import.meta.url)); const result = spawnSync(process.execPath, [script, output], { cwd: temporary, encoding: "utf8" }); assert.equal(result.status, 0, result.stderr);
  const actual = readdirSync(output, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? readdirSync(join(output, entry.name)).map((name) => `${entry.name}/${name}`) : entry.name);
  const expected = [".nojekyll", "index.html", "scripts/app.js", "scripts/domain.js", "scripts/locale.js", "scripts/weekly-summary.js", "styles/tokens.css", "styles/base.css", "styles/components.css", "styles/screens.css", "assets/1.png", "assets/2.png", "assets/empty-state-sloth.png", "assets/activity-confirmed.svg", "assets/activity-home.svg", "assets/activity-option.svg", "assets/activity-time.svg", "assets/selection-activity.svg", "assets/selection-time.svg", "scripts/link-chain.js", "scripts/public-log-format.js", "scripts/public-logs-view.js", "scripts/public-log-compose.js", "public-logs.html", "public-log-compose.html", "public-logs-notice.html", "public-logs.chain.json", "public-logs.payloads.json", "public-chain-keys.json", "public-logs-config.json"];
  assert.deepEqual(actual.sort(), expected.sort()); const html = readFileSync(join(output, "index.html"), "utf8"); assert.equal(html, readFileSync(new URL("../src/index.html", import.meta.url), "utf8"));
  for (const [, reference] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(actual.includes(reference), reference);
  for (const name of ["app.js", "domain.js", "locale.js", "weekly-summary.js"]) assert.equal(readFileSync(join(output, "scripts", name), "utf8"), source(name).replaceAll("../assets/", "assets/"));
});

test("static preparation refuses to overwrite an existing destination", (t) => {
  const temporary = mkdtempSync(join(tmpdir(), "acta-existing-")); t.after(() => rmSync(temporary, { recursive: true })); const output = join(temporary, "site"); mkdirSync(output); writeFileSync(join(output, "keep.txt"), "Keep");
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../tools/prepare-static.mjs", import.meta.url)), output], { encoding: "utf8" }); assert.notEqual(result.status, 0); assert.equal(readFileSync(join(output, "keep.txt"), "utf8"), "Keep");
});

test("Pages publication stays manual, master-only and limited to the static package", () => {
  const workflow = readFileSync(new URL("../.github/workflows/publish-static.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.match(workflow, /^on:\n  workflow_dispatch:\n\npermissions:/m); assert.match(workflow, /^    if: \$\{\{ github\.ref == 'refs\/heads\/master' \}\}$/m); assert.match(workflow, /^          path: dist$/m);
  assert.ok(workflow.indexOf("run: node --test tests/reliability.test.mjs") < workflow.indexOf("run: node tools/prepare-static.mjs"));
});
