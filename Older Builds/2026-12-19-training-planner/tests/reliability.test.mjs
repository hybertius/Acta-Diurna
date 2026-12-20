import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";

const BOOKING_KEY = "training-planner.scheduled-activities.v1";
const STONES_KEY = "acta-diurna.stones.v1";
const DRAFT_KEY = "acta-diurna.draft.v1";
const FIRE_KEY = "acta-diurna.fire.v1";
const source = (file) => readFileSync(new URL(`../src/scripts/${file}`, import.meta.url), "utf8");
const appSource = [
  source("locale.js").replace("export { locales, messages, translate };", ""),
  `const domain = (() => { ${source("domain.js").replace("export const", "const")} return trainingPlannerDomain; })();`,
  source("weekly-summary.js").replace("export { renderWeeklySummary };", ""),
  source("app.js").replace(/^import .*;\r?$/gm, ""),
  "({ state, domain, locales, messages, t, changeLocale, landings, formatTime, getAvailableTimeSlots, getTimeSlot, render, readRoute, createWritingBackup, parseWritingBackup, pruneCooledFireLogs })",
].join("\n");

function createBrowser() {
  const values = new Map();
  const queues = new Map();
  const browser = {
    values,
    writes: [],
    downloads: [],
    failWrites: false,
    localStorage: {
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) {
        browser.writes.push({ key, value });
        if (browser.failWrites) throw new Error("Storage quota exceeded");
        values.set(key, value);
      },
    },
    locks: {
      request(key, options, callback) {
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
    querySelector(selector) { return selector === ".activity-context__preferences" ? null : new Element(); }
    querySelectorAll() { return []; }
  }
  class Form extends Element {}
  class Textarea extends Element {}
  class DownloadBlob {
    constructor(parts, options) { this.parts = parts; this.type = options.type; }
  }
  const objectUrls = new Map();
  const root = new Element();
  root.addEventListener = (name, listener) => {
    const listeners = appEvents.get(name) ?? [];
    listeners.push(listener);
    appEvents.set(name, listeners);
  };
  const dispatchApp = (name, event) => Promise.all((appEvents.get(name) ?? []).map((listener) => listener(event)));
  const status = new Element();
  const metadata = new Element();
  const document = {
    documentElement: new Element(),
    activeElement: null,
    visibilityState: "visible",
    querySelector: (selector) => selector === "#app" ? root : selector === 'meta[name="description"]' ? metadata : status,
    getElementById: () => null,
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
    localStorage: browser.localStorage,
    location: { hash: "#home" },
    history: {
      replaceState(data, title, hash) { window.location.hash = hash; },
      pushState(data, title, hash) { window.location.hash = hash; },
    },
    addEventListener: (name, listener) => windowEvents.set(name, listener),
    scrollTo() {},
    confirm: () => true,
    setInterval() {},
    setTimeout() {},
  };
  let nextId = 0;
  const tabId = openTab.nextTab = (openTab.nextTab ?? 0) + 1;
  const errors = [];
  const globals = {
    window, document,
    Blob: DownloadBlob,
    URL: {
      createObjectURL(blob) { const url = `blob:test-${objectUrls.size}`; objectUrls.set(url, blob); return url; },
      revokeObjectURL(url) { objectUrls.delete(url); },
    },
    navigator: { locks: browser.locks },
    console: { error: (...args) => errors.push(args) },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    crypto: { randomUUID: () => `test-${tabId}-${++nextId}` },
    HTMLElement: Element, Element, HTMLButtonElement: Element,
    HTMLInputElement: Element, HTMLSelectElement: Element,
    HTMLDetailsElement: Element, HTMLTextAreaElement: Textarea, HTMLFormElement: Form,
    FormData: class { constructor(form) { this.form = form; } get() { return this.form.text; } },
  };
  const tab = runInNewContext(appSource, globals, { filename: "app-under-test.js" });
  return Object.assign(tab, {
    root, status, errors, globals,
    setTime(value) { now = new Date(value).getTime(); },
    click(action, dataset = {}) {
      return dispatchApp("click", { target: new Element({ action, ...dataset }) });
    },
    submit(text) {
      const form = new Form();
      form.id = "stone-form";
      form.text = text;
      return dispatchApp("submit", { target: form, preventDefault() {} });
    },
    submitFire(text) {
      const form = new Form();
      form.id = "fire-log-form";
      form.text = text;
      return dispatchApp("submit", { target: form, preventDefault() {} });
    },
    input(text) {
      const textarea = new Textarea();
      textarea.id = "stone-text";
      textarea.value = text;
      return dispatchApp("input", { target: textarea });
    },
    chooseBackup(text, name = "writing.json") {
      const control = new Element();
      control.id = "writing-backup-file";
      control.files = text === undefined ? [] : [{ name, text: async () => {
        if (text instanceof Error) throw text;
        return text;
      } }];
      return dispatchApp("change", { target: control });
    },
    fire(name, event = {}) { return windowEvents.get(name)?.(event); },
    show(screen) { tab.state.screen = screen; tab.render(); },
  });
}

const saved = (browser, key) => JSON.parse(browser.values.get(key) ?? '{"items":[]}').items;
function storeCheckpoint(browser, text, savedAt = "2026-12-07T09:00:00.000Z") {
  const item = { id: "draft", text, savedAt };
  browser.values.set(DRAFT_KEY, JSON.stringify({ version: 1, items: [item] }));
  return item;
}

function storeFireLogs(browser, logs) {
  browser.values.set(FIRE_KEY, JSON.stringify({ version: 1, items: logs }));
  return logs;
}

// The bootstrap prune holds the save flag until its lock callback drains.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function assertUnloadWarning(tab, expected) {
  let prevented = false;
  const event = { preventDefault() { prevented = true; } };
  tab.fire("beforeunload", event);
  assert.equal(prevented, expected);
  assert.equal(event.returnValue, expected ? "" : undefined);
}

function chooseBooking(tab, index = 0) {
  const slot = tab.getAvailableTimeSlots()[index];
  tab.state.selectedTimeId = slot.id;
  tab.state.selectedActivityId = "walk";
  tab.state.screen = "confirmation";
  return slot;
}

const renderedBookingIds = (tab) => [...new Set(
  [...tab.root.innerHTML.matchAll(/data-booking-id="([^"]+)"/g)].map((match) => match[1]),
)];
const visibleText = (html) => html.replace(/<[^>]*>/g, " ")
  .replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[entity])
  .replace(/\s+/g, " ").trim();

function assertRemovalFailed(tab, pending) {
  assert.deepEqual({ ...tab.state.removingBooking }, pending);
  assert.ok(tab.state.storageWarning);
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t(tab.state.storageWarning)));
  assert.ok(!tab.status.textContent || tab.status.textContent === tab.t(tab.state.storageWarning));
  assert.match(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.equal(Boolean(tab.state.saving), false);
}

test("different stones survive two already-open tabs saving concurrently", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  second.state.landingIndex = 1;
  await Promise.all([first.click("keep-landing"), second.click("keep-landing")]);
  assert.deepEqual(saved(browser, STONES_KEY).map((item) => item.sourceId).sort(), ["size", "welcome"]);
  assert.equal(openTab(browser).state.stones.length, 2);
});

test("saving the same excerpt concurrently keeps only one copy", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  await Promise.all([first.click("keep-landing"), second.click("keep-landing")]);
  assert.equal(saved(browser, STONES_KEY).length, 1);
});

test("a stale deletion preserves another tab's new stone", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  await first.click("keep-landing");
  const second = openTab(browser);
  first.state.removingStoneId = first.state.stones[0].id;
  second.state.landingIndex = 1;
  await second.click("keep-landing");
  await first.click("confirm-removal");
  assert.deepEqual(saved(browser, STONES_KEY).map((item) => item.sourceId), ["welcome"]);
});

test("saving from a stale tab does not resurrect a removed stone", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  await first.click("keep-landing");
  const second = openTab(browser);
  first.state.removingStoneId = first.state.stones[0].id;
  await first.click("confirm-removal");
  await second.submit("A new thought");
  assert.deepEqual(saved(browser, STONES_KEY).map((item) => item.text), ["A new thought"]);
});

test("different bookings survive concurrent saves and reload", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  chooseBooking(first, 0);
  chooseBooking(second, 1);
  await Promise.all([first.click("confirm-booking"), second.click("confirm-booking")]);
  assert.equal(saved(browser, BOOKING_KEY).length, 2);
  assert.equal(openTab(browser).state.scheduledActivities.length, 2);
});

test("competing bookings for the same slot produce one booking and a visible conflict", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  chooseBooking(first);
  chooseBooking(second);
  await Promise.all([first.click("confirm-booking"), second.click("confirm-booking")]);
  assert.equal(saved(browser, BOOKING_KEY).length, 1);
  assert.equal(second.state.screen, "times");
  assert.equal(second.state.storageWarning, "warning.slotUnavailable");
  assert.match(second.root.innerHTML, /no longer available/);
});

test("a selected slot cannot be saved after its start time", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  chooseBooking(tab);
  tab.setTime("2026-12-07T10:30:00");
  await tab.click("confirm-booking");
  assert.equal(saved(browser, BOOKING_KEY).length, 0);
  assert.equal(tab.state.screen, "times");
  assert.equal(tab.state.selectedTimeId, null);
});

test("time is checked after a queued write acquires its lock", async () => {
  const browser = createBrowser();
  let release;
  const hold = browser.locks.request(BOOKING_KEY, {}, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const tab = openTab(browser);
  chooseBooking(tab);
  const writing = tab.click("confirm-booking");
  tab.setTime("2026-12-07T10:31:00");
  release();
  await Promise.all([hold, writing]);
  assert.equal(saved(browser, BOOKING_KEY).length, 0);
});

test("an open tab refreshes its sample pool as time passes", () => {
  const tab = openTab(createBrowser());
  const oldFirst = tab.getAvailableTimeSlots()[0].id;
  tab.setTime("2026-12-14T09:00:00");
  assert.notEqual(tab.getAvailableTimeSlots()[0].id, oldFirst);
  assert.ok(tab.getAvailableTimeSlots().every((slot) => slot.date >= "2026-12-14"));
});

test("storage events update the pile without losing a draft", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  second.state.screen = "write";
  second.state.draft = "Still writing 中文";
  await first.click("keep-landing");
  second.fire("storage", { storageArea: browser.localStorage, key: STONES_KEY });
  assert.equal(second.state.stones.length, 1);
  assert.equal(second.state.draft, "Still writing 中文");
  assert.equal(second.state.screen, "write");
});

test("a clear event updates both collections without resurrecting their contents", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  await tab.click("keep-landing");
  chooseBooking(tab);
  await tab.click("confirm-booking");
  browser.values.clear();
  tab.fire("storage", { storageArea: browser.localStorage, key: null });
  assert.equal(tab.state.stones.length, 0);
  assert.equal(tab.state.scheduledActivities.length, 0);
});

test("malformed stone data is never overwritten and a draft survives", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  browser.values.set(STONES_KEY, "not-json");
  await tab.submit("Keep these words");
  assert.equal(browser.values.get(STONES_KEY), "not-json");
  assert.equal(tab.state.draft, "Keep these words");
  assert.ok(tab.state.stonesWarning);
});

test("malformed booking data is never replaced by a new plan", async () => {
  const browser = createBrowser();
  browser.values.set(BOOKING_KEY, "not-json");
  const tab = openTab(browser);
  chooseBooking(tab);
  await tab.click("confirm-booking");
  assert.equal(browser.values.get(BOOKING_KEY), "not-json");
  assert.ok(tab.state.storageWarning);
});

test("write failure preserves drafts and makes no success claim", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  browser.failWrites = true;
  await tab.submit("Keep me");
  assert.equal(tab.state.draft, "Keep me");
  assert.equal(saved(browser, STONES_KEY).length, 0);
  assert.ok(tab.state.stonesWarning);
  assert.equal(Boolean(tab.state.saving), false);
});

test("unavailable locking refuses unsafe writes rather than claiming success", async () => {
  const browser = createBrowser();
  browser.locks = undefined;
  const tab = openTab(browser);
  await tab.submit("Keep me here");
  assert.equal(saved(browser, STONES_KEY).length, 0);
  assert.equal(tab.state.draft, "Keep me here");
  assert.ok(tab.state.stonesWarning);
});

test("double submission while a save is pending creates only one note", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  await Promise.all([tab.submit("Just once"), tab.submit("Just once")]);
  assert.equal(saved(browser, STONES_KEY).length, 1);
});

test("reset refuses to erase an unseen concurrent booking", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  chooseBooking(second);
  await second.click("confirm-booking");
  await first.click("reset-plan");
  assert.equal(saved(browser, BOOKING_KEY).length, 1);
  assert.ok(first.state.storageWarning);
});

test("back navigation preserves choices and a changed time clears only downstream choices", async () => {
  const tab = openTab(createBrowser());
  const slot = chooseBooking(tab);
  await tab.click("back", { screen: "activities" });
  assert.equal(tab.state.selectedActivityId, "walk");
  await tab.click("back", { screen: "times" });
  assert.equal(tab.state.selectedTimeId, slot.id);
  await tab.click("select-time", { timeId: tab.getAvailableTimeSlots()[1].id });
  assert.equal(tab.state.selectedActivityId, null);
  assert.equal(tab.state.scheduledActivities.length, 0);
});

test("returning to an open tab invalidates an expired selection and corrects its route", () => {
  const tab = openTab(createBrowser());
  chooseBooking(tab);
  tab.render();
  tab.setTime("2026-12-07T10:31:00");
  tab.fire("focus");
  assert.equal(tab.state.screen, "times");
  assert.equal(tab.globals.window.location.hash, "#times");
  assert.equal(tab.state.selectedTimeId, null);
  assert.equal(tab.state.selectedActivityId, null);
});

test("an unrelated tab booking keeps a still-valid selection", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  const selected = chooseBooking(second, 1);
  chooseBooking(first, 0);
  await first.click("confirm-booking");
  second.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(second.state.selectedTimeId, selected.id);
  assert.equal(second.state.selectedActivityId, "walk");
});

test("a valid selection stays visible when another tab frees earlier slots", () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slots = tab.domain.createTimeSlots();
  tab.state.scheduledActivities = slots.slice(0, 5).map((slot) => ({ slotId: slot.id, date: slot.date, time: slot.time, activityId: "walk" }));
  const selected = chooseBooking(tab, 4);
  tab.state.screen = "times";
  tab.render();
  tab.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(tab.state.selectedTimeId, selected.id);
  assert.ok(tab.getAvailableTimeSlots().some((slot) => slot.id === selected.id));
  assert.equal(tab.getAvailableTimeSlots().length, 5);
});

test("an unchanged refresh does not redraw the reading surface", () => {
  const tab = openTab(createBrowser());
  let redraws = 0;
  Object.defineProperty(tab.root, "innerHTML", { set() { redraws++; } });
  tab.fire("focus");
  assert.equal(redraws, 0);
});

test("invalid dates, times and duplicate slots remain untouched", async () => {
  for (const items of [
    [{ date: "2026-02-30", time: "10:30", slotId: "2026-02-30|10:30", activityId: "walk" }],
    [{ date: "2026-12-07", time: "25:30", slotId: "2026-12-07|25:30", activityId: "walk" }],
    Array.from({ length: 2 }, () => ({ date: "2026-12-07", time: "10:30", slotId: "2026-12-07|10:30", activityId: "walk" })),
  ]) {
    const browser = createBrowser();
    const raw = JSON.stringify({ version: 1, items });
    browser.values.set(BOOKING_KEY, raw);
    const tab = openTab(browser);
    assert.equal(tab.state.scheduledActivities.length, 0);
    chooseBooking(tab);
    await tab.click("confirm-booking");
    assert.equal(browser.values.get(BOOKING_KEY), raw);
  }
});

test("a reset of an unchanged plan succeeds and restores available slots", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  await tab.click("reset-plan");
  assert.equal(saved(browser, BOOKING_KEY).length, 0);
  assert.equal(tab.getAvailableTimeSlots()[0].id, slot.id);
});

test("both locales have matching message keys and interpolation fields", () => {
  const { messages } = openTab(createBrowser());
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.sv).sort());
  const fields = (message) => [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const key of Object.keys(messages.en)) {
    assert.deepEqual(fields(messages.en[key]), fields(messages.sv[key]), key);
  }
});

test("English is the default and unsupported saved locales are not trusted", () => {
  for (const locale of [null, "zh-CN", "toString", "__proto__", "not-a-locale"]) {
    const browser = createBrowser();
    if (locale !== null) browser.values.set("acta-diurna.locale.v1", locale);
    const tab = openTab(browser);
    assert.equal(tab.state.locale, "en");
    assert.equal(tab.globals.document.documentElement.lang, "en");
    assert.equal(tab.globals.document.title, "Acta Diurna — A place to land");
    assert.match(tab.root.innerHTML, /A little room/);
    assert.doesNotMatch(tab.root.innerHTML, /[ÅÄÖåäö]/);
  }
});

test("a saved Swedish locale restores the interface and weekly summary", () => {
  const browser = createBrowser();
  browser.values.set("acta-diurna.locale.v1", "sv");
  const tab = openTab(browser);
  assert.equal(tab.globals.document.documentElement.lang, "sv");
  assert.match(tab.root.innerHTML, /Lite plats/);
  assert.match(tab.root.innerHTML, /Small is not a lesser size/);
  tab.show("planner");
  assert.match(tab.root.innerHTML, /0 aktiviteter är planerade den här veckan/);
  assert.doesNotMatch(tab.root.innerHTML, /This week|planned this week/);
});

test("changing language preserves drafts, original stones and existing storage", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  await tab.click("keep-landing");
  await tab.submit("Mina egna ord 中文 <img src=x>");
  const original = browser.values.get(STONES_KEY);
  const sources = JSON.stringify(tab.landings);
  tab.state.draft = "  Still writing 中文\n<keep this>  ";
  tab.show("write");
  tab.changeLocale("sv");
  assert.equal(tab.state.draft, "  Still writing 中文\n<keep this>  ");
  assert.equal(tab.state.screen, "write");
  assert.match(tab.root.innerHTML, /&lt;keep this&gt;/);
  assert.equal(browser.values.get(STONES_KEY), original);
  assert.equal(JSON.stringify(tab.landings), sources);
  assert.equal(browser.values.get("acta-diurna.locale.v1"), "sv");
  assert.equal(openTab(browser).state.locale, "sv");
});

test("changing language during review keeps selections and does not save a booking", () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const selected = chooseBooking(tab);
  tab.state.energyLevel = "low";
  tab.state.userPreferences = { location: "outdoors", equipment: ["bike"] };
  tab.render();
  tab.changeLocale("sv");
  assert.equal(tab.state.screen, "confirmation");
  assert.equal(tab.state.selectedTimeId, selected.id);
  assert.equal(tab.state.selectedActivityId, "walk");
  assert.equal(tab.state.energyLevel, "low");
  assert.equal(tab.state.userPreferences.location, "outdoors");
  assert.equal(saved(browser, BOOKING_KEY).length, 0);
  assert.match(tab.root.innerHTML, /Promenad/);
  tab.changeLocale("en");
  assert.match(tab.root.innerHTML, /Walk/);
  assert.equal(tab.state.selectedTimeId, selected.id);
});

test("language storage failures are visible without preventing the rest of the app", () => {
  const browser = createBrowser();
  const read = browser.localStorage.getItem;
  browser.localStorage.getItem = (key) => {
    if (key === "acta-diurna.locale.v1") throw new Error("Storage blocked");
    return read(key);
  };
  const tab = openTab(browser);
  assert.equal(tab.state.locale, "en");
  assert.equal(tab.state.localeWarning, "locale.readWarning");
  assert.match(tab.root.innerHTML, /language preference could not be read/);
  browser.failWrites = true;
  tab.changeLocale("sv");
  assert.equal(tab.state.locale, "sv");
  assert.equal(tab.state.localeWarning, "locale.saveWarning");
  assert.match(tab.root.innerHTML, /språkvalet kunde inte sparas/);
  assert.equal(saved(browser, STONES_KEY).length, 0);
});

test("active warnings are translated when the interface language changes", () => {
  const tab = openTab(createBrowser());
  tab.state.storageWarning = "warning.slotUnavailable";
  tab.show("planner");
  assert.match(tab.root.innerHTML, /no longer available/);
  tab.changeLocale("sv");
  assert.match(tab.root.innerHTML, /inte längre ledig/);
  assert.equal(tab.state.storageWarning, "warning.slotUnavailable");
});

test("every screen renders in both locales without missing messages", () => {
  const tab = openTab(createBrowser());
  for (const locale of ["en", "sv"]) {
    tab.changeLocale(locale);
    for (const screen of ["home", "pile", "write", "paths", "planner", "times", "activities", "confirmation", "fire"]) {
      chooseBooking(tab);
      tab.show(screen);
      assert.doesNotMatch(tab.root.innerHTML, /undefined|\{minutes\}|\{count\}|>activity\.|>context\./, `${locale}:${screen}`);
      if (locale === "en") assert.doesNotMatch(tab.root.innerHTML, /[ÅÄÖåäö]/, screen);
    }
  }
});

test("all recommendation contexts keep their original tie order in both locales", () => {
  const tab = openTab(createBrowser());
  const originalNames = { cycle: "Cykelrunda", walk: "Promenad", "cross-trainer": "Crosstrainer", bodyweight: "Kroppsviktsträning" };
  const slot = chooseBooking(tab);
  for (const locale of ["en", "sv"]) {
    tab.changeLocale(locale);
    for (const energy of [null, "low", "normal", "high"]) {
      for (const location of [null, "indoors", "outdoors"]) {
        for (const equipment of [null, [], ["bike"], ["cross-trainer"], ["bike", "cross-trainer"]]) {
          const context = { energy, location, equipment };
          const recommendations = tab.domain.getRecommendations(slot, context);
          const expected = [...recommendations].sort((left, right) => right.score - left.score || originalNames[left.activity.id].localeCompare(originalNames[right.activity.id]));
          assert.equal(recommendations.map(({ activity }) => activity.id).join(","), expected.map(({ activity }) => activity.id).join(","));
          tab.state.energyLevel = energy;
          tab.state.userPreferences = { location, equipment };
          tab.show("activities");
          assert.doesNotMatch(tab.root.innerHTML, /undefined|\{activity\}|\{equipment\}/);
          if (locale === "en") assert.doesNotMatch(tab.root.innerHTML, /[ÅÄÖåäö]/);
        }
      }
    }
  }
});

test("tabs using different languages can save original stones concurrently", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  second.changeLocale("sv");
  second.state.landingIndex = 1;
  await Promise.all([first.click("keep-landing"), second.click("keep-landing")]);
  assert.equal(first.state.locale, "en");
  assert.equal(second.state.locale, "sv");
  const stones = saved(browser, STONES_KEY);
  assert.equal(stones.length, 2);
  for (const stone of stones) assert.equal(stone.text, first.landings.find((landing) => landing.id === stone.sourceId).text);
});

test("localised times retain 24-hour values and weekly copy uses singular and plural", () => {
  const tab = openTab(createBrowser());
  for (const locale of ["en", "sv"]) {
    tab.changeLocale(locale);
    assert.equal(tab.formatTime("00:00"), "00:00");
    assert.equal(tab.formatTime("16:30"), "16:30");
    for (const count of [0, 1, 2, 8]) {
      tab.state.scheduledActivities = Array.from({ length: count }, (_, index) => ({ date: "2026-12-07", time: "10:30", slotId: `test-${index}`, activityId: "walk" }));
      tab.show("planner");
      const message = locale === "en"
        ? `${count} ${count === 1 ? "activity is" : "activities are"} planned this week.`
        : `${count} ${count === 1 ? "aktivitet är planerad" : "aktiviteter är planerade"} den här veckan.`;
      assert.ok(tab.root.innerHTML.includes(message));
    }
  }
});

test("weekly awareness counts only the current local week, including counts above seven", () => {
  const { domain } = openTab(createBrowser());
  const sunday = new Date("2026-12-13T23:59:59");
  const monday = new Date("2026-12-14T00:00:00");
  for (let count = 0; count <= 9; count++) {
    const bookings = Array.from({ length: count }, () => ({ date: "2026-12-13" }));
    bookings.push({ date: "2026-12-06" }, { date: "2026-12-14" });
    const summary = domain.getWeeklyAwareness(bookings, sunday);
    assert.equal(summary.activitiesThisWeek, count);
    assert.equal(summary.label, count === 0 ? "Open Horizon" : count <= 2 ? "Light Activity" : count <= 4 ? "Steady Activity" : count <= 6 ? "High Activity" : "Full Week");
    assert.equal(domain.getWeeklyAwareness(bookings, monday).activitiesThisWeek, 1);
    assert.equal(domain.getWeeklyGuidance(summary).message, `${count} ${count === 1 ? "activity is" : "activities are"} planned this week.`);
  }
});

test("opening and cancelling booking removal uses an in-page snapshot without writing", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  const booking = saved(browser, BOOKING_KEY)[0];
  const before = [...browser.values];
  assert.equal(tab.state.removingBooking, null);
  tab.globals.window.confirm = () => assert.fail("Booking removal must not use a native dialog");
  browser.writes.length = 0;

  await tab.click("remove-booking", { bookingId: slot.id });
  assert.deepEqual({ ...tab.state.removingBooking }, booking);
  assert.notEqual(tab.state.removingBooking, tab.state.scheduledActivities[0]);
  assert.equal(tab.state.screen, "planner");
  assert.match(tab.root.innerHTML, /data-action="cancel-booking-removal"/);
  assert.match(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.equal(browser.writes.length, 0);
  assert.deepEqual([...browser.values], before);

  await tab.click("cancel-booking-removal");
  assert.equal(tab.state.removingBooking, null);
  assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.deepEqual(renderedBookingIds(tab), [slot.id]);
  assert.equal(browser.writes.length, 0);
  assert.deepEqual([...browser.values], before);
});

test("targeted removal frees a future slot and preserves another plan, private stones and preferences on reload", async () => {
  const browser = createBrowser();
  const preferencesKey = "training-planner.user-preferences.v1";
  const preferences = { location: "outdoors", equipment: ["bike"] };
  browser.values.set(preferencesKey, JSON.stringify({ version: 1, ...preferences }));
  const tab = openTab(browser);
  await tab.click("keep-landing");
  await tab.submit("Private words 中文 <keep me>");
  const removed = chooseBooking(tab);
  await tab.click("confirm-booking");
  const retained = chooseBooking(tab);
  await tab.click("confirm-booking");
  const other = saved(browser, BOOKING_KEY).find((booking) => booking.slotId === retained.id);
  const stonesBefore = browser.values.get(STONES_KEY);
  const preferencesBefore = browser.values.get(preferencesKey);
  tab.globals.window.confirm = () => assert.fail("Use the in-page confirmation");
  browser.writes.length = 0;

  await tab.click("remove-booking", { bookingId: removed.id });
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), [other]);
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, null);
  assert.equal(tab.state.screen, "planner");
  assert.deepEqual(renderedBookingIds(tab), [retained.id]);
  assert.ok(tab.getAvailableTimeSlots().some((slot) => slot.id === removed.id));
  assert.ok(!tab.getAvailableTimeSlots().some((slot) => slot.id === retained.id));
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("week.one")));
  assert.deepEqual(browser.writes.map(({ key }) => key), [BOOKING_KEY]);
  assert.equal(browser.values.get(STONES_KEY), stonesBefore);
  assert.equal(browser.values.get(preferencesKey), preferencesBefore);

  const reloaded = openTab(browser);
  await reloaded.click("navigate", { screen: "planner" });
  assert.deepEqual(renderedBookingIds(reloaded), [retained.id]);
  assert.equal(reloaded.state.scheduledActivities.length, 1);
  assert.equal(reloaded.state.stones.length, 2);
  assert.ok(reloaded.state.stones.some((stone) => stone.text === "Private words 中文 <keep me>"));
  assert.equal(JSON.stringify(reloaded.state.userPreferences), JSON.stringify(preferences));
  assert.ok(reloaded.getAvailableTimeSlots().some((slot) => slot.id === removed.id));
});

test("removing the last booking renders an intentional empty list and a zero weekly summary", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  await tab.click("remove-booking", { bookingId: slot.id });
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), []);
  assert.equal(tab.state.scheduledActivities.length, 0);
  assert.equal(tab.state.removingBooking, null);
  assert.match(tab.root.innerHTML, /id="bookings-heading"/);
  assert.deepEqual(renderedBookingIds(tab), []);
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.empty")));
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("week.many", { count: 0 })));
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("planner.empty")));
  assert.doesNotMatch(tab.root.innerHTML, /data-action="(?:remove-booking|confirm-booking-removal)"/);
  const writes = browser.writes.length;
  await tab.click("confirm-booking-removal");
  assert.equal(browser.writes.length, writes);

  const reloaded = openTab(browser);
  await reloaded.click("navigate", { screen: "planner" });
  assert.deepEqual(renderedBookingIds(reloaded), []);
  assert.ok(visibleText(reloaded.root.innerHTML).includes(reloaded.t("bookings.empty")));
  assert.ok(visibleText(reloaded.root.innerHTML).includes(reloaded.t("week.many", { count: 0 })));
});

test("unreadable booking storage is not presented as an empty list and recovers without writing", async () => {
  const browser = createBrowser();
  browser.values.set(BOOKING_KEY, "not-json");
  const tab = openTab(browser);
  await tab.click("navigate", { screen: "planner" });
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.unavailable")));
  assert.ok(!visibleText(tab.root.innerHTML).includes(tab.t("bookings.empty")));
  assert.equal(browser.values.get(BOOKING_KEY), "not-json");
  const slot = tab.domain.createTimeSlots()[0];
  const restored = JSON.stringify({ version: 1, items: [{ slotId: slot.id, date: slot.date, time: slot.time, activityId: "walk" }] });
  browser.values.set(BOOKING_KEY, restored);
  tab.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.deepEqual(renderedBookingIds(tab), [slot.id]);
  assert.equal(tab.state.storageWarning, null);
  assert.equal(browser.values.get(BOOKING_KEY), restored);
  assert.equal(browser.writes.length, 0);
});

test("an unreadable storage refresh hides stale removal controls until recovery", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  await tab.click("remove-booking", { bookingId: slot.id });
  const original = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  browser.values.set(BOOKING_KEY, "not-json");
  tab.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, "warning.planRead");
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.unavailable")));
  assert.doesNotMatch(tab.root.innerHTML, /data-action="(?:remove-booking|confirm-booking-removal)"/);
  browser.values.set(BOOKING_KEY, original);
  tab.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, null);
  assert.deepEqual(renderedBookingIds(tab), [slot.id]);
  assert.equal(browser.writes.length, 0);
});

test("a new planner shows its empty saved-booking section without creating storage", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  await tab.click("navigate", { screen: "planner" });
  assert.match(tab.root.innerHTML, /id="bookings-heading"/);
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.heading")));
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.empty")));
  assert.deepEqual(renderedBookingIds(tab), []);
  assert.equal(browser.values.has(BOOKING_KEY), false);
  assert.equal(browser.writes.length, 0);
});

test("saved bookings show future plans ascending then earlier plans newest-first with visible full dates", async () => {
  const browser = createBrowser();
  const tab = openTab(browser, "2025-12-28T09:00:00");
  const earlierNewer = chooseBooking(tab, 1);
  await tab.click("confirm-booking");
  const earlierOlder = chooseBooking(tab, 0);
  await tab.click("confirm-booking");
  tab.setTime("2026-12-07T09:00:00");
  const futureLater = chooseBooking(tab, 3);
  await tab.click("confirm-booking");
  const futureSooner = chooseBooking(tab, 0);
  await tab.click("confirm-booking");
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  tab.render();

  assert.deepEqual(renderedBookingIds(tab), [futureSooner.id, futureLater.id, earlierNewer.id, earlierOlder.id]);
  const section = tab.root.innerHTML.slice(tab.root.innerHTML.indexOf('id="bookings-heading"'));
  const text = visibleText(section);
  for (const key of ["bookings.upcoming", "bookings.earlier", "bookings.earlierNote"]) {
    assert.ok(text.includes(tab.t(key)), key);
  }
  assert.ok(text.indexOf(tab.t("bookings.upcoming")) < text.indexOf(tab.t("bookings.earlier")));
  assert.ok((text.match(/\b2025\b/g) ?? []).length >= 2, "Each earlier date includes its year in visible text");
  assert.ok((text.match(/\b2026\b/g) ?? []).length >= 2, "Each future date includes its year in visible text");
  for (const day of ["7", "10", "29", "30"]) assert.match(text, new RegExp(`\\b${day}\\b`));
  assert.match(text, /Dec(?:ember)?/i);
  assert.match(text, /10:30/);
  assert.match(text, /16:30/);
  assert.equal(browser.values.get(BOOKING_KEY), before);
  assert.equal(browser.writes.length, 0);
});

test("a removal waits for the booking lock and preserves an unrelated save queued ahead of it", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const target = chooseBooking(first);
  await first.click("confirm-booking");
  const second = openTab(browser);
  const added = chooseBooking(second);
  await first.click("remove-booking", { bookingId: target.id });
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  let release;
  const hold = browser.locks.request(BOOKING_KEY, {}, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const saving = second.click("confirm-booking");
  const removing = first.click("confirm-booking-removal");
  try {
    assert.equal(browser.values.get(BOOKING_KEY), before);
    assert.equal(browser.writes.length, 0);
    assert.equal(first.state.saving, true);
  } finally {
    release();
    await Promise.all([hold, saving, removing]);
  }
  assert.deepEqual(saved(browser, BOOKING_KEY).map((booking) => booking.slotId), [added.id]);
  assert.equal(first.state.removingBooking, null);
  assert.deepEqual(renderedBookingIds(first), [added.id]);
  assert.equal(openTab(browser).state.scheduledActivities.length, 1);
});

test("confirming a stale missing booking is a no-write no-op with a distinct notice", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const target = chooseBooking(first);
  await first.click("confirm-booking");
  const retained = chooseBooking(first);
  await first.click("confirm-booking");
  const second = openTab(browser);
  await second.click("navigate", { screen: "planner" });
  await first.click("remove-booking", { bookingId: target.id });
  await second.click("remove-booking", { bookingId: target.id });
  await second.click("confirm-booking-removal");
  const removedNotice = second.status.textContent;
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  first.status.textContent = "";

  await first.click("confirm-booking-removal");
  assert.equal(first.state.removingBooking, null);
  assert.equal(browser.values.get(BOOKING_KEY), before);
  assert.equal(browser.writes.length, 0);
  assert.deepEqual(renderedBookingIds(first), [retained.id]);
  assert.ok(first.status.textContent?.trim());
  assert.notEqual(first.status.textContent, removedNotice);
  assert.doesNotMatch(first.root.innerHTML, /data-action="confirm-booking-removal"/);
});

test("a changed activity in the confirmed slot cancels stale removal and preserves fresh storage", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  chooseBooking(tab);
  await tab.click("confirm-booking");
  const [original, other] = saved(browser, BOOKING_KEY);
  await tab.click("remove-booking", { bookingId: target.id });
  const replacement = [{ ...original, activityId: "cycle" }, other];
  const fresh = JSON.stringify({ version: 1, items: replacement });
  browser.values.set(BOOKING_KEY, fresh);
  browser.writes.length = 0;

  await tab.click("confirm-booking-removal");
  assert.equal(browser.values.get(BOOKING_KEY), fresh);
  assert.equal(browser.writes.length, 0);
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, "warning.bookingChanged");
  assert.equal(tab.state.scheduledActivities.find((booking) => booking.slotId === target.id).activityId, "cycle");
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("warning.bookingChanged")));
  assert.match(tab.root.innerHTML, /Bike ride/);
  assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
});

test("malformed booking storage preserves a pending removal and can be retried after recovery", async () => {
  for (const malformed of ["not-json", JSON.stringify({ version: 99, items: [] })]) {
    const browser = createBrowser();
    const tab = openTab(browser);
    const slot = chooseBooking(tab);
    await tab.click("confirm-booking");
    const pending = saved(browser, BOOKING_KEY)[0];
    const original = browser.values.get(BOOKING_KEY);
    await tab.click("remove-booking", { bookingId: slot.id });
    browser.values.set(BOOKING_KEY, malformed);
    browser.writes.length = 0;
    tab.status.textContent = "";

    await tab.click("confirm-booking-removal");
    assert.equal(browser.values.get(BOOKING_KEY), malformed);
    assert.equal(browser.writes.length, 0);
    assertRemovalFailed(tab, pending);
    browser.values.set(BOOKING_KEY, original);
    await tab.click("confirm-booking-removal");
    assert.deepEqual(saved(browser, BOOKING_KEY), []);
    assert.equal(tab.state.removingBooking, null);
    assert.equal(tab.state.storageWarning, null);
  }
});

test("blocked storage reads keep booking removal pending without making a success claim", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  const pending = saved(browser, BOOKING_KEY)[0];
  const original = browser.values.get(BOOKING_KEY);
  await tab.click("remove-booking", { bookingId: slot.id });
  const read = browser.localStorage.getItem;
  browser.localStorage.getItem = (key) => {
    if (key === BOOKING_KEY) throw new Error("Storage blocked");
    return read(key);
  };
  browser.writes.length = 0;
  tab.status.textContent = "";

  await tab.click("confirm-booking-removal");
  assert.equal(browser.values.get(BOOKING_KEY), original);
  assert.equal(browser.writes.length, 0);
  assertRemovalFailed(tab, pending);
  browser.localStorage.getItem = read;
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), []);
  assert.equal(tab.state.removingBooking, null);
});

test("a booking removal write failure preserves the record and confirmation for retry", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  const pending = saved(browser, BOOKING_KEY)[0];
  const original = browser.values.get(BOOKING_KEY);
  await tab.click("remove-booking", { bookingId: slot.id });
  browser.failWrites = true;
  browser.writes.length = 0;
  tab.status.textContent = "";

  await tab.click("confirm-booking-removal");
  assert.equal(browser.values.get(BOOKING_KEY), original);
  assert.equal(tab.state.scheduledActivities.length, 1);
  assertRemovalFailed(tab, pending);
  assert.deepEqual(browser.writes.map(({ key }) => key), [BOOKING_KEY]);
  browser.failWrites = false;
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), []);
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, null);
});

test("missing or rejected booking locks refuse removal and retain its confirmation for retry", async () => {
  for (const locks of [undefined, { request: () => Promise.reject(new Error("Lock request rejected")) }]) {
    const browser = createBrowser();
    const tab = openTab(browser);
    const slot = chooseBooking(tab);
    await tab.click("confirm-booking");
    const pending = saved(browser, BOOKING_KEY)[0];
    const original = browser.values.get(BOOKING_KEY);
    await tab.click("remove-booking", { bookingId: slot.id });
    tab.globals.navigator.locks = locks;
    browser.writes.length = 0;
    tab.status.textContent = "";

    await tab.click("confirm-booking-removal");
    assert.equal(browser.values.get(BOOKING_KEY), original);
    assert.equal(browser.writes.length, 0);
    assertRemovalFailed(tab, pending);
    tab.globals.navigator.locks = browser.locks;
    await tab.click("confirm-booking-removal");
    assert.deepEqual(saved(browser, BOOKING_KEY), []);
    assert.equal(tab.state.removingBooking, null);
  }
});

test("removing an earlier booking at its start time never restores an expired sample slot", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const slot = chooseBooking(tab);
  await tab.click("confirm-booking");
  const now = `${slot.date}T${slot.time}:00`;
  tab.setTime(now);
  tab.fire("focus");
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.earlier")));
  const available = Array.from(tab.getAvailableTimeSlots(), (item) => item.id);
  assert.ok(!available.includes(slot.id));
  await tab.click("remove-booking", { bookingId: slot.id });
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), []);
  assert.equal(tab.getTimeSlot(slot.id), null);
  assert.deepEqual(Array.from(tab.getAvailableTimeSlots(), (item) => item.id), available);
  const reloaded = openTab(browser, now);
  assert.ok(!reloaded.getAvailableTimeSlots().some((item) => item.id === slot.id));
});

test("booking lists and in-page removal translate while language switching preserves the target and selections", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  const pending = saved(browser, BOOKING_KEY)[0];
  const selected = chooseBooking(tab);
  tab.state.energyLevel = "low";
  tab.state.userPreferences = { location: "outdoors", equipment: ["bike"] };
  await tab.click("back", { screen: "planner" });
  await tab.click("remove-booking", { bookingId: target.id });
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;

  for (const locale of ["en", "sv", "en", "sv"]) {
    for (const key of ["heading", "upcoming", "earlier", "earlierNote", "empty", "removeLabel", "removePrompt", "keep", "confirmRemove"]) {
      assert.equal(typeof tab.messages[locale][`bookings.${key}`], "string", `${locale}:bookings.${key}`);
      assert.ok(tab.messages[locale][`bookings.${key}`].trim());
    }
    tab.changeLocale(locale);
    assert.equal(tab.state.screen, "planner");
    assert.deepEqual({ ...tab.state.removingBooking }, pending);
    assert.equal(tab.state.selectedTimeId, selected.id);
    assert.equal(tab.state.selectedActivityId, "walk");
    assert.equal(tab.state.energyLevel, "low");
    assert.equal(tab.state.userPreferences.location, "outdoors");
    assert.deepEqual(Array.from(tab.state.userPreferences.equipment), ["bike"]);
    assert.deepEqual(Array.from(tab.state.scheduledActivities, (booking) => booking.slotId), [target.id]);
    const text = visibleText(tab.root.innerHTML);
    for (const key of ["bookings.heading", "bookings.upcoming", "bookings.keep", "bookings.confirmRemove"]) {
      assert.ok(text.includes(tab.t(key)), `${locale}:${key}`);
    }
    for (const part of tab.messages[locale]["bookings.removePrompt"].split(/\{\w+\}/)) {
      assert.ok(text.includes(visibleText(part)), `${locale}:removal prompt`);
    }
    assert.match(text, locale === "en" ? /\bWalk\b/ : /\bPromenad\b/);
    assert.doesNotMatch(text, locale === "en" ? /\bPromenad\b/ : /\bWalk\b/);
    assert.match(text, /\b2026\b/);
    assert.match(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
    assert.doesNotMatch(tab.root.innerHTML, /bookings\.|\{(?:activity|date|time)\}/);
    assert.equal(browser.values.get(BOOKING_KEY), before);
  }
  assert.ok(browser.writes.every(({ key }) => key === "acta-diurna.locale.v1"));
  await tab.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY), []);
  assert.equal(tab.state.locale, "sv");
  assert.equal(tab.state.removingBooking, null);
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.empty")));
});

test("a booking storage event cancels removal when another tab removed its target", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const target = chooseBooking(first);
  await first.click("confirm-booking");
  const retained = chooseBooking(first);
  await first.click("confirm-booking");
  const second = openTab(browser);
  await second.click("navigate", { screen: "planner" });
  await first.click("remove-booking", { bookingId: target.id });
  await second.click("remove-booking", { bookingId: target.id });
  await second.click("confirm-booking-removal");
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;

  first.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(first.state.removingBooking, null);
  assert.deepEqual(renderedBookingIds(first), [retained.id]);
  assert.doesNotMatch(first.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.equal(browser.values.get(BOOKING_KEY), before);
  assert.equal(browser.writes.length, 0);
});

test("a booking storage event cancels a changed target without deleting its replacement", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  const original = saved(browser, BOOKING_KEY)[0];
  await tab.click("remove-booking", { bookingId: target.id });
  const fresh = JSON.stringify({ version: 1, items: [{ ...original, activityId: "cycle" }] });
  browser.values.set(BOOKING_KEY, fresh);
  browser.writes.length = 0;

  tab.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.storageWarning, "warning.bookingChanged");
  assert.equal(browser.values.get(BOOKING_KEY), fresh);
  assert.equal(browser.writes.length, 0);
  assert.match(tab.root.innerHTML, /Bike ride/);
  assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  await tab.click("confirm-booking-removal");
  assert.equal(browser.values.get(BOOKING_KEY), fresh);
  assert.equal(browser.writes.length, 0);
});

test("an unrelated booking storage event retains the pending removal and the new plan", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const target = chooseBooking(first);
  await first.click("confirm-booking");
  const pending = saved(browser, BOOKING_KEY)[0];
  const second = openTab(browser);
  await first.click("remove-booking", { bookingId: target.id });
  const added = chooseBooking(second);
  await second.click("confirm-booking");
  browser.writes.length = 0;

  first.fire("storage", { storageArea: browser.localStorage, key: BOOKING_KEY });
  assert.deepEqual({ ...first.state.removingBooking }, pending);
  assert.deepEqual(Array.from(first.state.scheduledActivities, (booking) => booking.slotId), [target.id, added.id]);
  assert.ok(renderedBookingIds(first).includes(added.id));
  assert.match(first.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.equal(browser.writes.length, 0);
  await first.click("confirm-booking-removal");
  assert.deepEqual(saved(browser, BOOKING_KEY).map((booking) => booking.slotId), [added.id]);
});

test("a storage clear event cancels pending booking removal without resurrecting a plan", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  await tab.click("remove-booking", { bookingId: target.id });
  browser.values.clear();
  browser.writes.length = 0;

  tab.fire("storage", { storageArea: browser.localStorage, key: null });
  assert.equal(tab.state.removingBooking, null);
  assert.equal(tab.state.scheduledActivities.length, 0);
  assert.deepEqual(renderedBookingIds(tab), []);
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("bookings.empty")));
  assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  await tab.click("confirm-booking-removal");
  assert.equal(browser.values.has(BOOKING_KEY), false);
  assert.equal(browser.writes.length, 0);
});

test("leaving Planning by navigation or browser history cancels removal without writing", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  for (const screen of ["home", "pile", "paths"]) {
    await tab.click("navigate", { screen: "planner" });
    await tab.click("remove-booking", { bookingId: target.id });
    await tab.click("navigate", { screen });
    assert.equal(tab.state.screen, screen);
    assert.equal(tab.state.removingBooking, null);
    assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  }
  await tab.click("navigate", { screen: "planner" });
  await tab.click("remove-booking", { bookingId: target.id });
  tab.globals.window.location.hash = "#home";
  tab.fire("popstate");
  assert.equal(tab.state.screen, "home");
  assert.equal(tab.state.removingBooking, null);
  await tab.click("navigate", { screen: "planner" });
  assert.doesNotMatch(tab.root.innerHTML, /data-action="confirm-booking-removal"/);
  assert.deepEqual(renderedBookingIds(tab), [target.id]);
  assert.equal(browser.values.get(BOOKING_KEY), before);
  assert.equal(browser.writes.length, 0);
});

test("the saved-booking list appears only on Planning, never home or booking-flow screens", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const target = chooseBooking(tab);
  await tab.click("confirm-booking");
  assert.match(tab.root.innerHTML, /id="bookings-heading"/);
  assert.deepEqual(renderedBookingIds(tab), [target.id]);
  const before = browser.values.get(BOOKING_KEY);
  browser.writes.length = 0;
  const assertNoList = () => {
    assert.doesNotMatch(tab.root.innerHTML, /id="bookings-heading"|data-action="(?:remove-booking|confirm-booking-removal)"/);
    assert.deepEqual(renderedBookingIds(tab), []);
  };
  for (const screen of ["home", "pile", "write", "paths"]) {
    await tab.click("navigate", { screen });
    assertNoList();
  }
  await tab.click("navigate", { screen: "planner" });
  await tab.click("show-times");
  assertNoList();
  await tab.click("select-time", { timeId: tab.getAvailableTimeSlots()[0].id });
  await tab.click("confirm-time");
  assert.equal(tab.state.screen, "activities");
  assertNoList();
  await tab.click("select-activity", { activityId: "walk" });
  await tab.click("confirm-activity");
  assert.equal(tab.state.screen, "confirmation");
  assertNoList();
  assert.equal(browser.values.get(BOOKING_KEY), before);
  assert.equal(browser.writes.length, 0);
});

test("missing and empty draft collections restore no checkpoint without writing", () => {
  for (const raw of [undefined, JSON.stringify({ version: 1, items: [] })]) {
    const browser = createBrowser();
    if (raw !== undefined) browser.values.set(DRAFT_KEY, raw);
    const tab = openTab(browser);
    assert.equal(tab.state.draftCheckpoint, null);
    assert.equal(tab.state.draft, "");
    assert.equal(tab.state.draftWarning, null);
    assert.equal(browser.values.get(DRAFT_KEY), raw);
    assert.equal(browser.writes.length, 0);
    assertUnloadWarning(tab, false);
  }
});

test("an explicit checkpoint round-trips exact Unicode and whitespace without a stone or booking", async () => {
  const browser = createBrowser();
  const tab = openTab(browser, "2026-12-07T09:00:00Z");
  const text = " \tÅäö 中文 𝄞 e\u0301\n<keep & \"these\" 'words'>\r\n\u00a0  ";
  tab.show("write");
  tab.input(text);
  await tab.click("keep-draft");
  const item = { id: "draft", text, savedAt: "2026-12-07T09:00:00.000Z" };
  assert.deepEqual(JSON.parse(browser.values.get(DRAFT_KEY)), { version: 1, items: [item] });
  assert.deepEqual({ ...tab.state.draftCheckpoint }, item);
  assert.equal(tab.state.draft, text);
  assert.equal(tab.state.draftWarning, null);
  assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY]);
  assert.equal(browser.values.has(STONES_KEY), false);
  assert.equal(browser.values.has(BOOKING_KEY), false);
  assert.equal(tab.state.stones.length, 0);
  assert.equal(tab.state.scheduledActivities.length, 0);

  const writes = browser.writes.length;
  const restored = openTab(browser);
  assert.equal(restored.state.draft, text);
  assert.deepEqual({ ...restored.state.draftCheckpoint }, item);
  assert.equal(restored.state.draftWarning, null);
  restored.show("write");
  assert.match(restored.root.innerHTML, /&lt;keep &amp;/);
  assert.doesNotMatch(restored.root.innerHTML, /<keep &/);
  assertUnloadWarning(restored, false);
  assert.equal(browser.writes.length, writes);
});

test("updating a checkpoint preserves the 4000-character boundary and keeps one item", async () => {
  const browser = createBrowser();
  const tab = openTab(browser, "2026-12-07T09:00:00Z");
  tab.show("write");
  tab.input("Earlier words");
  await tab.click("keep-draft");
  const earlier = saved(browser, DRAFT_KEY)[0];
  const text = ` \t${"界".repeat(3996)}\n `;
  assert.equal(text.length, 4000);
  tab.setTime("2026-12-07T09:01:00Z");
  tab.input(text);
  await tab.click("keep-draft");
  const items = saved(browser, DRAFT_KEY);
  assert.deepEqual(items, [{ id: "draft", text, savedAt: "2026-12-07T09:01:00.000Z" }]);
  assert.notEqual(items[0].savedAt, earlier.savedAt);
  assert.equal(tab.state.draft, text);
  assert.deepEqual({ ...tab.state.draftCheckpoint }, items[0]);
  assert.equal(openTab(browser).state.draft, text);
  assert.ok(browser.writes.every(({ key }) => key === DRAFT_KEY));
});

test("typing, navigation, history and refresh never autosave new or restored words", async () => {
  for (const restored of [false, true]) {
    const browser = createBrowser();
    if (restored) storeCheckpoint(browser, "Previously kept words");
    const before = [...browser.values];
    const tab = openTab(browser);
    const text = " \tUncheckpointed 中文 𝄞\n<still writing>  ";
    await tab.click("navigate", { screen: "write" });
    tab.input(text);
    for (const screen of ["home", "pile", "write"]) {
      await tab.click("navigate", { screen });
      assert.equal(tab.state.draft, text);
    }
    tab.globals.window.location.hash = "#home";
    tab.fire("popstate");
    tab.fire("focus");
    tab.fire("storage", { storageArea: browser.localStorage, key: STONES_KEY });
    assert.equal(tab.state.draft, text);
    assert.deepEqual([...browser.values], before);
    assert.equal(browser.writes.length, 0);
    assert.equal(openTab(browser).state.draft, restored ? "Previously kept words" : "");
    assert.equal(browser.writes.length, 0);
  }
});

test("checkpoint write failures preserve the tab's words and prior checkpoint for retry", async () => {
  for (const restored of [false, true]) {
    const browser = createBrowser();
    const prior = restored ? storeCheckpoint(browser, "Previously kept") : null;
    const before = browser.values.get(DRAFT_KEY);
    const tab = openTab(browser);
    const text = "  Keep my changed words 中文\n ";
    tab.show("write");
    tab.input(text);
    browser.failWrites = true;
    await tab.click("keep-draft");
    assert.equal(tab.state.draft, text);
    assert.equal(browser.values.get(DRAFT_KEY), before);
    if (prior) assert.deepEqual({ ...tab.state.draftCheckpoint }, prior);
    else assert.equal(tab.state.draftCheckpoint, null);
    assert.equal(tab.state.draftWarning, "warning.draftSave");
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("warning.draftSave")));
    assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY]);
    assert.equal(saved(browser, STONES_KEY).length, 0);
    assert.equal(saved(browser, BOOKING_KEY).length, 0);
    assert.equal(Boolean(tab.state.saving), false);
    assertUnloadWarning(tab, true);

    browser.failWrites = false;
    await tab.click("keep-draft");
    assert.equal(saved(browser, DRAFT_KEY)[0].text, text);
    assert.equal(tab.state.draftWarning, null);
    assert.equal(tab.state.draft, text);
    assertUnloadWarning(tab, false);
  }
});

test("missing and rejected locks refuse checkpoint writes with a draft-specific warning", async () => {
  for (const locks of [undefined, { request: () => Promise.reject(new Error("Lock request rejected")) }]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Previously kept");
    const before = browser.values.get(DRAFT_KEY);
    const tab = openTab(browser);
    tab.show("write");
    tab.input("This tab's unsaved words");
    tab.globals.navigator.locks = locks;
    await tab.click("keep-draft");
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.equal(browser.writes.length, 0);
    assert.equal(tab.state.draft, "This tab's unsaved words");
    assert.deepEqual({ ...tab.state.draftCheckpoint }, prior);
    assert.equal(tab.state.draftWarning, "warning.draftLock");
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("warning.draftLock")));
    assert.equal(Boolean(tab.state.saving), false);
    assertUnloadWarning(tab, true);
  }
});

test("blocked checkpoint reads never write a checkpoint but ordinary stone writing remains usable", async () => {
  const browser = createBrowser();
  storeCheckpoint(browser, "Unavailable checkpoint");
  const before = browser.values.get(DRAFT_KEY);
  const read = browser.localStorage.getItem;
  browser.localStorage.getItem = (key) => {
    if (key === DRAFT_KEY) throw new Error("Storage blocked");
    return read(key);
  };
  const tab = openTab(browser);
  assert.equal(tab.state.draftCheckpoint, null);
  assert.equal(tab.state.draftWarning, "warning.draftRead");
  assert.equal(browser.writes.length, 0);
  assertUnloadWarning(tab, false);
  tab.show("write");
  tab.input("Ordinary note 中文");
  await tab.click("keep-draft");
  assert.equal(tab.state.draft, "Ordinary note 中文");
  assert.equal(tab.state.draftWarning, "warning.draftRead");
  assert.equal(browser.writes.length, 0);
  await tab.submit("Ordinary note 中文");
  assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["Ordinary note 中文"]);
  assert.equal(tab.state.draft, "");
  assert.equal(browser.values.get(DRAFT_KEY), before);
  assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY]);
});

test("malformed checkpoint collections remain untouched without disabling ordinary notes", async () => {
  const item = { id: "draft", text: "Original words", savedAt: "2026-12-07T09:00:00.000Z" };
  const malformed = [
    "not-json", "null",
    JSON.stringify({ version: 99, items: [] }),
    JSON.stringify({ version: 1 }),
    JSON.stringify({ version: 1, items: null }),
    JSON.stringify({ version: 1, items: [item, { ...item, text: "Second checkpoint" }] }),
    ...[
      { ...item, id: "other" },
      { ...item, text: 42 },
      { ...item, text: "界".repeat(4001) },
      { ...item, savedAt: "not-a-date" },
      { ...item, savedAt: null },
    ].map((invalid) => JSON.stringify({ version: 1, items: [invalid] })),
  ];
  for (const raw of malformed) {
    const browser = createBrowser();
    browser.values.set(DRAFT_KEY, raw);
    const tab = openTab(browser);
    assert.equal(tab.state.draftCheckpoint, null, raw);
    assert.equal(tab.state.draft, "", raw);
    assert.equal(tab.state.draftWarning, "warning.draftRead", raw);
    assert.equal(browser.writes.length, 0, raw);
    assertUnloadWarning(tab, false);
    tab.show("write");
    tab.input("Keep these ordinary words");
    await tab.click("keep-draft");
    assert.equal(tab.state.draft, "Keep these ordinary words", raw);
    assert.equal(tab.state.draftWarning, "warning.draftRead", raw);
    assert.equal(browser.values.get(DRAFT_KEY), raw);
    assert.equal(browser.writes.length, 0, raw);
    await tab.submit("Keep these ordinary words");
    assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["Keep these ordinary words"], raw);
    assert.equal(browser.values.get(DRAFT_KEY), raw);
    assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY], raw);
  }
});

test("a checkpoint that becomes malformed after restore is reread and never overwritten", async () => {
  const browser = createBrowser();
  storeCheckpoint(browser, "Previously kept words");
  const tab = openTab(browser);
  tab.show("write");
  tab.input("This tab's changed words");
  const malformed = JSON.stringify({ version: 99, items: [] });
  browser.values.set(DRAFT_KEY, malformed);
  await tab.click("keep-draft");
  assert.equal(tab.state.draftWarning, "warning.draftRead");
  assert.equal(tab.state.draft, "This tab's changed words");
  assert.equal(browser.values.get(DRAFT_KEY), malformed);
  assert.equal(browser.writes.length, 0);
  await tab.submit("This tab's changed words");
  assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["This tab's changed words"]);
  assert.equal(browser.values.get(DRAFT_KEY), malformed);
  assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY]);
});

test("two already-open tabs cannot overwrite each other's first checkpoint", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  first.show("write");
  second.show("write");
  first.input("First tab's original words 中文");
  second.input("Second tab's still-unsaved words 𝄞");
  await Promise.all([first.click("keep-draft"), second.click("keep-draft")]);
  assert.equal(saved(browser, DRAFT_KEY).length, 1);
  assert.equal(saved(browser, DRAFT_KEY)[0].text, "First tab's original words 中文");
  assert.equal(first.state.draftWarning, null);
  assert.equal(second.state.draftWarning, "warning.draftChanged");
  assert.equal(second.state.draft, "Second tab's still-unsaved words 𝄞");
  assert.ok(visibleText(second.root.innerHTML).includes(second.t("warning.draftChanged")));
  assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY]);
  assert.equal(openTab(browser).state.draft, "First tab's original words 中文");
  assertUnloadWarning(second, true);
});

test("stale checkpoint writes compare both original text and savedAt", async () => {
  for (const changed of ["text", "savedAt"]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Shared checkpoint");
    const first = openTab(browser, "2026-12-07T09:00:00Z");
    const second = openTab(browser, "2026-12-07T09:00:00Z");
    first.show("write");
    second.show("write");
    if (changed === "savedAt") {
      first.input("Temporary other-tab change");
      await first.click("keep-draft");
      first.setTime("2026-12-07T09:01:00Z");
    }
    first.input(changed === "text" ? "Changed checkpoint" : prior.text);
    await first.click("keep-draft");
    const current = saved(browser, DRAFT_KEY)[0];
    assert.notEqual(current[changed], prior[changed]);
    const unchanged = changed === "text" ? "savedAt" : "text";
    assert.equal(current[unchanged], prior[unchanged]);
    const before = browser.values.get(DRAFT_KEY);
    browser.writes.length = 0;
    second.input("The stale tab's own words");
    await second.click("keep-draft");
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.equal(browser.writes.length, 0);
    assert.equal(second.state.draft, "The stale tab's own words");
    assert.equal(second.state.draftWarning, "warning.draftChanged");
  }
});

test("queued checkpoints reread under the existing exclusive collection lock", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  first.show("write");
  second.show("write");
  first.input("Queued first checkpoint");
  second.input("Queued stale checkpoint");
  let release;
  const hold = browser.locks.request(DRAFT_KEY, {}, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const request = browser.locks.request;
  const requests = [];
  browser.locks.request = (key, options, callback) => {
    requests.push({ key, mode: options.mode });
    return request(key, options, callback);
  };
  const savingFirst = first.click("keep-draft");
  const savingSecond = second.click("keep-draft");
  try {
    assert.equal(first.state.saving, true);
    assert.equal(second.state.saving, true);
    assert.equal(browser.values.has(DRAFT_KEY), false);
    assert.equal(browser.writes.length, 0);
    assert.deepEqual(requests, [
      { key: DRAFT_KEY, mode: "exclusive" },
      { key: DRAFT_KEY, mode: "exclusive" },
    ]);
  } finally {
    release();
    await Promise.all([hold, savingFirst, savingSecond]);
  }
  assert.equal(saved(browser, DRAFT_KEY)[0].text, "Queued first checkpoint");
  assert.equal(second.state.draft, "Queued stale checkpoint");
  assert.equal(second.state.draftWarning, "warning.draftChanged");
  assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY]);
});

test("a successful ordinary note saves its stone before clearing its prior checkpoint", async () => {
  for (const text of ["Original checkpoint", "  Edited note 中文 𝄞\n "]) {
    const browser = createBrowser();
    storeCheckpoint(browser, "Original checkpoint");
    const tab = openTab(browser);
    tab.show("write");
    tab.input(text);
    await tab.submit(text);
    const stones = saved(browser, STONES_KEY);
    assert.equal(stones.length, 1);
    assert.equal(stones[0].kind, "own");
    assert.equal(stones[0].text, text);
    assert.deepEqual(JSON.parse(browser.values.get(DRAFT_KEY)), { version: 1, items: [] });
    assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY, DRAFT_KEY]);
    assert.equal(tab.state.draft, "");
    assert.equal(tab.state.draftCheckpoint, null);
    assert.equal(tab.state.draftWarning, null);
    assert.equal(browser.values.has(BOOKING_KEY), false);
    assertUnloadWarning(tab, false);
    const writes = browser.writes.length;
    const restored = openTab(browser);
    assert.equal(restored.state.draft, "");
    assert.equal(restored.state.draftCheckpoint, null);
    assert.equal(restored.state.stones.length, 1);
    assert.equal(browser.writes.length, writes);
  }
});

test("failed ordinary note saves leave both the words and checkpoint untouched", async () => {
  for (const failure of ["write", "read", "lock"]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Previously kept words");
    const before = browser.values.get(DRAFT_KEY);
    const tab = openTab(browser);
    const text = "  Unsaved note 中文\n ";
    tab.show("write");
    tab.input(text);
    if (failure === "write") browser.failWrites = true;
    if (failure === "read") browser.values.set(STONES_KEY, "not-json");
    if (failure === "lock") tab.globals.navigator.locks = undefined;
    await tab.submit(text);
    assert.equal(tab.state.draft, text, failure);
    assert.deepEqual({ ...tab.state.draftCheckpoint }, prior, failure);
    assert.equal(browser.values.get(DRAFT_KEY), before, failure);
    assert.equal(tab.state.stones.length, 0, failure);
    assert.ok(tab.state.stonesWarning, failure);
    assert.ok(browser.writes.every(({ key }) => key !== DRAFT_KEY), failure);
    assert.equal(Boolean(tab.state.saving), false, failure);
    assertUnloadWarning(tab, true);
  }
});

test("ordinary note saves preserve a newer other-tab checkpoint by text and savedAt", async () => {
  for (const changed of ["text", "savedAt"]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Original checkpoint");
    const first = openTab(browser, "2026-12-07T09:00:00Z");
    const second = openTab(browser, "2026-12-07T09:00:00Z");
    first.show("write");
    second.show("write");
    first.input("First tab's finished note");
    if (changed === "savedAt") {
      second.input("Temporary other-tab change");
      await second.click("keep-draft");
      second.setTime("2026-12-07T09:01:00Z");
    }
    second.input(changed === "text" ? "Newer other-tab words 中文" : prior.text);
    await second.click("keep-draft");
    const newer = saved(browser, DRAFT_KEY)[0];
    assert.notEqual(newer[changed], prior[changed]);
    const before = browser.values.get(DRAFT_KEY);
    browser.writes.length = 0;
    await first.submit("First tab's finished note");
    assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["First tab's finished note"]);
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY]);
    assert.equal(first.state.draft, "");
    assert.equal(openTab(browser).state.draft, newer.text);
  }
});

test("a queued note keeps its submission checkpoint snapshot despite another tab's storage event", async () => {
  const browser = createBrowser();
  storeCheckpoint(browser, "Original checkpoint");
  const first = openTab(browser);
  const second = openTab(browser);
  first.show("write");
  second.show("write");
  first.input("Finished note waiting for its stone lock");
  let release;
  const hold = browser.locks.request(STONES_KEY, {}, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const writing = first.submit("Finished note waiting for its stone lock");
  let newer;
  try {
    assert.equal(first.state.saving, true);
    assertUnloadWarning(first, true);
    second.input("A newer checkpoint kept while the note waited");
    await second.click("keep-draft");
    newer = browser.values.get(DRAFT_KEY);
    first.fire("storage", { storageArea: browser.localStorage, key: DRAFT_KEY });
    assert.equal(first.state.draft, "Finished note waiting for its stone lock");
    assert.equal(browser.values.has(STONES_KEY), false);
  } finally {
    release();
    await Promise.all([hold, writing]);
  }
  assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["Finished note waiting for its stone lock"]);
  assert.equal(browser.values.get(DRAFT_KEY), newer);
  assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY, STONES_KEY]);
  assert.equal(first.state.draft, "");
  assert.equal(openTab(browser).state.draft, "A newer checkpoint kept while the note waited");
});

test("checkpoint clear failures are partial success: the stone is saved and the checkpoint remains", async () => {
  for (const failure of ["write", "lock"]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Retained checkpoint 中文");
    const before = browser.values.get(DRAFT_KEY);
    const tab = openTab(browser);
    tab.show("write");
    tab.input("The successfully saved note");
    if (failure === "write") {
      const write = browser.localStorage.setItem;
      browser.localStorage.setItem = (key, value) => {
        if (key === DRAFT_KEY) {
          browser.writes.push({ key, value });
          throw new Error("Checkpoint clear failed");
        }
        write(key, value);
      };
    } else {
      const request = browser.locks.request;
      browser.locks.request = (key, options, callback) => key === DRAFT_KEY
        ? Promise.reject(new Error("Checkpoint clear lock rejected"))
        : request(key, options, callback);
    }
    await tab.submit("The successfully saved note");
    assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["The successfully saved note"]);
    assert.equal(tab.state.stones.length, 1);
    assert.equal(tab.state.draft, "");
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.deepEqual({ ...tab.state.draftCheckpoint }, prior);
    assert.equal(tab.state.draftWarning, "warning.draftClear");
    assert.equal(Boolean(tab.state.saving), false);
    assert.deepEqual(browser.writes.map(({ key }) => key), failure === "write" ? [STONES_KEY, DRAFT_KEY] : [STONES_KEY]);
    tab.show("write");
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("warning.draftClear")));
    const restored = openTab(browser);
    assert.equal(restored.state.draft, prior.text);
    assert.equal(restored.state.stones.length, 1);
    assert.deepEqual({ ...restored.state.draftCheckpoint }, prior);
  }
});

test("an ordinary note without a prior checkpoint does not create draft storage", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  tab.show("write");
  tab.input("A note, not a checkpoint");
  await tab.submit("A note, not a checkpoint");
  assert.deepEqual(saved(browser, STONES_KEY).map(({ text }) => text), ["A note, not a checkpoint"]);
  assert.equal(browser.values.has(DRAFT_KEY), false);
  assert.deepEqual(browser.writes.map(({ key }) => key), [STONES_KEY]);
  assert.equal(tab.state.draftCheckpoint, null);
  assert.equal(tab.state.draft, "");
  assertUnloadWarning(tab, false);
});

test("beforeunload distinguishes exact stored checkpoint words from uncheckpointed changes", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  tab.show("write");
  assertUnloadWarning(tab, false);
  tab.input(" \t\n");
  assertUnloadWarning(tab, false);
  const text = " \tCheckpointed 中文 𝄞 e\u0301\n ";
  tab.input(text);
  assertUnloadWarning(tab, true);
  assert.equal(browser.writes.length, 0);
  await tab.click("keep-draft");
  const before = browser.values.get(DRAFT_KEY);
  const writes = browser.writes.length;
  assertUnloadWarning(tab, false);
  tab.input(` ${text}`);
  assertUnloadWarning(tab, true);
  tab.input(text);
  assertUnloadWarning(tab, false);
  tab.input("");
  assertUnloadWarning(tab, true);
  tab.input(text);
  assertUnloadWarning(tab, false);
  assert.equal(browser.values.get(DRAFT_KEY), before);
  browser.values.delete(DRAFT_KEY);
  assertUnloadWarning(tab, true);
  assert.equal(browser.values.has(DRAFT_KEY), false);
  assert.equal(browser.writes.length, writes);
});

test("beforeunload warns for unavailable or corrupt checkpoints without trying to repair storage", () => {
  for (const failure of ["lock", "corrupt", "read"]) {
    const browser = createBrowser();
    storeCheckpoint(browser, "Exactly checkpointed words");
    const tab = openTab(browser);
    assertUnloadWarning(tab, false);
    if (failure === "lock") tab.globals.navigator.locks = undefined;
    if (failure === "corrupt") browser.values.set(DRAFT_KEY, "not-json");
    if (failure === "read") {
      const read = browser.localStorage.getItem;
      browser.localStorage.getItem = (key) => {
        if (key === DRAFT_KEY) throw new Error("Checkpoint read unavailable");
        return read(key);
      };
    }
    const before = [...browser.values];
    assert.equal(tab.state.draft, "Exactly checkpointed words");
    assertUnloadWarning(tab, failure !== "lock");
    assert.deepEqual([...browser.values], before);
    assert.equal(browser.writes.length, 0);
  }
});

test("a newer other-tab checkpoint makes the older tab warn beforeunload even without a storage event", async () => {
  for (const changed of ["text", "savedAt"]) {
    const browser = createBrowser();
    const prior = storeCheckpoint(browser, "Original shared words");
    const older = openTab(browser, "2026-12-07T09:00:00Z");
    const newer = openTab(browser, "2026-12-07T09:00:00Z");
    older.show("write");
    newer.show("write");
    assertUnloadWarning(older, false);
    if (changed === "savedAt") {
      newer.input("Temporary other-tab change");
      await newer.click("keep-draft");
      newer.setTime("2026-12-07T09:01:00Z");
    }
    newer.input(changed === "text" ? "Newer checkpoint words" : prior.text);
    await newer.click("keep-draft");
    assert.notEqual(saved(browser, DRAFT_KEY)[0][changed], prior[changed]);
    const before = browser.values.get(DRAFT_KEY);
    const writes = browser.writes.length;
    assert.equal(older.state.draft, prior.text);
    assertUnloadWarning(older, true);
    assertUnloadWarning(newer, false);
    older.fire("storage", { storageArea: browser.localStorage, key: DRAFT_KEY });
    assert.equal(older.state.draft, prior.text);
    assertUnloadWarning(older, true);
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.equal(browser.writes.length, writes);
  }
});

test("beforeunload warns while checkpoint and ordinary-note saves are waiting for a lock", async () => {
  for (const action of ["keep-draft", "submit"]) {
    const browser = createBrowser();
    storeCheckpoint(browser, "Exactly checkpointed words");
    const tab = openTab(browser);
    tab.show("write");
    assertUnloadWarning(tab, false);
    const text = action === "submit" ? tab.state.draft : "Updated checkpoint words";
    tab.input(text);
    let release;
    const key = action === "submit" ? STONES_KEY : DRAFT_KEY;
    const hold = browser.locks.request(key, {}, () => new Promise((resolve) => { release = resolve; }));
    await Promise.resolve();
    const saving = action === "submit" ? tab.submit(text) : tab.click(action);
    try {
      assert.equal(tab.state.saving, true);
      assert.equal(browser.writes.length, 0);
      assertUnloadWarning(tab, true);
    } finally {
      release();
      await Promise.all([hold, saving]);
    }
    assert.equal(Boolean(tab.state.saving), false);
    assertUnloadWarning(tab, false);
  }
});

test("both locales render checkpoint controls, success status and draft warnings without untranslated keys", async () => {
  const labels = {};
  const notices = {};
  const untranslated = /\b(?:write|draft|notice|warning)\.[A-Za-z][\w.]*|\{(?:savedAt|time)\}/;
  for (const locale of ["en", "sv"]) {
    const browser = createBrowser();
    browser.values.set("acta-diurna.locale.v1", locale);
    const tab = openTab(browser);
    tab.show("write");
    const control = tab.root.innerHTML.match(/<button\b[^>]*data-action="keep-draft"[^>]*>([\s\S]*?)<\/button>/);
    assert.ok(control, locale);
    assert.match(control[0], /type="button"/, locale);
    labels[locale] = visibleText(control[1]);
    assert.ok(labels[locale], locale);
    assert.doesNotMatch(labels[locale], untranslated, locale);
    tab.input("Original words 中文");
    await tab.click("keep-draft");
    notices[locale] = tab.status.textContent;
    assert.equal(typeof notices[locale], "string", locale);
    assert.ok(notices[locale].trim(), locale);
    assert.doesNotMatch(notices[locale], untranslated, locale);
    assert.doesNotMatch(tab.root.innerHTML, untranslated, locale);
    assert.equal(saved(browser, DRAFT_KEY)[0].text, "Original words 中文");

    const before = browser.values.get(DRAFT_KEY);
    for (const key of ["warning.draftRead", "warning.draftSave", "warning.draftLock", "warning.draftChanged", "warning.draftClear"]) {
      assert.equal(typeof tab.messages[locale][key], "string", `${locale}:${key}`);
      assert.ok(tab.messages[locale][key].trim(), `${locale}:${key}`);
      assert.notEqual(tab.t(key), key, `${locale}:${key}`);
      tab.state.draftWarning = key;
      tab.render();
      assert.ok(visibleText(tab.root.innerHTML).includes(tab.t(key)), `${locale}:${key}`);
      assert.doesNotMatch(tab.root.innerHTML, untranslated, `${locale}:${key}`);
    }
    assert.equal(browser.values.get(DRAFT_KEY), before);
    assert.deepEqual(browser.writes.map(({ key }) => key), [DRAFT_KEY]);
  }
  assert.match(labels.en, /Keep draft for later/);
  assert.notEqual(labels.en, labels.sv);
  assert.notEqual(notices.en, notices.sv);
});

function writingStone(id, text = id) {
  return { id, kind: "own", sourceId: null, text, createdAt: "2026-12-07T09:00:00.000Z" };
}

function writingBackup(stones = [], checkpoint = null) {
  return JSON.stringify({ format: "acta-diurna-writing", version: 1,
    exportedAt: "2026-12-07T09:00:00.000Z", stones, checkpoint, sources: [] });
}

function storeStones(browser, items) {
  browser.values.set(STONES_KEY, JSON.stringify({ version: 1, items }));
}

test("writing backup downloads round-trip original words, identities, dates and the kept checkpoint only", async () => {
  const browser = createBrowser();
  const own = writingStone("own", " \tÅäö 中文 𝄞\n  keep these spaces. ");
  const excerpt = { ...writingStone("excerpt", "Small is not a lesser size here. It is just a size."), kind: "saved", sourceId: "size" };
  storeStones(browser, [own, excerpt]);
  const checkpoint = storeCheckpoint(browser, "Checkpointed words 中文");
  browser.values.set("training-planner.user-preferences.v1", JSON.stringify({ version: 1, location: "indoors", equipment: ["bike"] }));
  browser.values.set(BOOKING_KEY, JSON.stringify({ version: 1, items: [{ slotId: "2026-12-07|10:30", date: "2026-12-07", time: "10:30", activityId: "walk" }] }));
  browser.values.set("acta-diurna.locale.v1", "sv");
  const before = [...browser.values];
  const tab = openTab(browser);
  tab.state.draft = "UNKEPT-WORDS-NOT-IN-BACKUP";
  tab.show("pile");
  await tab.click("export-writing");
  assert.equal(browser.downloads.length, 1);
  const download = browser.downloads[0];
  const backup = JSON.parse(download.text);
  assert.match(download.name, /^acta-diurna-writing-\d{4}-\d{2}-\d{2}\.json$/);
  assert.match(download.type, /^application\/json/);
  assert.equal(backup.format, "acta-diurna-writing");
  assert.equal(backup.version, 1);
  assert.deepEqual(backup.stones, [own, excerpt]);
  assert.deepEqual(backup.checkpoint, checkpoint);
  assert.equal(backup.sources.length, 1);
  assert.equal(backup.sources[0].author, "New Traveler");
  assert.equal(backup.sources[0].title, "A Note On Size");
  assert.doesNotMatch(download.text, /UNKEPT-WORDS|user-preferences|scheduled-activities|"locale"/);
  assert.deepEqual([...browser.values], before);
  assert.equal(browser.writes.length, 0);
  const restoredBrowser = createBrowser();
  const restored = openTab(restoredBrowser);
  restored.show("pile");
  await restored.chooseBackup(download.text);
  assert.equal(restoredBrowser.writes.length, 0);
  await restored.click("restore-writing-stones");
  await restored.click("restore-writing-draft");
  assert.deepEqual(saved(restoredBrowser, STONES_KEY), [own, excerpt]);
  assert.deepEqual(saved(restoredBrowser, DRAFT_KEY), [checkpoint]);
  assert.equal(restored.state.draft, checkpoint.text);
  assert.equal(openTab(restoredBrowser).state.draft, checkpoint.text);
});

test("backup export reads fresh stored writing rather than a stale tab or unkept draft", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  const stone = writingStone("newer", "Another tab's words");
  storeStones(browser, [stone]);
  const checkpoint = storeCheckpoint(browser, "Another tab's checkpoint");
  tab.state.draft = "This tab's unkept words";
  const backup = JSON.parse(JSON.stringify(tab.createWritingBackup()));
  assert.deepEqual(backup.stones, [stone]);
  assert.deepEqual(backup.checkpoint, checkpoint);
  assert.equal(tab.state.draft, "This tab's unkept words");
  assert.equal(browser.writes.length, 0);
});

test("unreadable writing prevents an incomplete backup without touching stored data", async () => {
  for (const key of [STONES_KEY, DRAFT_KEY]) {
    const browser = createBrowser();
    const tab = openTab(browser);
    tab.show("pile");
    browser.values.set(key, "not-json");
    const before = [...browser.values];
    await tab.click("export-writing");
    assert.equal(tab.state.writingBackupWarning, "backup.unreadable");
    assert.equal(browser.downloads.length, 0);
    assert.equal(browser.writes.length, 0);
    assert.deepEqual([...browser.values], before);
  }
});

test("selecting and cancelling a valid writing backup previews without restoring or changing unfinished words", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  tab.state.draft = "Keep my current unfinished words";
  tab.show("pile");
  const checkpoint = { id: "draft", text: "Incoming checkpoint", savedAt: "2026-12-07T09:00:00Z" };
  await tab.chooseBackup(writingBackup([writingStone("incoming")], checkpoint));
  assert.equal(tab.state.writingImport.backup.stones.length, 1);
  assert.equal(tab.state.writingImport.backup.checkpoint.text, checkpoint.text);
  assert.equal(tab.state.draft, "Keep my current unfinished words");
  assert.equal(browser.writes.length, 0);
  assert.match(tab.root.innerHTML, /restore-writing-stones/);
  await tab.click("cancel-writing-import");
  assert.equal(tab.state.writingImport, null);
  assert.equal(browser.writes.length, 0);
  assert.equal(tab.state.draft, "Keep my current unfinished words");
});

test("invalid writing files and file-read failures change no stored collection", async () => {
  const valid = JSON.parse(writingBackup([writingStone("one")]));
  const invalid = ["not-json", "null", "My pile — Acta Diurna",
    ...[
      { ...valid, version: 2 }, { ...valid, format: "other" },
      { ...valid, exportedAt: "not-a-date" }, { ...valid, sources: null },
      { ...valid, stones: [writingStone("same"), writingStone("same")] },
      { ...valid, stones: [{ ...writingStone("bad"), sourceId: "unknown" }] },
      { ...valid, stones: [{ ...writingStone("bad"), text: "界".repeat(4001) }] },
      { ...valid, checkpoint: { id: "other", text: "words", savedAt: "2026-12-07" } },
    ].map((backup) => JSON.stringify(backup)),
  ];
  for (const text of [...invalid, new Error("File read failed")]) {
    const browser = createBrowser();
    storeStones(browser, [writingStone("existing")]);
    const before = [...browser.values];
    const tab = openTab(browser);
    tab.show("pile");
    await tab.chooseBackup(text);
    assert.equal(tab.state.writingImport, null);
    assert.equal(tab.state.writingBackupWarning, text instanceof Error ? "backup.fileReadFailed" : "backup.invalid");
    assert.equal(browser.writes.length, 0);
    assert.deepEqual([...browser.values], before);
  }
});

test("stone restoration is additive, preserves matching IDs and dates, and does not restore the checkpoint implicitly", async () => {
  const browser = createBrowser();
  const existing = writingStone("existing");
  const incoming = writingStone("incoming", "Recovered words 中文");
  storeStones(browser, [existing]);
  browser.values.set("acta-diurna.locale.v1", "sv");
  const otherKeys = [...browser.values].filter(([key]) => key !== STONES_KEY);
  const tab = openTab(browser);
  tab.show("pile");
  await tab.chooseBackup(writingBackup([existing, incoming], { id: "draft", text: "Not restored yet", savedAt: "2026-12-07" }));
  await tab.click("restore-writing-stones");
  assert.deepEqual(saved(browser, STONES_KEY), [incoming, existing]);
  assert.equal(browser.values.has(DRAFT_KEY), false);
  assert.equal(tab.state.writingImport.stonesRestored, true);
  assert.equal(tab.state.writingBackupNotice.key, "backup.oneStoneRestored");
  const writes = browser.writes.length;
  await tab.chooseBackup(writingBackup([existing, incoming]));
  await tab.click("restore-writing-stones");
  assert.equal(browser.writes.length, writes);
  assert.deepEqual(saved(browser, STONES_KEY), [incoming, existing]);
  assert.equal(tab.state.writingBackupNotice.values.count, 0);
  assert.deepEqual([...browser.values].filter(([key]) => key !== STONES_KEY), otherKeys);
});

test("conflicting stone identities stop that collection before any additions are written", async () => {
  const existing = writingStone("existing");
  const conflicts = [{ ...existing, text: "Other words" },
    { ...existing, createdAt: "2026-12-08T09:00:00Z" },
    { ...existing, kind: "saved", sourceId: "size" }];
  for (const conflict of conflicts) {
    const browser = createBrowser();
    storeStones(browser, [existing]);
    const before = [...browser.values];
    const tab = openTab(browser);
    tab.show("pile");
    await tab.chooseBackup(writingBackup([writingStone("new"), conflict]));
    await tab.click("restore-writing-stones");
    assert.equal(tab.state.writingBackupWarning, "backup.stoneConflict");
    assert.equal(tab.state.writingImport.stonesRestored, false);
    assert.equal(browser.writes.length, 0);
    assert.deepEqual([...browser.values], before);
  }
});

test("blocked storage, unavailable locks and failed stone writes leave existing writing intact", async () => {
  for (const failure of ["read", "lock", "write"]) {
    const browser = createBrowser();
    storeStones(browser, [writingStone("existing")]);
    const tab = openTab(browser);
    tab.show("pile");
    await tab.chooseBackup(writingBackup([writingStone("incoming")]));
    if (failure === "read") browser.values.set(STONES_KEY, "not-json");
    if (failure === "lock") tab.globals.navigator.locks = undefined;
    if (failure === "write") browser.failWrites = true;
    const before = [...browser.values];
    await tab.click("restore-writing-stones");
    assert.equal(tab.state.writingBackupWarning, { read: "backup.unreadable", lock: "backup.lock", write: "backup.restoreFailed" }[failure]);
    assert.equal(tab.state.writingImport.stonesRestored, false);
    assert.deepEqual([...browser.values], before);
  }
});

test("queued stone restoration detects a conflicting record written before its lock is acquired", async () => {
  const browser = createBrowser();
  const incoming = writingStone("incoming", "Backup words");
  const tab = openTab(browser);
  tab.show("pile");
  await tab.chooseBackup(writingBackup([incoming]));
  let release;
  const hold = browser.locks.request(STONES_KEY, {}, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const restoring = tab.click("restore-writing-stones");
  storeStones(browser, [{ ...incoming, text: "Newer current words" }]);
  const before = browser.values.get(STONES_KEY);
  release();
  await Promise.all([hold, restoring]);
  assert.equal(tab.state.writingBackupWarning, "backup.stoneConflict");
  assert.equal(browser.values.get(STONES_KEY), before);
  assert.equal(browser.writes.length, 0);
});

test("checkpoint restoration preserves its exact words and never overwrites current unfinished writing", async () => {
  const checkpoint = { id: "draft", text: " \tRecovered checkpoint 中文\n ", savedAt: "2026-12-07T09:00:00Z" };
  for (const unfinished of ["", "My uncheckpointed words"]) {
    const browser = createBrowser();
    const tab = openTab(browser);
    tab.state.draft = unfinished;
    tab.show("pile");
    await tab.chooseBackup(writingBackup([], checkpoint));
    await tab.click("restore-writing-draft");
    assert.deepEqual(saved(browser, DRAFT_KEY), [checkpoint]);
    assert.equal(tab.state.draft, unfinished || checkpoint.text);
    assert.equal(tab.state.writingImport.checkpointRestored, true);
    assert.equal(browser.values.has(STONES_KEY), false);
    assert.equal(openTab(browser).state.draft, checkpoint.text);
  }
});

test("a different existing checkpoint is not replaced even after stones have been restored", async () => {
  const browser = createBrowser();
  const existing = storeCheckpoint(browser, "Current checkpoint");
  const tab = openTab(browser);
  tab.show("pile");
  await tab.chooseBackup(writingBackup([writingStone("incoming")], { ...existing, text: "Backup checkpoint" }));
  await tab.click("restore-writing-stones");
  const before = browser.values.get(DRAFT_KEY);
  await tab.click("restore-writing-draft");
  assert.equal(tab.state.writingBackupWarning, "backup.draftConflict");
  assert.equal(browser.values.get(DRAFT_KEY), before);
  assert.equal(saved(browser, STONES_KEY)[0].id, "incoming");
  assert.equal(tab.state.draft, existing.text);
  assert.equal(tab.state.writingImport.stonesRestored, true);
  assert.equal(tab.state.writingImport.checkpointRestored, false);
});

test("an identical checkpoint restoration is a no-write success, while malformed current data is left untouched", async () => {
  const browser = createBrowser();
  const checkpoint = storeCheckpoint(browser, "Current checkpoint");
  const tab = openTab(browser);
  tab.show("pile");
  await tab.chooseBackup(writingBackup([], checkpoint));
  await tab.click("restore-writing-draft");
  assert.equal(tab.state.writingImport.checkpointRestored, true);
  assert.equal(browser.writes.length, 0);
  await tab.chooseBackup(writingBackup([], checkpoint));
  browser.values.set(DRAFT_KEY, "not-json");
  await tab.click("restore-writing-draft");
  assert.equal(tab.state.writingBackupWarning, "backup.unreadable");
  assert.equal(browser.values.get(DRAFT_KEY), "not-json");
  assert.equal(browser.writes.length, 0);
});

test("empty backups never erase existing stones, checkpoints or unfinished words", async () => {
  const browser = createBrowser();
  storeStones(browser, [writingStone("existing")]);
  storeCheckpoint(browser, "Current checkpoint");
  const tab = openTab(browser);
  tab.state.draft = "Current unfinished words";
  tab.show("pile");
  const before = [...browser.values];
  await tab.chooseBackup(writingBackup());
  await tab.click("restore-writing-stones");
  await tab.click("restore-writing-draft");
  assert.deepEqual([...browser.values], before);
  assert.equal(tab.state.draft, "Current unfinished words");
  assert.equal(browser.writes.length, 0);
});

test("backup previews and notices translate while external filenames are rendered as text", async () => {
  for (const locale of ["en", "sv"]) {
    const browser = createBrowser();
    browser.values.set("acta-diurna.locale.v1", locale);
    const tab = openTab(browser);
    tab.show("pile");
    await tab.chooseBackup(writingBackup([writingStone("one")]), '<img src=x onerror=alert(1)>.json');
    assert.match(tab.root.innerHTML, /&lt;img src=x/);
    assert.doesNotMatch(tab.root.innerHTML, /<img src=x/);
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("backup.rule")));
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("backup.contentsOne", { checkpoint: tab.t("backup.noCheckpoint") })));
    await tab.click("restore-writing-stones");
    assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("backup.oneStoneRestored")));
    assert.doesNotMatch(tab.root.innerHTML, /\bbackup\.[a-zA-Z]+/);
  }
});

test("leaving while a file is read keeps the chosen route and does not restore anything", async () => {
  const browser = createBrowser();
  const tab = openTab(browser);
  tab.show("pile");
  let finish;
  const reading = tab.chooseBackup(new Promise((resolve) => { finish = resolve; }));
  assert.equal(tab.state.backupReading, true);
  await tab.click("navigate", { screen: "write" });
  finish(writingBackup([writingStone("incoming")]));
  await reading;
  assert.equal(tab.state.screen, "write");
  assert.equal(tab.state.backupReading, false);
  assert.equal(tab.state.writingImport.backup.stones.length, 1);
  assert.equal(browser.writes.length, 0);
});

test("the static package contains only application files and resolves under a project subpath", (t) => {
  const temporary = mkdtempSync(join(tmpdir(), "acta-static-"));
  t.after(() => rmSync(temporary, { recursive: true }));
  const output = join(temporary, "site");
  const script = fileURLToPath(new URL("../tools/prepare-static.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, output], { cwd: temporary, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const expected = [
    ".nojekyll", "index.html",
    "scripts/app.js", "scripts/domain.js", "scripts/locale.js", "scripts/weekly-summary.js",
    "styles/tokens.css", "styles/base.css", "styles/components.css", "styles/screens.css",
    "assets/1.png", "assets/2.png", "assets/empty-state-sloth.png",
    "assets/activity-confirmed.svg", "assets/activity-home.svg", "assets/activity-option.svg",
    "assets/activity-time.svg", "assets/selection-activity.svg", "assets/selection-time.svg",
  ];
  const actual = readdirSync(output, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? readdirSync(join(output, entry.name)).map((name) => `${entry.name}/${name}`) : entry.name);
  assert.deepEqual(actual.sort(), expected.sort());
  const html = readFileSync(join(output, "index.html"), "utf8");
  assert.equal(html, readFileSync(new URL("../src/index.html", import.meta.url), "utf8"));
  assert.match(html, /<noscript>[\s\S]*needs JavaScript[\s\S]*lang="sv"[\s\S]*<\/noscript>/);
  for (const [, reference] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(actual.includes(reference), reference);
    assert.equal(new URL(reference, "https://example.invalid/Acta-Diurna/").pathname, `/Acta-Diurna/${reference}`);
  }
  for (const name of ["app.js", "domain.js", "locale.js", "weekly-summary.js"]) {
    const packaged = readFileSync(join(output, "scripts", name), "utf8");
    assert.equal(packaged, source(name).replaceAll("../assets/", "assets/"));
    for (const [, reference] of packaged.matchAll(/"(assets\/[^"]+)"/g)) {
      assert.ok(actual.includes(reference), reference);
      assert.equal(new URL(reference, "https://example.invalid/Acta-Diurna/").pathname, `/Acta-Diurna/${reference}`);
    }
  }
  for (const name of expected.filter((name) => name.startsWith("assets/"))) {
    assert.deepEqual(readFileSync(join(output, name)), readFileSync(new URL(`../${name}`, import.meta.url)));
  }
});

test("static preparation refuses an existing destination without altering its contents", (t) => {
  const temporary = mkdtempSync(join(tmpdir(), "acta-static-existing-"));
  t.after(() => rmSync(temporary, { recursive: true }));
  const output = join(temporary, "site");
  mkdirSync(output);
  writeFileSync(join(output, "keep.txt"), "Existing local files stay intact.");
  const script = fileURLToPath(new URL("../tools/prepare-static.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, output], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EEXIST/);
  assert.deepEqual(readdirSync(output), ["keep.txt"]);
  assert.equal(readFileSync(join(output, "keep.txt"), "utf8"), "Existing local files stay intact.");
});

test("Pages publication is manual, master-only and uploads only the tested static package", () => {
  const workflow = readFileSync(new URL("../.github/workflows/publish-static.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.match(workflow, /^on:\n  workflow_dispatch:\n\npermissions:/m);
  assert.match(workflow, /^    if: \$\{\{ github\.ref == 'refs\/heads\/master' \}\}$/m);
  assert.match(workflow, /^  cancel-in-progress: false$/m);
  assert.match(workflow, /^          node-version: '24'$/m);
  assert.match(workflow, /^          persist-credentials: false$/m);
  assert.match(workflow, /^          package-manager-cache: false$/m);
  assert.match(workflow, /^          path: dist$/m);
  assert.equal((workflow.match(/^\s+path:/gm) ?? []).length, 1);
  const prepare = workflow.split("\n  deploy:\n")[0];
  assert.doesNotMatch(prepare, /pages: write|id-token: write/);
  assert.match(workflow, /^    needs: prepare$/m);
  assert.match(workflow, /^      pages: write$/m);
  assert.match(workflow, /^      id-token: write$/m);
  assert.match(workflow, /^      name: github-pages$/m);
  assert.ok(workflow.indexOf("run: node --test tests/reliability.test.mjs") < workflow.indexOf("run: node tools/prepare-static.mjs"));
  assert.ok(workflow.indexOf("run: node tools/prepare-static.mjs") < workflow.indexOf("uses: actions/upload-pages-artifact@"));
  const actions = [...workflow.matchAll(/^\s+uses: (\S+)$/gm)].map((match) => match[1]);
  assert.equal(actions.length, 5);
  assert.ok(actions.every((action) => /^actions\/[a-z-]+@[a-f0-9]{40}$/.test(action)));
});

test("a log inside the window hangs by the fire while cooled logs are pruned at the next visit", async () => {
  const browser = createBrowser();
  const nowMs = new Date("2026-12-07T09:00:00").getTime();
  storeFireLogs(browser, [
    { id: "warm", text: "Still warm.", createdAt: new Date(nowMs - 5 * 86400000).toISOString() },
    { id: "edge", text: "Exactly seven days.", createdAt: new Date(nowMs - 7 * 86400000).toISOString() },
    { id: "cooled", text: "Cooled already.", createdAt: new Date(nowMs - 9 * 86400000).toISOString() },
  ]);
  const tab = openTab(browser);
  await settle();
  tab.show("fire");
  const shown = visibleText(tab.root.innerHTML);
  assert.ok(shown.includes("Still warm."));
  assert.ok(!shown.includes("Exactly seven days."));
  assert.ok(!shown.includes("Cooled already."));
  await tab.pruneCooledFireLogs();
  assert.deepEqual(saved(browser, FIRE_KEY).map((log) => log.id), ["warm"]);
});

test("clearing the fire writes nothing when cancelled and removes only the fire when confirmed", async () => {
  const browser = createBrowser();
  storeFireLogs(browser, [{ id: "a", text: "One log.", createdAt: "2026-12-06T09:00:00.000Z" }]);
  browser.values.set(STONES_KEY, JSON.stringify({ version: 1, items: [{ id: "s1", kind: "own", sourceId: null, text: "Mine.", createdAt: "2026-12-06T09:00:00.000Z" }] }));
  const tab = openTab(browser);
  await settle();
  tab.show("fire");
  await tab.click("clear-fire");
  await tab.click("cancel-fire-clear");
  assert.deepEqual(saved(browser, FIRE_KEY).map((log) => log.id), ["a"]);
  await tab.click("clear-fire");
  await tab.click("confirm-fire-clear");
  assert.deepEqual(saved(browser, FIRE_KEY), []);
  assert.equal(saved(browser, STONES_KEY).length, 1);
  assert.ok(visibleText(tab.root.innerHTML).includes("No logs yet."));
});

test("two already-open tabs leaving logs concurrently keep both logs", async () => {
  const browser = createBrowser();
  const first = openTab(browser);
  const second = openTab(browser);
  await settle();
  first.show("fire");
  second.show("fire");
  await first.submitFire("From the first tab.");
  await second.submitFire("From the second tab.");
  assert.deepEqual(saved(browser, FIRE_KEY).map((log) => log.text).sort(), ["From the first tab.", "From the second tab."]);
});

test("a failed fire save keeps the words in the box and makes no success claim", async () => {
  const browser = createBrowser();
  browser.failWrites = true;
  const tab = openTab(browser);
  await settle();
  tab.show("fire");
  await tab.submitFire("Words kept.");
  assert.equal(browser.values.has(FIRE_KEY), false);
  assert.equal(tab.state.fireWarning, "warning.fireSave");
  assert.ok(visibleText(tab.root.innerHTML).includes(tab.t("warning.fireSave")));
  assert.match(tab.root.innerHTML, /id="fire-log-text"[^>]*>Words kept\./);
  assert.notEqual(tab.status.textContent, tab.t("notice.fireLeft"));
  browser.failWrites = false;
  await tab.submitFire("Words kept.");
  assert.equal(saved(browser, FIRE_KEY).length, 1);
});
