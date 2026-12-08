import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const BOOKING_KEY = "training-planner.scheduled-activities.v1";
const STONES_KEY = "acta-diurna.stones.v1";
const source = (file) => readFileSync(new URL(`../src/scripts/${file}`, import.meta.url), "utf8");
const appSource = [
  source("locale.js").replace("export { locales, messages, translate };", ""),
  `const domain = (() => { ${source("domain.js").replace("export const", "const")} return trainingPlannerDomain; })();`,
  source("weekly-summary.js").replace("export { renderWeeklySummary };", ""),
  source("app.js").replace(/^import .*;\r?$/gm, ""),
  "({ state, domain, locales, messages, t, changeLocale, landings, formatTime, getAvailableTimeSlots, getTimeSlot, render, readRoute })",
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
    querySelector(selector) { return selector === ".activity-context__preferences" ? null : new Element(); }
    querySelectorAll() { return []; }
  }
  class Form extends Element {}
  class Textarea extends Element {}
  const root = new Element();
  root.addEventListener = (name, listener) => appEvents.set(name, listener);
  const status = new Element();
  const metadata = new Element();
  const document = {
    documentElement: new Element(),
    activeElement: null,
    visibilityState: "visible",
    querySelector: (selector) => selector === "#app" ? root : selector === 'meta[name="description"]' ? metadata : status,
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
    for (const screen of ["home", "pile", "write", "paths", "planner", "times", "activities", "confirmation"]) {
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
