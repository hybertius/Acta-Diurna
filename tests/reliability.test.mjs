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
    writes: [],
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
