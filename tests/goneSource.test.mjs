// A kept stone whose page has vanished — the pile degrades by the stone, not by the pile.
//
// Parked oddity 3, measured on the copy before any fix. `isValidStoredStone`
// (`src/scripts/app.js:660-666`) required a saved stone's `sourceId` to be in `landings`
// right now, and `readStoredItems` (`:202-212`) rejects the whole array on one failed
// item through `.every(validateItem)`. Measured, before: one stale id in a pile of three
// blanked all three — the healthy stone and a stone in the visitor's own words too —
// the "Keep in my pile" button rendered disabled, and `createBackup()` threw "Saved data
// has an unexpected format.". The screen said "Your pile could not be read." The stored
// bytes were never touched; the pile was simply unreadable until the id came back.
//
// What the fix had to take first: renderPileScreen's attribution read `source.author`
// with no check while the link below it and the language mark already asked whether the
// landing was found (`:1043`). Hand the renderer one orphan and that read threw, so the
// whole screen's innerHTML was never written. The guard landed as its own commit, then
// `:665` changed from "the id is in the landings" to "the stone has a source id", and the
// stone itself carries the news: `pile.gone` in the visitor's language, under its own
// words, in the same quiet note style as drift. No field is added — the orphan is known
// by its source id not matching any landing at render time, so backups are unchanged.
//
// Run: node --test tests/goneSource.test.mjs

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
  "({state,landings,render,createBackup,parseBackup,messages,t,saveStones})",
].join("\n");

const CHANGED_MARKER = 'class="stone-changed"';
const GONE_MARKER = 'class="stone-gone"';

function openBrowser() {
  const values = new Map();
  return { values, localStorage: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  } };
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
    click() {}
  }
  const root = new Element();
  root.addEventListener = noop;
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
    setTimeout: () => 0,
  };
  let nextId = 0;
  const errors = [];
  const tab = runInNewContext(appSource, {
    window,
    document,
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: noop },
    navigator: { locks: { request: (key, options, callback) => Promise.resolve(callback()) } },
    console: { error: (...args) => errors.push(args.map(String)), warn: noop, log: noop },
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
  }, { filename: "app-under-test.js" });
  return Object.assign(tab, { root, errors });
}

const ORIGINAL = "Small is not a lesser size here. It is just a size.";
const REWRITTEN = "Small is a size of its own, and that is the whole point.";
const ALPHA = "Words kept before the page was rewritten.";
const BETA = "The second kept words, from a page that is no longer there.";
const OWN = "A private note in my own words.";
const KEPT_DAY = "2026-12-01T09:00:00.000Z";

function seed(browser, items) {
  browser.values.set(STONES_KEY, JSON.stringify({ version: 1, items }));
}

function stone(id, fields = {}) {
  return { id, kind: "saved", sourceId: "size", text: ALPHA, createdAt: KEPT_DAY, ...fields };
}

function pileText(tab) {
  tab.state.screen = "pile";
  tab.render();
  return tab.root.innerHTML;
}

test("one vanished page no longer blanks the pile: healthy and own stones stay", () => {
  const browser = openBrowser();
  seed(browser, [
    stone("s-1", { text: ORIGINAL }),
    stone("s-2", { sourceId: "size-v1", text: BETA }),
    stone("s-3", { kind: "own", sourceId: null, text: OWN }),
  ]);
  const tab = openTab(browser);

  assert.equal(tab.state.stones.length, 3, "every stone is read, the orphan included");
  assert.equal(tab.state.stonesWarning, null, "an orphan is not a read failure");
  assert.deepEqual(tab.errors, [], "and logs no error");
  const html = pileText(tab);
  assert.ok(html.includes(ORIGINAL), "the healthy stone shows");
  assert.ok(html.includes(BETA), "the orphan shows, keeping its words");
  assert.ok(html.includes(OWN), "a stone in the visitor's own words shows");
  assert.equal(html.split(tab.messages.en["pile.gone"]).length - 1, 1, "exactly one gone note");
  assert.ok(!html.includes(tab.messages.en["pile.changed"]), "gone is not drift");
});

test("the gone note follows the interface language", () => {
  const browser = openBrowser();
  browser.values.set(LOCALE_KEY, "sv");
  seed(browser, [stone("s-1", { sourceId: "size-v1", text: BETA })]);
  const tab = openTab(browser);

  assert.equal(tab.state.locale, "sv");
  const html = pileText(tab);
  assert.ok(html.includes(tab.messages.sv["pile.gone"]), "the note is Swedish");
  assert.ok(!html.includes(tab.messages.en["pile.gone"]), "and not the English one");
  assert.ok(!html.includes("undefined"), "no fallback value leaks into the mark-up");
  assert.ok(html.includes(tab.messages.sv["home.from"]), "the eyebrow still says where it came from");
});

test("a gone stone is drawn as gone, a drifted stone as changed, each once", () => {
  const browser = openBrowser();
  seed(browser, [
    stone("s-1", { sourceId: "size-v1", text: BETA }),
    stone("s-2", { sourceId: "size", text: ALPHA }),
  ]);
  const tab = openTab(browser);
  tab.landings.find((landing) => landing.id === "size").text = REWRITTEN;

  const html = pileText(tab);
  assert.equal(html.split(GONE_MARKER).length - 1, 1, "one gone note");
  assert.equal(html.split(CHANGED_MARKER).length - 1, 1, "one changed note");
  assert.ok(html.includes(tab.messages.en["pile.gone"]));
  assert.ok(html.includes(tab.messages.en["pile.changed"]));
  assert.ok(html.indexOf(BETA) < html.indexOf(tab.messages.en["pile.gone"]), "the note sits under its own stone");
});

test("a gone stone keeps its English mark; a stone of your own words never gets one", () => {
  const browser = openBrowser();
  seed(browser, [
    stone("s-1", { sourceId: "size-v1", text: BETA }),
    stone("s-2", { kind: "own", sourceId: null, text: OWN }),
  ]);
  const tab = openTab(browser);
  const html = pileText(tab);

  assert.ok(html.includes(`<p class="stone-text" lang="en">${BETA}</p>`), "the excerpt is still English");
  assert.ok(html.includes(`<p class="stone-text" >${OWN}</p>`), "own words carry no language mark");
});

test("a pile with a gone stone still exports a backup that parses and restores", () => {
  const browser = openBrowser();
  seed(browser, [
    stone("s-1", { sourceId: "size-v1", text: BETA }),
    stone("s-2", { sourceId: "size", text: ORIGINAL }),
  ]);
  const tab = openTab(browser);

  const backup = tab.createBackup();
  assert.equal(backup.version, 3, "the format does not move");
  assert.equal(backup.stones.length, 2, "the orphan travels in the file");
  assert.equal(backup.stones.find((s) => s.id === "s-1").sourceId, "size-v1", "with its reference as it was");
  assert.equal(backup.sources.map((s) => s.id).join(","), "size", "sources list only landings that still exist");
  assert.deepEqual(Object.keys(backup.stones[0]).sort(), ["createdAt", "id", "kind", "sourceId", "text"]);

  const roundTrip = tab.parseBackup(JSON.stringify(backup), "backup.json");
  assert.equal(roundTrip.stones.length, 2, "the file parses, orphan included");
  tab.state.stones = roundTrip.stones;
  const html = pileText(tab);
  assert.ok(html.includes(tab.messages.en["pile.gone"]), "the restored orphan is still known as gone");
  assert.ok(html.includes(tab.landings.find((l) => l.id === "size").title), "the healthy stone still links home");
});

test("saving beside a gone stone still works, and keeping is not gated off", async () => {
  const browser = openBrowser();
  seed(browser, [stone("s-1", { sourceId: "size-v1", text: BETA })]);
  const tab = openTab(browser);

  tab.state.screen = "home";
  tab.render();
  const keep = tab.root.innerHTML.match(/<button[^>]*data-action="keep-landing"[^>]*>/)?.[0] ?? "";
  assert.ok(keep && !/disabled/.test(keep), "the keep action is open while the pile holds an orphan");

  const fresh = { id: "new-1", kind: "own", sourceId: null, text: OWN, createdAt: "2026-12-07T09:10:00.000Z" };
  assert.equal(await tab.saveStones((items) => [fresh, ...items]), true, "the save is accepted");
  assert.equal(tab.state.stones.length, 2);
  const stored = JSON.parse(browser.values.get(STONES_KEY)).items;
  assert.equal(stored.length, 2, "both are on disk");
  assert.equal(stored.find((s) => s.id === "s-1").sourceId, "size-v1", "the orphan was not rewritten");
  const html = pileText(tab);
  assert.ok(html.includes(OWN) && html.includes(BETA) && html.includes(tab.messages.en["pile.gone"]));
});

test("shape errors still stop the pile: only a missing page degrades", () => {
  const browser = openBrowser();
  seed(browser, [
    stone("s-1"),
    stone("s-2", { text: "   " }),
  ]);
  const tab = openTab(browser);

  assert.equal(tab.state.stones.length, 0, "a malformed stone still fails the whole read");
  assert.equal(tab.state.stonesWarning, "warning.stonesRead");
  assert.equal(tab.errors.length, 1);
  const html = pileText(tab);
  assert.ok(html.includes("could not be read"), "the visitor is told, as before");
});
