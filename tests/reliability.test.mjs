import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const BOOKING_KEY = "training-planner.scheduled-activities.v1";
const STONES_KEY = "acta-diurna.stones.v1";
const source = (file) => readFileSync(new URL(`../src/scripts/${file}`, import.meta.url), "utf8");
const appSource = [
  `const domain = (() => { ${source("domain.js").replace("export const", "const")} return trainingPlannerDomain; })();`,
  source("weekly-summary.js").replace("export { renderWeeklySummary };", ""),
  source("app.js").replace(/^import .*;\r?$/gm, ""),
  "({ state, domain, getAvailableTimeSlots, getTimeSlot, render, readRoute })",
].join("\n");

function createBrowser() {
  const values = new Map();
  const queues = new Map();
  const browser = {
    values,
    failWrites: false,
    localStorage: {
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) {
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
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
  }
  class Form extends Element {}
  class Textarea extends Element {}
  const root = new Element();
  root.addEventListener = (name, listener) => appEvents.set(name, listener);
  const status = new Element();
  const document = {
    activeElement: null,
    visibilityState: "visible",
    querySelector: (selector) => selector === "#app" ? root : status,
    getElementById: () => null,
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
      return appEvents.get("click")({ target: new Element({ action, ...dataset }) });
    },
    submit(text) {
      const form = new Form();
      form.id = "stone-form";
      form.text = text;
      return appEvents.get("submit")({ target: form, preventDefault() {} });
    },
    fire(name, event = {}) { return windowEvents.get(name)?.(event); },
    show(screen) { tab.state.screen = screen; tab.render(); },
  });
}

const saved = (browser, key) => JSON.parse(browser.values.get(key) ?? '{"items":[]}').items;
function chooseBooking(tab, index = 0) {
  const slot = tab.getAvailableTimeSlots()[index];
  tab.state.selectedTimeId = slot.id;
  tab.state.selectedActivityId = "walk";
  tab.state.screen = "confirmation";
  return slot;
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
  assert.match(second.state.storageWarning, /inte längre ledig/);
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
