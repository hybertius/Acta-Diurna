// The kept copy is its own stamp — measured in Acta, then marked in the pile.
//
// Question, transferred from PARKED oddity 1: a saved stone copies the landing's text
// (`app.js:1269` writes `text: landing.text` beside `sourceId: landing.id`) and renders
// `stone.text` while it renders the *live* landing for the attribution line. What happens
// when the landing's wording changes after the stone was kept?
//
// Measured answer, before any fix: the two screens disagree silently. That is the first three
// tests below, left in as the record of the fault.
//
// The fix turns out to need no new field. `text` on a `saved` stone is never written again —
// `keep-landing` (`:1267-1269`) is the only place a saved stone's text is set, and the only
// other write is a fresh `kind: "own"` stone (`:1594`) — so the kept copy already *is* the
// wording as of keep time. The live landing and the copy are both in hand at render, and
// comparing them is the whole change: `drifted` in `renderPileScreen` (`:1041`) plus one
// string per locale. Nothing in the backup format moves, and stones kept before the change
// gain the marker on their next render.
//
// Run: node --test tests/stoneDrift.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const STONES_KEY = "acta-diurna.stones.v1";
const LOCALE_KEY = "acta-diurna.locale.v1";
const source = (file) => readFileSync(new URL(`../src/scripts/${file}`, import.meta.url), "utf8");

const appSource = [
  source("locale.js").replace("export { locales, messages, translate };", ""),
  `const domain = (() => { ${source("domain.js").replace("export const", "const")} return plannerDomain; })();`,
  source("weekly-summary.js").replace("export { renderWeeklySummary };", ""),
  source("app.js").replace(/^import .*;\r?$/gm, ""),
  "({state,landings,render,readRoute,createBackup,parseBackup,messages,t})",
].join("\n");

const MARKER = 'class="stone-changed"';

function openBrowser() {
  const values = new Map();
  const downloads = [];
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
  return { values, downloads, localStorage };
}

function openTab(browser, initialTime = "2026-12-07T09:00:00") {
  let now = new Date(initialTime).getTime();
  const noop = () => {};
  class Element {
    constructor(dataset = {}) {
      this.dataset = dataset;
      this.disabled = false;
      this.id = "";
      this.innerHTML = "";
      this.textContent = "";
    }
    closest() { return this; }
    focus() {}
    setAttribute(name, value) { this[name] = value; }
    removeAttribute(name) { delete this[name]; }
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
    click() { browser.downloads.push({ name: this.download, text: "" }); }
  }
  const root = new Element();
  const events = new Map();
  root.addEventListener = (name, listener) => events.set(name, [...(events.get(name) ?? []), listener]);
  const document = {
    documentElement: new Element(),
    body: new Element(),
    activeElement: null,
    visibilityState: "visible",
    querySelector: (selector) => (selector === "#app" ? root : new Element()),
    getElementById: () => null,
    createElement: () => new Element(),
    addEventListener: noop,
  };
  const window = {
    localStorage: browser.localStorage,
    location: { hash: "#pile" },
    history: { replaceState: noop, pushState: noop },
    addEventListener: noop,
    scrollTo: noop,
    setInterval: () => 0,
    setTimeout: (fn) => 0,
  };
  let nextId = 0;
  const errors = [];
  const globals = {
    window,
    document,
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: noop },
    navigator: { locks: { request: (key, options, callback) => Promise.resolve(callback()) } },
    console: { error: (...args) => errors.push(args), warn: noop, log: noop },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    crypto: { randomUUID: () => `probe-${++nextId}` },
    HTMLElement: Element,
    Element,
    HTMLButtonElement: Element,
    HTMLInputElement: Element,
    HTMLSelectElement: Element,
    HTMLTextAreaElement: Element,
    HTMLFormElement: Element,
    FormData: class { constructor(form) { this.form = form; } get() { return null; } },
  };
  const tab = runInNewContext(appSource, globals, { filename: "app-under-test.js" });
  return Object.assign(tab, { root, errors, events });
}

const ORIGINAL = "Small is not a lesser size here. It is just a size.";
const REWRITTEN = "Small is a size of its own, and that is the whole point.";

function seedStone(browser, text, fields = {}) {
  browser.values.set(STONES_KEY, JSON.stringify({
    version: 1,
    items: [{
      id: "kept-1", kind: "saved", sourceId: "size", text,
      createdAt: "2026-12-01T09:00:00.000Z", ...fields,
    }],
  }));
}

function pileText(tab) {
  tab.state.screen = "pile";
  tab.render();
  return tab.root.innerHTML;
}

test("the stone copy and the live landing start in agreement, and say nothing", () => {
  const browser = openBrowser();
  seedStone(browser, ORIGINAL);
  const tab = openTab(browser);

  const landing = tab.landings.find((l) => l.id === "size");
  assert.equal(landing.text, ORIGINAL);
  assert.equal(tab.state.stones.length, 1);
  assert.equal(tab.state.stones[0].text, ORIGINAL);
  const html = pileText(tab);
  assert.ok(html.includes(ORIGINAL), "the pile renders the stone text");
  assert.ok(!html.includes(MARKER), "an honest copy is not questioned");
});

test("after the landing is rewritten, the pile keeps the old words and marks them as kept", () => {
  const browser = openBrowser();
  seedStone(browser, ORIGINAL);
  const tab = openTab(browser);

  const landing = tab.landings.find((l) => l.id === "size");
  landing.text = REWRITTEN; // the Cairns wording changes; the id does not

  const html = pileText(tab);
  const shown = {
    stoneShowsOld: html.includes(ORIGINAL),
    stoneShowsNew: html.includes(REWRITTEN),
    attributionIsLive: html.includes(landing.title),
    markerShown: html.includes(MARKER),
    markerCopy: html.includes(tab.messages.en["pile.changed"]),
    warnings: {
      stones: tab.state.stonesWarning,
      backup: tab.state.backupWarning,
      notice: tab.state.backupNotice,
    },
    consoleErrors: tab.errors.length,
    storedStillOld: JSON.parse(browser.values.get(STONES_KEY)).items[0].text,
    stoneRecordFields: Object.keys(tab.state.stones[0]),
  };
  console.log(JSON.stringify(shown, null, 1));

  assert.equal(shown.stoneShowsOld, true);
  assert.equal(shown.stoneShowsNew, false, "the copy is not quietly rewritten to the new wording");
  assert.equal(shown.attributionIsLive, true);
  assert.equal(shown.markerShown, true, "the disagreement is named on screen");
  assert.equal(shown.markerCopy, true);
  assert.equal(shown.warnings.stones, null, "drift is not a read failure");
  assert.equal(shown.warnings.backup, null);
  assert.equal(shown.warnings.notice, null);
  assert.equal(shown.consoleErrors, 0);
  assert.equal(shown.storedStillOld, ORIGINAL, "the stored copy is left alone");
});

test("the marker follows the interface language", () => {
  const browser = openBrowser();
  browser.values.set(LOCALE_KEY, "sv");
  seedStone(browser, ORIGINAL);
  const tab = openTab(browser);
  tab.landings.find((l) => l.id === "size").text = REWRITTEN;

  const html = pileText(tab);
  assert.equal(tab.state.locale, "sv");
  assert.ok(html.includes(tab.messages.sv["pile.changed"]), html.match(/class="stone-changed">([^<]*)/)?.[1]);
  assert.ok(!html.includes(tab.messages.en["pile.changed"]));
});

test("a stone of your own words is never marked", () => {
  const browser = openBrowser();
  seedStone(browser, "Something I wrote on the walk home.", { kind: "own", sourceId: null });
  const tab = openTab(browser);

  const html = pileText(tab);
  assert.ok(html.includes("Something I wrote on the walk home."));
  assert.ok(!html.includes(MARKER), "there is no second fact to disagree with");
  assert.ok(html.includes(tab.messages.en["pile.privateNote"]));
});

test("an export and restore keep the marker working without a format change", () => {
  const browser = openBrowser();
  seedStone(browser, ORIGINAL);
  const tab = openTab(browser);
  tab.landings.find((l) => l.id === "size").text = REWRITTEN;

  const backup = tab.createBackup();
  const kept = backup.stones.find((s) => s.id === "kept-1");
  const source = backup.sources.find((s) => s.id === "size");
  console.log(JSON.stringify({
    version: backup.version,
    stoneFields: Object.keys(kept).sort(),
    sourceFields: Object.keys(source ?? {}).sort(),
    sourceCarriesText: source?.text !== undefined,
  }, null, 1));

  assert.equal(kept.text, ORIGINAL);
  assert.equal(source.text, undefined, "the export still carries no wording of its own");
  assert.deepEqual(Object.keys(source).sort(), ["author", "id", "title", "url"]);
  assert.equal(backup.version, 3, "the stamp is the stone, so the format need not move");

  const roundTrip = tab.parseBackup(JSON.stringify(backup), "backup.json");
  assert.ok(roundTrip, "the drifted backup parses");
  assert.equal(roundTrip.stones.length, 1);
  assert.equal(tab.state.backupWarning ?? null, null);

  tab.state.stones = roundTrip.stones; // what a restore leaves in state
  const html = pileText(tab);
  assert.ok(html.includes(MARKER), "the restored stone is marked by its own copy, not by a field");
});

test("a removed source keeps its stone and says the page is gone, not changed", () => {
  const browser = openBrowser();
  seedStone(browser, ORIGINAL, { sourceId: "not-a-landing" });
  const tab = openTab(browser);

  assert.equal(tab.state.stones.length, 1, "the stone is still read");
  assert.deepEqual(tab.errors, [], "a gone source is not a read failure");
  const html = pileText(tab);
  assert.ok(html.includes(ORIGINAL), "it keeps the words it had");
  assert.ok(html.includes(tab.messages.en["pile.gone"]), "the stone says the page is no longer in the archive");
  assert.ok(!html.includes(MARKER), "gone is not drawn as drift");
  assert.ok(html.includes('class="stone-gone"'), "it has its own note");

  // Until 2026-12-21 this suite's last test asserted the opposite: `isValidStoredStone`
  // (`:660-666`) rejected the id, which failed the whole read at `:473`. The pile now
  // degrades by the stone; `tests/goneSource.test.mjs` covers the rest.
  const roundTrip = tab.parseBackup(JSON.stringify(tab.createBackup()), "gone.json");
  assert.equal(roundTrip.stones.length, 1, "a backup carrying a gone stone parses now");
  assert.equal(roundTrip.stones[0].sourceId, "not-a-landing", "and the reference is kept as it was");
});
