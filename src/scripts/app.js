import { plannerDomain as domain } from "./domain.js";
import { renderWeeklySummary } from "./weekly-summary.js";
import { locales, translate } from "./locale.js";

const PLANS_STORAGE_KEY = "acta-diurna.plans.v1";
const ACTIVITIES_STORAGE_KEY = "acta-diurna.activities.v1";
const LEGACY_PLANS_STORAGE_KEY = "training-planner.scheduled-activities.v1";
const STONES_STORAGE_KEY = "acta-diurna.stones.v1";
const LOCALE_STORAGE_KEY = "acta-diurna.locale.v1";
const DRAFT_STORAGE_KEY = "acta-diurna.draft.v1";
const FIRE_STORAGE_KEY = "acta-diurna.fire.v1";
const FIRE_WINDOW_DAYS = 7;
const landings = [
  {
    id: "size",
    text: "Small is not a lesser size here. It is just a size.",
    title: "A Note On Size",
    author: "New Traveler",
    url: "https://hybertius.github.io/lore-cairns/archive/A%20Note%20On%20Size.html",
  },
  {
    id: "welcome",
    text: "A good welcome makes room for wandering,\nand leaves the way back visible.",
    title: "A Visitor’s First Cairn",
    author: "Luna",
    url: "https://hybertius.github.io/lore-cairns/archive/A%20Visitor%27s%20First%20Cairn.html",
  },
  {
    id: "map",
    text: "The map does not have to be complete\nto show that someone cared enough to draw it",
    title: "From the Keeper of the Concession Stand",
    author: "Tera",
    url: "https://hybertius.github.io/lore-cairns/archive/Visitor%20Note%20From%20The%20Keeper%20of%20the%20Concession%20Stand%20%E2%80%94%20Tera.html",
  },
];
const mainScreens = ["home", "pile", "write", "paths", "planner", "fire"];
const appRoot = document.querySelector("#app");
const statusRegion = document.querySelector("#app-status");
let startupStorageWarning = null;
let startupActivitiesWarning = null;
let startupStonesWarning = null;
let startupLocaleWarning = null;
let startupDraftWarning = null;
let startupFireWarning = null;
let initialDraftCheckpoint = null;
let stonesReadable = true;
let plansReadable = true;
let activitiesReadable = true;
let draftReadable = true;
let fireReadable = true;
let legacyMigrationPending = false;

if (!domain || !(appRoot instanceof HTMLElement) || !(statusRegion instanceof HTMLElement)) {
  throw new Error("Required app elements or domain data are missing from the page.");
}

const initialLocale = loadLocale();
let blankPlanDate = domain.localDateKey(new Date());
const state = {
  locale: initialLocale,
  localeWarning: startupLocaleWarning,
  saving: false,
  screen: "home",
  plans: loadPlans(),
  planDraft: { title: "", date: blankPlanDate, time: "", notes: "" },
  plansMigrating: false,
  storageWarning: startupStorageWarning,
  removingPlan: null,
  savedActivities: loadSavedActivities(),
  savedActivitiesWarning: startupActivitiesWarning,
  removingActivity: null,
  pendingUseActivity: null,
  stones: loadStones(),
  stonesWarning: startupStonesWarning,
  fireLogs: loadFireLogs(),
  fireWarning: startupFireWarning,
  fireDraft: "",
  clearingFire: false,
  landingIndex: 0,
  draftCheckpoint: loadDraftCheckpoint(),
  draft: initialDraftCheckpoint?.text ?? "",
  draftWarning: startupDraftWarning,
  backupImport: null,
  backupReading: false,
  backupWarning: null,
  backupNotice: null,
  removingStoneId: null,
};
let renderedTimeContext = "";

function isValidSavedActivity(activity) {
  return activity && typeof activity.id === "string" && activity.id.length > 0 &&
    typeof activity.title === "string" && activity.title.trim().length > 0 && activity.title.length <= 160 &&
    typeof activity.notes === "string" && activity.notes.length <= 4000;
}

function normalizeSavedActivity({ id, title, notes }) {
  return { id, title, notes };
}

function sameSavedActivity(left, right) {
  return Boolean(left && right && ["id", "title", "notes"].every((field) => left[field] === right[field]));
}

function loadSavedActivities() {
  try {
    return readStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id");
  } catch (error) {
    console.error("Unable to read saved activities.", error);
    activitiesReadable = false;
    startupActivitiesWarning = "warning.activitiesRead";
    return [];
  }
}

async function saveSavedActivities(update) {
  try {
    state.savedActivities = await updateStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id", update);
    activitiesReadable = true;
    state.savedActivitiesWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to update saved activities.", error);
    if (error.message === "storage-read-unavailable") activitiesReadable = false;
    state.savedActivitiesWarning = error.message === "activity-changed" ? "warning.activityChanged"
      : error.message === "storage-lock-unavailable" ? "warning.activitiesLock"
        : error.message === "storage-read-unavailable" ? "warning.activitiesRead" : "warning.activitiesSave";
    return false;
  }
}

function isActivityKept() {
  return activitiesReadable && state.savedActivities.some((activity) =>
    activity.title === state.planDraft.title && activity.notes === state.planDraft.notes);
}

function readExpectedActivity(expected) {
  try {
    state.savedActivities = readStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id");
    activitiesReadable = true;
    const current = state.savedActivities.find((activity) => activity.id === expected.id);
    if (!sameSavedActivity(current, expected)) {
      state.pendingUseActivity = null;
      state.savedActivitiesWarning = "warning.activityChanged";
      return null;
    }
    state.savedActivitiesWarning = null;
    return current;
  } catch (error) {
    console.error("Unable to read the selected activity.", error);
    activitiesReadable = false;
    state.pendingUseActivity = null;
    state.savedActivitiesWarning = "warning.activitiesRead";
    return null;
  }
}

function applySavedActivity(activity) {
  state.planDraft = { ...state.planDraft, title: activity.title, notes: activity.notes };
  state.pendingUseActivity = null;
  render();
  statusRegion.textContent = t("notice.activityUsed", { title: activity.title });
  focusTarget("#plan-title");
}

function loadLocale() {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return Object.prototype.hasOwnProperty.call(locales, saved) ? saved : "en";
  } catch (error) {
    console.error("Unable to read the language preference.", error);
    startupLocaleWarning = "locale.readWarning";
    return "en";
  }
}

function t(key, values) {
  return translate(state.locale, key, values);
}

function changeLocale(locale) {
  if (state.saving || !Object.prototype.hasOwnProperty.call(locales, locale)) return;
  state.locale = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    state.localeWarning = null;
  } catch (error) {
    console.error("Unable to save the language preference.", error);
    state.localeWarning = "locale.saveWarning";
  }
  render();
  statusRegion.textContent = t(state.localeWarning ?? "locale.changed");
  focusTarget("#interface-language");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function readStoredItems(key, validateItem, identity) {
  const raw = window.localStorage.getItem(key);
  if (raw === null) return [];
  const saved = JSON.parse(raw);
  if (
    saved?.version !== 1 || !Array.isArray(saved.items) ||
    !saved.items.every(validateItem) ||
    new Set(saved.items.map((item) => item[identity])).size !== saved.items.length
  ) throw new Error("Saved data has an unexpected format.");
  return saved.items;
}

async function updateStoredItems(key, validateItem, identity, update, { quiet = false } = {}) {
  if (!quiet) {
    state.saving = true;
    appRoot.inert = true;
    appRoot.setAttribute("aria-busy", "true");
  }
  let lockEntered = false;
  try {
    if (!navigator.locks) throw new Error("storage-lock-unavailable");
    return await navigator.locks.request(key, { mode: "exclusive" }, () => {
      lockEntered = true;
      let current;
      try {
        current = readStoredItems(key, validateItem, identity);
      } catch {
        throw new Error("storage-read-unavailable");
      }
      const items = update(current);
      if (items !== current) {
        window.localStorage.setItem(key, JSON.stringify({ version: 1, items }));
      }
      return items;
    });
  } catch (error) {
    if (!lockEntered) throw new Error("storage-lock-unavailable");
    throw error;
  } finally {
    if (!quiet) {
      state.saving = false;
      appRoot.inert = false;
      appRoot.removeAttribute("aria-busy");
    }
  }
}

function isValidPlan(plan) {
  return plan && typeof plan.id === "string" && plan.id.length > 0 &&
    typeof plan.title === "string" && plan.title.trim().length > 0 && plan.title.length <= 160 &&
    typeof plan.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(plan.date) &&
    domain.localDateKey(domain.dateFromKey(plan.date)) === plan.date &&
    (plan.time === null || (typeof plan.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(plan.time))) &&
    typeof plan.notes === "string" && plan.notes.length <= 4000;
}

function normalizePlan({ id, title, date, time, notes }) {
  return { id, title, date, time, notes };
}

function isValidLegacyPlan(plan) {
  return plan && typeof plan.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(plan.date) &&
    domain.localDateKey(domain.dateFromKey(plan.date)) === plan.date &&
    typeof plan.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(plan.time) &&
    plan.slotId === `${plan.date}|${plan.time}` &&
    domain.getLegacyActivityTitle(plan.activityId, initialLocale) !== null;
}

function convertLegacyPlan(plan) {
  return {
    id: `legacy:${plan.slotId}`,
    title: domain.getLegacyActivityTitle(plan.activityId, initialLocale),
    date: plan.date,
    time: plan.time,
    notes: "",
  };
}

function readPlans() {
  if (window.localStorage.getItem(PLANS_STORAGE_KEY) !== null) {
    return readStoredItems(PLANS_STORAGE_KEY, isValidPlan, "id");
  }
  if (window.localStorage.getItem(LEGACY_PLANS_STORAGE_KEY) !== null) {
    const plans = readStoredItems(LEGACY_PLANS_STORAGE_KEY, isValidLegacyPlan, "slotId");
    legacyMigrationPending = true;
    return plans.map(convertLegacyPlan);
  }
  return [];
}

function loadPlans() {
  try {
    return readPlans();
  } catch (error) {
    console.error("Unable to read saved plans.", error);
    plansReadable = false;
    startupStorageWarning = "warning.planRead";
    return [];
  }
}

async function migrateLegacyPlans() {
  if (!legacyMigrationPending) return true;
  if (state.plansMigrating) return false;
  state.plansMigrating = true;
  render();
  try {
    if (!navigator.locks) throw new Error("storage-lock-unavailable");
    state.plans = await navigator.locks.request(LEGACY_PLANS_STORAGE_KEY, { mode: "exclusive" }, () =>
      updateStoredItems(PLANS_STORAGE_KEY, isValidPlan, "id", (current) => {
        if (window.localStorage.getItem(PLANS_STORAGE_KEY) !== null) return current;
        return readStoredItems(LEGACY_PLANS_STORAGE_KEY, isValidLegacyPlan, "slotId").map(convertLegacyPlan);
      }));
    legacyMigrationPending = false;
    plansReadable = true;
    state.storageWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to preserve the training plans in general planning.", error);
    state.storageWarning = "warning.planMigration";
    return false;
  } finally {
    state.plansMigrating = false;
    render();
  }
}

async function savePlans(update) {
  if (legacyMigrationPending && !await migrateLegacyPlans()) return false;
  try {
    state.plans = await updateStoredItems(PLANS_STORAGE_KEY, isValidPlan, "id", update);
    plansReadable = true;
    state.storageWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to save the plan.", error);
    if (error.message === "storage-read-unavailable") plansReadable = false;
    state.storageWarning = error.message === "plan-changed" ? "warning.planChanged"
      : error.message === "storage-lock-unavailable" ? "warning.planLock" : "warning.planSave";
    return false;
  }
}

function samePlan(left, right) {
  return Boolean(left && right && ["id", "title", "date", "time", "notes"]
    .every((field) => left[field] === right[field]));
}

function hasUnsavedPlan() {
  const draft = state.planDraft;
  return Boolean(draft.title.trim() || draft.notes.trim() || draft.time || draft.date !== blankPlanDate);
}

function isValidDraftCheckpoint(checkpoint) {
  return checkpoint && checkpoint.id === "draft" &&
    typeof checkpoint.text === "string" && checkpoint.text.trim().length > 0 && checkpoint.text.length <= 4000 &&
    typeof checkpoint.savedAt === "string" && Number.isFinite(Date.parse(checkpoint.savedAt));
}

function sameDraftCheckpoint(left, right) {
  if (!left || !right) return left === right;
  return left.text === right.text && left.savedAt === right.savedAt;
}

function loadDraftCheckpoint() {
  try {
    initialDraftCheckpoint = readStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id")[0] ?? null;
    return initialDraftCheckpoint;
  } catch (error) {
    console.error("Unable to read the draft checkpoint.", error);
    draftReadable = false;
    startupDraftWarning = "warning.draftRead";
    return null;
  }
}

async function keepDraftCheckpoint() {
  const text = state.draft;
  const expected = state.draftCheckpoint;
  try {
    const items = await updateStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id", (current) => {
      if (!sameDraftCheckpoint(current[0] ?? null, expected)) throw new Error("draft-changed");
      return [{ id: "draft", text, savedAt: new Date().toISOString() }];
    });
    state.draftCheckpoint = items[0];
    draftReadable = true;
    state.draftWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to keep the draft checkpoint.", error);
    if (error.message === "storage-read-unavailable") draftReadable = false;
    state.draftWarning = error.message === "storage-lock-unavailable" ? "warning.draftLock"
      : error.message === "storage-read-unavailable" ? "warning.draftRead"
        : error.message === "draft-changed" ? "warning.draftChanged" : "warning.draftSave";
    return false;
  }
}

async function clearDraftCheckpoint(expected) {
  if (!expected) return;
  try {
    await updateStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id", (items) =>
      sameDraftCheckpoint(items[0] ?? null, expected) ? [] : items);
    state.draftCheckpoint = null;
    state.draftWarning = null;
  } catch (error) {
    console.error("Unable to clear the draft checkpoint after saving a stone.", error);
    state.draftWarning = "warning.draftClear";
  }
}

function hasUncheckpointedDraft() {
  if (!state.draft.trim() && !state.draftCheckpoint) return false;
  if (!draftReadable || state.draft !== state.draftCheckpoint?.text) return true;
  try {
    const current = readStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id")[0] ?? null;
    return !sameDraftCheckpoint(current, state.draftCheckpoint);
  } catch {
    return true;
  }
}

function renderDraftWarning() {
  return state.draftWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.draftWarning))}</p>` : "";
}

function normalizeWritingStone({ id, kind, sourceId, text, createdAt }) {
  return { id, kind, sourceId, text, createdAt };
}

function createBackup() {
  const stones = readStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id");
  const checkpoint = readStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id")[0] ?? null;
  const plans = readPlans();
  const activities = readStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id");
  const sourceIds = new Set(stones.map((stone) => stone.sourceId));
  return {
    format: "acta-diurna-backup",
    version: 3,
    exportedAt: new Date().toISOString(),
    stones: stones.map(normalizeWritingStone),
    checkpoint,
    plans: plans.map(normalizePlan),
    activities: activities.map(normalizeSavedActivity),
    sources: landings.filter((landing) => sourceIds.has(landing.id))
      .map(({ id, title, author, url }) => ({ id, title, author, url })),
  };
}

function parseBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("backup-invalid");
  }
  const writingOnly = backup?.format === "acta-diurna-writing" && backup.version === 1;
  const hasPlans = backup?.format === "acta-diurna-backup" && [2, 3].includes(backup.version);
  const hasActivities = hasPlans && backup.version === 3;
  if (
    !(writingOnly || hasPlans) ||
    typeof backup.exportedAt !== "string" || !Number.isFinite(Date.parse(backup.exportedAt)) ||
    !Array.isArray(backup.stones) || !backup.stones.every(isValidStoredStone) ||
    new Set(backup.stones.map((stone) => stone.id)).size !== backup.stones.length ||
    (backup.checkpoint !== null && !isValidDraftCheckpoint(backup.checkpoint)) ||
    !Array.isArray(backup.sources) || !backup.sources.every((source) => source &&
      ["id", "title", "author", "url"].every((field) => typeof source[field] === "string")) ||
    (hasPlans && (!Array.isArray(backup.plans) || !backup.plans.every(isValidPlan) ||
      new Set(backup.plans.map((plan) => plan.id)).size !== backup.plans.length)) ||
    (hasActivities && (!Array.isArray(backup.activities) || !backup.activities.every(isValidSavedActivity) ||
      new Set(backup.activities.map((activity) => activity.id)).size !== backup.activities.length))
  ) throw new Error("backup-invalid");
  return {
    stones: backup.stones.map(normalizeWritingStone),
    checkpoint: backup.checkpoint ? {
      id: "draft", text: backup.checkpoint.text, savedAt: backup.checkpoint.savedAt,
    } : null,
    plans: hasPlans ? backup.plans.map(normalizePlan) : [],
    activities: hasActivities ? backup.activities.map(normalizeSavedActivity) : [],
    hasPlans,
    hasActivities,
  };
}

function mergeWritingStones(current, incoming) {
  const byId = new Map(current.map((stone) => [stone.id, stone]));
  const additions = [];
  for (const stone of incoming) {
    const existing = byId.get(stone.id);
    if (!existing) additions.push(stone);
    else if (["kind", "sourceId", "text", "createdAt"].some((field) => existing[field] !== stone[field])) {
      throw new Error("backup-stone-conflict");
    }
  }
  return additions.length ? [...additions, ...current] : current;
}

function mergePlans(current, incoming) {
  const byId = new Map(current.map((plan) => [plan.id, plan]));
  const additions = [];
  for (const plan of incoming) {
    const existing = byId.get(plan.id);
    if (!existing) additions.push(plan);
    else if (!samePlan(existing, plan)) throw new Error("backup-plan-conflict");
  }
  return additions.length ? [...current, ...additions] : current;
}

function mergeSavedActivities(current, incoming) {
  const byId = new Map(current.map((activity) => [activity.id, activity]));
  const additions = [];
  for (const activity of incoming) {
    const existing = byId.get(activity.id);
    if (!existing) additions.push(activity);
    else if (!sameSavedActivity(existing, activity)) throw new Error("backup-activity-conflict");
  }
  return additions.length ? [...current, ...additions] : current;
}

async function readBackup(file) {
  if (!file || state.backupReading) return;
  state.backupReading = true;
  state.backupImport = null;
  state.backupWarning = null;
  state.backupNotice = null;
  render();
  try {
    state.backupImport = {
      fileName: file.name,
      backup: parseBackup(await file.text()),
      stonesRestored: false,
      checkpointRestored: false,
      plansRestored: false,
      activitiesRestored: false,
    };
  } catch (error) {
    state.backupWarning = error.message === "backup-invalid" ? "backup.invalid" : "backup.fileReadFailed";
  } finally {
    state.backupReading = false;
    if (["pile", "planner"].includes(state.screen)) {
      render();
      focusTarget("#backup-heading");
    }
  }
}

async function restoreWritingStones() {
  const preview = state.backupImport;
  if (!preview || preview.stonesRestored || !preview.backup.stones.length) return;
  state.backupWarning = null;
  state.backupNotice = null;
  let count = 0;
  try {
    state.stones = await updateStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id", (current) => {
      const merged = mergeWritingStones(current, preview.backup.stones);
      count = merged.length - current.length;
      return merged;
    });
    stonesReadable = true;
    state.stonesWarning = null;
    preview.stonesRestored = true;
    state.backupNotice = { key: count === 1 ? "backup.oneStoneRestored" : "backup.stonesRestored", values: { count } };
  } catch (error) {
    state.backupWarning = error.message === "backup-stone-conflict" ? "backup.stoneConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.backupWarning ? t(state.backupWarning)
    : t(state.backupNotice.key, state.backupNotice.values);
  focusTarget("#backup-heading");
}

async function restoreWritingCheckpoint() {
  const preview = state.backupImport;
  if (!preview?.backup.checkpoint || preview.checkpointRestored) return;
  state.backupWarning = null;
  state.backupNotice = null;
  try {
    const items = await updateStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id", (current) => {
      if (!current.length) return [preview.backup.checkpoint];
      if (!sameDraftCheckpoint(current[0], preview.backup.checkpoint)) throw new Error("backup-draft-conflict");
      return current;
    });
    const preservedDraft = state.draft.length > 0;
    if (!preservedDraft) {
      state.draftCheckpoint = items[0];
      state.draft = items[0].text;
    }
    draftReadable = true;
    state.draftWarning = null;
    preview.checkpointRestored = true;
    state.backupNotice = { key: preservedDraft ? "backup.checkpointRestoredWithDraft" : "backup.checkpointRestored" };
  } catch (error) {
    state.backupWarning = error.message === "backup-draft-conflict" ? "backup.draftConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.backupWarning ? t(state.backupWarning) : t(state.backupNotice.key);
  focusTarget("#backup-heading");
}

async function restorePlans() {
  const preview = state.backupImport;
  if (!preview || preview.plansRestored || !preview.backup.plans.length) return;
  state.backupWarning = null;
  state.backupNotice = null;
  let count = 0;
  try {
    if (legacyMigrationPending && !await migrateLegacyPlans()) throw new Error("backup-migration-failed");
    state.plans = await updateStoredItems(PLANS_STORAGE_KEY, isValidPlan, "id", (current) => {
      const merged = mergePlans(current, preview.backup.plans);
      count = merged.length - current.length;
      return merged;
    });
    plansReadable = true;
    state.storageWarning = null;
    preview.plansRestored = true;
    state.backupNotice = { key: count === 1 ? "backup.onePlanRestored" : "backup.plansRestored", values: { count } };
  } catch (error) {
    state.backupWarning = error.message === "backup-plan-conflict" ? "backup.planConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.backupWarning ? t(state.backupWarning)
    : t(state.backupNotice.key, state.backupNotice.values);
  focusTarget("#backup-heading");
}

async function restoreSavedActivities() {
  const preview = state.backupImport;
  if (!preview || preview.activitiesRestored || !preview.backup.activities.length) return;
  state.backupWarning = null;
  state.backupNotice = null;
  let count = 0;
  try {
    state.savedActivities = await updateStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id", (current) => {
      const merged = mergeSavedActivities(current, preview.backup.activities);
      count = merged.length - current.length;
      return merged;
    });
    activitiesReadable = true;
    state.savedActivitiesWarning = null;
    preview.activitiesRestored = true;
    state.backupNotice = { key: count === 1 ? "backup.oneActivityRestored" : "backup.activitiesRestored", values: { count } };
  } catch (error) {
    state.backupWarning = error.message === "backup-activity-conflict" ? "backup.activityConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.backupWarning ? t(state.backupWarning)
    : t(state.backupNotice.key, state.backupNotice.values);
  focusTarget("#backup-heading");
}

function isValidStoredStone(stone) {
  return stone && typeof stone.id === "string" &&
    typeof stone.text === "string" && stone.text.trim().length > 0 && stone.text.length <= 4000 &&
    typeof stone.createdAt === "string" && Number.isFinite(Date.parse(stone.createdAt)) &&
    ((stone.kind === "own" && stone.sourceId === null) ||
      (stone.kind === "saved" && typeof stone.sourceId === "string" && stone.sourceId.length > 0));
}

function loadStones() {
  try {
    return readStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id");
  } catch (error) {
    console.error("Unable to read private stones.", error);
    stonesReadable = false;
    startupStonesWarning = "warning.stonesRead";
    return [];
  }
}

async function saveStones(update) {
  try {
    state.stones = await updateStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id", update);
    stonesReadable = true;
    state.stonesWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to save private stones.", error);
    state.stonesWarning = error.message === "storage-lock-unavailable" ? "warning.stonesLock" : "warning.stonesSave";
    return false;
  }
}

function renderStonesWarning() {
  return `<div data-stones-warning>${state.stonesWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.stonesWarning))}</p>` : ""}</div>`;
}

function isValidFireLog(log) {
  return log !== null && typeof log.id === "string" && log.id.length > 0 &&
    typeof log.text === "string" && log.text.trim().length > 0 && log.text.length <= 4000 &&
    typeof log.createdAt === "string" && Number.isFinite(Date.parse(log.createdAt));
}

function isWarmFireLog(log, now = Date.now()) {
  return now - Date.parse(log.createdAt) < FIRE_WINDOW_DAYS * 86400000;
}

function loadFireLogs() {
  try {
    return readStoredItems(FIRE_STORAGE_KEY, isValidFireLog, "id").filter((log) => isWarmFireLog(log));
  } catch (error) {
    console.error("Unable to read the fire logs.", error);
    fireReadable = false;
    startupFireWarning = "warning.fireRead";
    return [];
  }
}

async function pruneCooledFireLogs() {
  try {
    await updateStoredItems(FIRE_STORAGE_KEY, isValidFireLog, "id", (items) => {
      const warm = items.filter((log) => isWarmFireLog(log));
      return warm.length === items.length ? items : warm;
    }, { quiet: true });
    fireReadable = true;
  } catch (error) {
    console.error("Unable to prune cooled fire logs.", error);
  }
}

async function saveFireLog(text) {
  try {
    state.fireLogs = await updateStoredItems(FIRE_STORAGE_KEY, isValidFireLog, "id", (items) => [{
      id: crypto.randomUUID(), text, createdAt: new Date().toISOString(),
    }, ...items]);
    fireReadable = true;
    state.fireWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to leave a fire log.", error);
    state.fireWarning = error.message === "storage-lock-unavailable" ? "warning.fireLock" : "warning.fireSave";
    return false;
  }
}

async function clearFireLogs() {
  try {
    state.fireLogs = await updateStoredItems(FIRE_STORAGE_KEY, isValidFireLog, "id", () => []);
    fireReadable = true;
    state.fireWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to clear the fire.", error);
    state.fireWarning = error.message === "storage-lock-unavailable" ? "warning.fireLock" : "warning.fireSave";
    return false;
  }
}

function renderFireWarning() {
  return `<div data-fire-warning>${state.fireWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.fireWarning))}</p>` : ""}</div>`;
}

function renderCairnMark() {
  return `<svg class="cairn-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M7 35c2-5 29-6 34 0 5 7-34 9-34 0Z" fill="currentColor" opacity=".9"/>
    <path d="M12 24c3-5 21-5 25 0 4 7-27 8-25 0Z" fill="currentColor" opacity=".65"/>
    <path d="M19 13c2-4 10-4 12 0 3 6-14 7-12 0Z" fill="currentColor" opacity=".45"/>
  </svg>`;
}

function renderFooter() {
  return `<footer class="page-footer"><span>Acta Diurna</span><span>${t("app.footer")}</span></footer>`;
}

function navigate(screen, { replace = false } = {}) {
  refreshStoredState();
  state.removingStoneId = null;
  state.removingPlan = null;
  state.removingActivity = null;
  state.pendingUseActivity = null;
  state.screen = screen;
  window.history[replace ? "replaceState" : "pushState"]({ screen }, "", `#${screen}`);
  render();
  focusTarget("section h2");
  window.scrollTo({ top: 0, behavior: "instant" });
}

function refreshStoredState() {
  try {
    state.stones = readStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id");
    if (!stonesReadable) state.stonesWarning = null;
    stonesReadable = true;
    if (!state.stones.some((stone) => stone.id === state.removingStoneId)) state.removingStoneId = null;
  } catch (error) {
    console.error("Unable to refresh private stones.", error);
    stonesReadable = false;
    state.stonesWarning = "warning.stonesRefresh";
  }
  try {
    state.plans = readPlans();
    if (!plansReadable && state.storageWarning === "warning.planRead") state.storageWarning = null;
    plansReadable = true;
    if (state.removingPlan && !state.plans.some((plan) => samePlan(plan, state.removingPlan))) {
      state.removingPlan = null;
      state.storageWarning = "warning.planChanged";
    }
  } catch (error) {
    console.error("Unable to refresh saved plans.", error);
    plansReadable = false;
    state.removingPlan = null;
    state.storageWarning = "warning.planRead";
  }
  try {
    state.savedActivities = readStoredItems(ACTIVITIES_STORAGE_KEY, isValidSavedActivity, "id");
    if (!activitiesReadable && state.savedActivitiesWarning === "warning.activitiesRead") state.savedActivitiesWarning = null;
    activitiesReadable = true;
    if (state.removingActivity && !state.savedActivities.some((activity) => sameSavedActivity(activity, state.removingActivity))) {
      state.removingActivity = null;
      state.savedActivitiesWarning = "warning.activityChanged";
    }
    if (state.pendingUseActivity && !state.savedActivities.some((activity) => sameSavedActivity(activity, state.pendingUseActivity))) {
      state.pendingUseActivity = null;
      state.savedActivitiesWarning = "warning.activityChanged";
    }
  } catch (error) {
    console.error("Unable to refresh saved activities.", error);
    activitiesReadable = false;
    state.removingActivity = null;
    state.pendingUseActivity = null;
    state.savedActivitiesWarning = "warning.activitiesRead";
  }
  try {
    state.fireLogs = readStoredItems(FIRE_STORAGE_KEY, isValidFireLog, "id").filter((log) => isWarmFireLog(log));
    if (!fireReadable && state.fireWarning === "warning.fireRead") state.fireWarning = null;
    fireReadable = true;
  } catch (error) {
    console.error("Unable to refresh fire logs.", error);
    fireReadable = false;
    state.clearingFire = null;
    state.fireWarning = "warning.fireRead";
  }
}

function getUpcomingPlan() {
  return [...state.plans].filter((plan) => domain.isUpcomingPlan(plan)).sort(domain.comparePlans)[0] ?? null;
}

function getTimeContext() {
  return `${domain.localDateKey(new Date())}|${getUpcomingPlan()?.id ?? ""}`;
}

function refreshVisibleState() {
  if (state.saving || state.plansMigrating || document.visibilityState !== "visible") return;
  const previous = JSON.stringify([state.stones, state.plans, state.savedActivities, state.savedActivitiesWarning, state.stonesWarning, state.storageWarning, state.fireLogs, state.fireWarning]);
  refreshStoredState();
  const current = JSON.stringify([state.stones, state.plans, state.savedActivities, state.savedActivitiesWarning, state.stonesWarning, state.storageWarning, state.fireLogs, state.fireWarning]);
  if (previous === current && renderedTimeContext === getTimeContext()) return;
  if (state.screen === "write") {
    const warning = appRoot.querySelector("[data-stones-warning]");
    warning.textContent = state.stonesWarning ? t(state.stonesWarning) : "";
    warning.className = state.stonesWarning ? "storage-warning" : "";
    warning.setAttribute("role", "alert");
    appRoot.querySelector('#stone-form button[type="submit"]').disabled = !state.draft.trim() || !stonesReadable;
    return;
  }
  const active = document.activeElement;
  const start = active?.selectionStart;
  const end = active?.selectionEnd;
  render();
  if (!active || active === document.body) return;
  const replacement = active.id ? document.getElementById(active.id) :
    [...appRoot.querySelectorAll("[data-action]")].find((element) =>
      Object.entries(active.dataset).every(([key, value]) => element.dataset[key] === value));
  if (replacement instanceof HTMLElement && !replacement.disabled) {
    replacement.focus();
    if (typeof start === "number" && typeof end === "number") replacement.setSelectionRange(start, end);
  } else focusTarget("section h2");
}

function formatDate(date, options) {
  return new Intl.DateTimeFormat(locales[state.locale].dateLocale, options).format(date);
}

function formatWeekday(dateKey, options = { weekday: "long" }) {
  const label = formatDate(domain.dateFromKey(dateKey), options);
  return label.charAt(0).toLocaleUpperCase(state.locale) + label.slice(1);
}

function formatTime(time) {
  const [hour, minute] = time.split(":").map(Number);
  return formatDate(new Date(2000, 0, 1, hour, minute), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function formatPlanDate(plan) {
  const date = formatWeekday(plan.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${date} · ${plan.time === null ? t("plan.noTime") : formatTime(plan.time)}`;
}

function renderHeader() {
  const current = state.screen === "write" ? "pile" : state.screen;
  const links = ["home", "pile", "planner", "paths", "fire"];
  return `
    <header class="screen-header">
      <h1 id="screen-title"><button class="brand" type="button" data-action="navigate" data-screen="home" aria-label="${t("app.homeLabel")}">
        ${renderCairnMark()}<span>Acta Diurna<small>${t("app.tagline")}</small></span>
      </button></h1>
      <div class="header-controls">
        <nav class="top-navigation" aria-label="${t("app.navigation")}">
          ${links.map((screen) => `<button type="button" data-action="navigate" data-screen="${screen}" ${current === screen ? 'aria-current="page"' : ""}>${t(`nav.${screen}`)}</button>`).join("")}
        </nav>
        <label class="locale-picker" for="interface-language">${t("locale.label")}
          <select id="interface-language">${Object.entries(locales).map(([locale, details]) => `<option value="${locale}" lang="${locale}" ${state.locale === locale ? "selected" : ""}>${details.name}</option>`).join("")}</select>
        </label>
      </div>
    </header>
    ${state.localeWarning ? `<p class="storage-warning" role="alert">${t(state.localeWarning)}</p>` : ""}
  `;
}

function renderStorageWarning() {
  return state.storageWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.storageWarning))}</p>` : "";
}

function focusTarget(selector) {
  const target = appRoot.querySelector(selector);
  if (target instanceof HTMLElement) target.focus();
}

function renderCalendar() {
  const monday = domain.startOfWeek(new Date());
  return `
    <section class="week-calendar" aria-label="${t("week.heading")}">
      <h3>${t("week.heading")}</h3>
      <div class="week-calendar__days">
        ${[0, 1, 2, 3, 4, 5, 6].map((index) => {
          const date = new Date(monday);
          date.setDate(monday.getDate() + index);
          const dateKey = domain.localDateKey(date);
          const label = formatWeekday(dateKey, { weekday: "short" });
          const fullDate = formatWeekday(dateKey, { weekday: "long", day: "numeric", month: "long" });
          const hasPlan = state.plans.some((plan) => plan.date === dateKey);
          return `<div class="week-calendar__day" aria-label="${hasPlan ? t("week.dayLabel", { date: fullDate }) : fullDate}">
            <span class="week-calendar__label">${label}</span><span class="week-calendar__date">${date.getDate()}</span>
            <span class="week-calendar__marker${hasPlan ? " is-active" : ""}" aria-hidden="true"></span>
          </div>`;
        }).join("")}
      </div>
      <p class="week-calendar__legend"><span class="week-calendar__marker is-active" aria-hidden="true"></span><span>${t("week.planned")}</span></p>
    </section>
  `;
}

function renderHomeScreen() {
  const landing = landings[state.landingIndex];
  const kept = state.stones.some((stone) => stone.sourceId === landing.id);
  const upcoming = getUpcomingPlan();
  const today = new Date();
  const dateLabel = formatDate(today, { weekday: "long", day: "numeric", month: "long" });
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="day-screen" aria-labelledby="home-heading">
      <div class="day-introduction">
        <div>
          <p class="eyebrow"><time datetime="${domain.localDateKey(today)}">${escapeHtml(dateLabel)}</time></p>
          <h2 id="home-heading" tabindex="-1">${escapeHtml(t("home.titleFirst"))}<br>${escapeHtml(t("home.titleLast"))}</h2>
          <p class="intro-copy">${escapeHtml(t("home.introFirst"))}<br class="desktop-break"> ${escapeHtml(t("home.introLast"))}</p>
          <button class="text-action" type="button" data-action="navigate" data-screen="write">${escapeHtml(t(state.draft.trim() ? "action.resumeDraft" : "action.write"))} <span aria-hidden="true">↗</span></button>
        </div>
        <figure class="day-landscape"><img src="../assets/2.png" width="1024" height="1536" alt="${escapeHtml(t("home.imageAlt"))}"><figcaption>${escapeHtml(t("home.imageCaption"))}</figcaption></figure>
      </div>
      <div class="day-content">
        <article class="landing-card" aria-labelledby="landing-heading">
          <div class="section-label"><h3 id="landing-heading">${escapeHtml(t("home.landing"))}</h3><span>${escapeHtml(t("home.from"))}</span></div>
          <blockquote lang="en">${escapeHtml(landing.text)}</blockquote>
          <p class="stone-credit">${escapeHtml(landing.author)} · <a href="${escapeHtml(landing.url)}" target="_blank" rel="noopener noreferrer" lang="en">${escapeHtml(landing.title)}</a> <span>(${escapeHtml(t("home.excerpt"))})</span></p>
          <div class="landing-actions">
            <button class="quiet-action" type="button" data-action="keep-landing" ${kept || !stonesReadable ? "disabled" : ""}>${escapeHtml(t(kept ? "home.kept" : "home.keep"))}</button>
            <button class="text-action" type="button" data-action="next-landing">${escapeHtml(t("home.another"))} <span aria-hidden="true">↻</span></button>
          </div>
          <p class="prototype-note">${escapeHtml(t("home.selectionNote"))}</p>
          ${renderStonesWarning()}${renderDraftWarning()}
        </article>
        <aside class="day-aside" aria-label="${escapeHtml(t("home.otherPaths"))}">
          <article class="day-plan">
            <p class="eyebrow">${escapeHtml(t("home.yourDay"))}</p>
            <h3>${escapeHtml(upcoming ? upcoming.title : t("home.dayIsYours"))}</h3>
            <p>${escapeHtml(upcoming ? formatPlanDate(upcoming) : t("home.planningHint"))}</p>
            <button class="text-action" type="button" data-action="navigate" data-screen="planner">${escapeHtml(t("home.toPlanning"))} <span aria-hidden="true">→</span></button>
          </article>
          <article class="pile-invitation">${renderCairnMark()}
            <div><h3>${escapeHtml(t("home.pileTitle"))}</h3><p>${escapeHtml(t("home.pileHint"))}</p>
              <button class="text-action" type="button" data-action="navigate" data-screen="pile">${escapeHtml(t("home.visitPile"))} <span aria-hidden="true">→</span></button>
            </div>
          </article>
        </aside>
      </div>
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "home";
}

function renderBackup() {
  const preview = state.backupImport;
  return `
    <section class="writing-backup" aria-labelledby="backup-heading">
      <h3 id="backup-heading" tabindex="-1">${escapeHtml(t("backup.title"))}</h3>
      <p class="prototype-note" id="backup-scope">${escapeHtml(t("backup.scope"))}</p>
      <div class="form-actions">
        <button class="quiet-action" type="button" data-action="export-backup" ${state.backupReading ? "disabled" : ""}>${escapeHtml(t("backup.download"))}</button>
        <label class="quiet-action backup-file-control" for="backup-file">${escapeHtml(t("backup.choose"))}<input class="visually-hidden" id="backup-file" type="file" accept=".json,application/json" aria-label="${escapeHtml(t("backup.choose"))}" aria-describedby="backup-scope" ${state.backupReading ? "disabled" : ""}></label>
      </div>
      ${state.backupReading ? `<p class="prototype-note" role="status">${escapeHtml(t("backup.reading"))}</p>` : ""}
      ${state.backupWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.backupWarning))}</p>` : ""}
      ${state.backupNotice ? `<p class="prototype-note" role="status">${escapeHtml(t(state.backupNotice.key, state.backupNotice.values))}</p>` : ""}
      ${preview ? `<div class="backup-preview" role="group" aria-label="${escapeHtml(t("backup.preview"))}">
        <p>${escapeHtml(t("backup.file", { name: preview.fileName }))}</p>
        <p>${escapeHtml(t(preview.backup.stones.length === 1 ? "backup.contentsOne" : "backup.contents", { count: preview.backup.stones.length, checkpoint: t(preview.backup.checkpoint ? "backup.hasCheckpoint" : "backup.noCheckpoint") }))}</p>
        <p>${escapeHtml(t(preview.backup.hasPlans ? (preview.backup.plans.length === 1 ? "backup.onePlan" : "backup.planContents") : "backup.writingOnly", { count: preview.backup.plans.length }))}</p>
        <p>${escapeHtml(t(preview.backup.hasActivities ? (preview.backup.activities.length === 1 ? "backup.oneActivity" : "backup.activityContents") : "backup.noActivities", { count: preview.backup.activities.length }))}</p>
        <p>${escapeHtml(t("backup.rule"))}</p>
        <div class="form-actions">
          <button class="quiet-action" type="button" data-action="restore-stones" ${preview.stonesRestored || !preview.backup.stones.length ? "disabled" : ""}>${escapeHtml(t(preview.stonesRestored ? "backup.stonesDone" : "backup.restoreStones"))}</button>
          <button class="quiet-action" type="button" data-action="restore-checkpoint" ${preview.checkpointRestored || !preview.backup.checkpoint ? "disabled" : ""}>${escapeHtml(t(preview.checkpointRestored ? "backup.draftDone" : "backup.restoreDraft"))}</button>
          ${preview.backup.hasPlans ? `<button class="quiet-action" type="button" data-action="restore-plans" ${preview.plansRestored || !preview.backup.plans.length || state.plansMigrating ? "disabled" : ""}>${escapeHtml(t(preview.plansRestored ? "backup.plansDone" : "backup.restorePlans"))}</button>` : ""}
          ${preview.backup.hasActivities ? `<button class="quiet-action" type="button" data-action="restore-activities" ${preview.activitiesRestored || !preview.backup.activities.length ? "disabled" : ""}>${escapeHtml(t(preview.activitiesRestored ? "backup.activitiesDone" : "backup.restoreActivities"))}</button>` : ""}
          <button class="text-action" type="button" data-action="cancel-backup-import">${escapeHtml(t("backup.cancel"))}</button>
        </div>
      </div>` : ""}
    </section>
  `;
}

function renderPileScreen() {
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen" aria-labelledby="pile-heading">
      <p class="eyebrow">${escapeHtml(t("pile.private"))}</p>
      <div class="page-title-row"><h2 id="pile-heading" tabindex="-1">${escapeHtml(t("pile.title"))}</h2><button class="quiet-action" type="button" data-action="navigate" data-screen="write">${escapeHtml(t("action.write"))}</button></div>
      <p class="intro-copy">${escapeHtml(t("pile.intro"))}</p>
      ${renderStonesWarning()}${renderDraftWarning()}
      ${state.stones.length ? `<div class="stone-list">${state.stones.map((stone) => {
        const source = landings.find((landing) => landing.id === stone.sourceId);
        const drifted = stone.kind === "saved" && Boolean(source) && source.text !== stone.text;
        return `<article class="kept-stone">
          <p class="eyebrow">${stone.kind === "own" ? escapeHtml(t("pile.ownWords")) : source ? `${escapeHtml(t("home.from"))} · ${escapeHtml(source.author)}` : escapeHtml(t("home.from"))} <span class="stone-date">${escapeHtml(formatDate(new Date(stone.createdAt), { day: "numeric", month: "short", year: "numeric" }))}</span></p>
          <p class="stone-text" ${stone.kind === "saved" ? 'lang="en"' : ""}>${escapeHtml(stone.text)}</p>
          ${drifted ? `<p class="stone-changed">${escapeHtml(t("pile.changed"))}</p>` : stone.kind === "saved" && !source ? `<p class="stone-gone">${escapeHtml(t("pile.gone"))}</p>` : ""}
          <div class="stone-bottom">${source ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer" lang="en">${escapeHtml(source.title)} <span aria-hidden="true">↗</span></a>` : `<span class="muted">${escapeHtml(t("pile.privateNote"))}</span>`}
            ${state.removingStoneId !== stone.id ? `<button class="text-action remove-stone" type="button" data-action="remove-stone" data-stone-id="${escapeHtml(stone.id)}" aria-label="${escapeHtml(t("pile.removeLabel", { text: stone.text.slice(0, 60) }))}">${escapeHtml(t("action.remove"))}</button>` : ""}
          </div>
          ${state.removingStoneId === stone.id ? `<div class="stone-removal" role="group" aria-label="${escapeHtml(t("pile.removeQuestion"))}"><p>${escapeHtml(t("pile.removePrompt"))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-removal">${escapeHtml(t("pile.keep"))}</button><button class="text-action" type="button" data-action="confirm-removal">${escapeHtml(t("pile.confirmRemove"))}</button></div></div>` : ""}
        </article>`;
      }).join("")}</div>` : `<div class="pile-empty">${renderCairnMark()}<h3>${escapeHtml(t("pile.emptyTitle"))}</h3><p>${escapeHtml(t("pile.emptyFirst"))}<br>${escapeHtml(t("pile.emptyLast"))}</p><button class="text-action" type="button" data-action="navigate" data-screen="home">${escapeHtml(t("back.home"))} <span aria-hidden="true">→</span></button></div>`}
      <div class="privacy-note"><p>${escapeHtml(t("pile.storageNote"))}</p>${state.stones.length ? `<button class="quiet-action" type="button" data-action="export-stones">${escapeHtml(t("action.export"))}</button>` : ""}</div>
      ${renderBackup()}
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "pile";
}

function renderWriteScreen() {
  const checkpointKept = state.draft.trim() && !hasUncheckpointedDraft();
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen writing-screen" aria-labelledby="write-heading">
      <button class="text-action" type="button" data-action="navigate" data-screen="pile"><span aria-hidden="true">←</span> ${escapeHtml(t("back.pile"))}</button>
      <p class="eyebrow">${escapeHtml(t("write.eyebrow"))}</p>
      <h2 id="write-heading" tabindex="-1">${escapeHtml(t("write.title"))}</h2>
      <p class="intro-copy">${escapeHtml(t("write.intro"))}</p>
      <form id="stone-form" class="stone-form">
        <label for="stone-text">${escapeHtml(t("write.label"))}</label>
        <textarea id="stone-text" name="text" maxlength="4000" rows="7" aria-describedby="stone-help" placeholder="${escapeHtml(t("write.placeholder"))}">${escapeHtml(state.draft)}</textarea>
        <p id="stone-help">${escapeHtml(t("write.help"))}</p>
        ${renderStonesWarning()}${renderDraftWarning()}
        <div class="form-actions"><button class="quiet-action" type="button" data-action="keep-draft" aria-describedby="draft-help" ${!state.draft.trim() || !draftReadable || checkpointKept ? "disabled" : ""}>${escapeHtml(t(checkpointKept ? "write.checkpointKept" : "write.checkpoint"))}</button></div>
        <p class="prototype-note" id="draft-help">${escapeHtml(t("write.checkpointHelp"))}</p>
        ${state.draftCheckpoint ? `<p class="prototype-note">${escapeHtml(t("write.checkpointStatus", { date: formatDate(new Date(state.draftCheckpoint.savedAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }))}</p>` : ""}
        <div class="form-actions"><button class="solid-action" type="submit" ${!state.draft.trim() || !stonesReadable ? "disabled" : ""}>${escapeHtml(t("write.save"))}</button><button class="text-action" type="button" data-action="navigate" data-screen="home">${escapeHtml(t("back.home"))}</button></div>
      </form>
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "write";
}

function renderPathsScreen() {
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen" aria-labelledby="paths-heading">
      <p class="eyebrow">${escapeHtml(t("paths.eyebrow"))}</p>
      <h2 id="paths-heading" tabindex="-1">${escapeHtml(t("paths.titleFirst"))}<br>${escapeHtml(t("paths.titleLast"))}</h2>
      <p class="intro-copy">${escapeHtml(t("paths.intro"))}</p>
      <div class="paths-layout">
        <img class="paths-landscape" src="../assets/1.png" width="1024" height="1536" alt="${escapeHtml(t("paths.imageAlt"))}" loading="lazy">
        <div class="path-list">
          <article><p class="eyebrow">${escapeHtml(t("paths.archiveEyebrow"))}</p><h3>Cairns</h3><p>${escapeHtml(t("paths.archiveText"))}</p><a href="https://hybertius.github.io/lore-cairns/archive/" target="_blank" rel="noopener noreferrer">${escapeHtml(t("paths.archiveLink"))} <span aria-hidden="true">↗</span></a></article>
          <article><p class="eyebrow">${escapeHtml(t("paths.guideEyebrow"))}</p><h3>${escapeHtml(t("paths.guideTitle"))}</h3><p>${escapeHtml(t("paths.guideText"))}</p><a href="https://hybertius.github.io/L.O.R.E-Cairns-Wiki/getting-started.html" target="_blank" rel="noopener noreferrer">${escapeHtml(t("paths.guideLink"))} <span aria-hidden="true">↗</span></a></article>
          <article><p class="eyebrow">${escapeHtml(t("paths.galleryEyebrow"))}</p><h3>${escapeHtml(t("paths.galleryTitle"))}</h3><p>${escapeHtml(t("paths.galleryText"))}</p><a href="https://hybertius.github.io/L.O.R.E-Cairns-Gallery/" target="_blank" rel="noopener noreferrer">${escapeHtml(t("paths.galleryLink"))} <span aria-hidden="true">↗</span></a></article>
          <article><p class="eyebrow">${escapeHtml(t("paths.mountainEyebrow"))}</p><h3>${escapeHtml(t("paths.mountainTitle"))}</h3><p>${escapeHtml(t("paths.mountainText"))}</p><p class="prototype-note">${escapeHtml(t("paths.mountainNote"))}</p><button class="text-action" type="button" data-action="navigate" data-screen="pile">${escapeHtml(t("paths.toPile"))} <span aria-hidden="true">→</span></button></article>
        </div>
      </div>
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "paths";
}

function renderFireScreen() {
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen fire-screen" aria-labelledby="fire-heading">
      <p class="eyebrow">${escapeHtml(t("fire.eyebrow"))}</p>
      <h2 id="fire-heading" tabindex="-1">${escapeHtml(t("fire.title"))}</h2>
      <p class="fire-tagline">${escapeHtml(t("fire.tagline"))}</p>
      <p class="intro-copy">${escapeHtml(t("fire.intro"))}</p>
      <p class="fire-welcome">${escapeHtml(t("fire.welcome"))}</p>
      ${renderFireWarning()}
      <div class="fire-suggestions"><p class="eyebrow">${escapeHtml(t("fire.suggestionEyebrow"))}</p><p>${escapeHtml(t("fire.suggestion1"))}</p><p>${escapeHtml(t("fire.suggestion2"))}</p><p>${escapeHtml(t("fire.suggestion3"))}</p></div>
      <form id="fire-log-form" class="stone-form">
        <label for="fire-log-text">${escapeHtml(t("fire.label"))}</label>
        <textarea id="fire-log-text" name="text" maxlength="4000" rows="5" aria-describedby="fire-log-help" placeholder="${escapeHtml(t("fire.placeholder"))}">${escapeHtml(state.fireDraft)}</textarea>
        <p id="fire-log-help">${escapeHtml(t("fire.help"))}</p>
        <div class="form-actions"><button class="solid-action" type="submit" id="fire-log-submit" ${!state.fireDraft.trim() || !fireReadable ? "disabled" : ""}>${escapeHtml(t("fire.save"))}</button></div>
      </form>
      <div class="fire-logs"><h3 class="fire-logs__heading">${escapeHtml(t("fire.logsHeading"))}</h3>
        ${state.fireLogs.length ? state.fireLogs.map((log) => `<article class="fire-log"><p class="eyebrow"><span class="stone-date">${escapeHtml(formatDate(new Date(log.createdAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }))}</span></p><p class="fire-log__text">${escapeHtml(log.text)}</p></article>`).join("") : `<div class="pile-empty"><h3>${escapeHtml(t("fire.emptyTitle"))}</h3><p>${escapeHtml(t("fire.emptyBody"))}</p></div>`}
      </div>
      ${state.clearingFire && state.fireLogs.length ? `<div class="fire-removal" role="group" aria-label="${escapeHtml(t("fire.clearQuestion"))}"><p>${escapeHtml(t("fire.clearPrompt"))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-fire-clear">${escapeHtml(t("fire.keepLog"))}</button><button class="text-action" type="button" data-action="confirm-fire-clear">${escapeHtml(t("fire.confirmClear"))}</button></div></div>` : `<div class="privacy-note"><p>${escapeHtml(t("fire.storageNote"))}</p>${state.fireLogs.length ? `<button class="quiet-action" type="button" data-action="clear-fire">${escapeHtml(t("fire.clear"))}</button>` : ""}</div>`}
      <p class="prototype-note">${escapeHtml(t("fire.windowNote", { days: FIRE_WINDOW_DAYS }))}</p>
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "fire";
}

function renderSavedPlan(plan) {
  const removing = samePlan(plan, state.removingPlan);
  const description = { title: plan.title, date: formatPlanDate(plan) };
  const disabled = !plansReadable || legacyMigrationPending || state.plansMigrating;
  return `<li class="saved-booking">
    <div class="saved-booking__row"><div class="saved-booking__details">
      <h5 class="saved-booking__title">${escapeHtml(plan.title)}</h5>
      <p><time datetime="${plan.date}${plan.time === null ? "" : `T${plan.time}`}">${escapeHtml(description.date)}</time></p>
      ${plan.notes ? `<p class="plan-notes">${escapeHtml(plan.notes)}</p>` : ""}
    </div>${removing ? "" : `<button class="text-action" type="button" data-action="remove-plan" data-plan-id="${escapeHtml(plan.id)}" aria-label="${escapeHtml(t("plans.removeLabel", description))}" ${disabled ? "disabled" : ""}>${t("action.remove")}</button>`}</div>
    ${removing ? `<div class="booking-removal" role="group" aria-label="${escapeHtml(t("plans.removeLabel", description))}"><p>${escapeHtml(t("plans.removePrompt", description))}</p>${renderStorageWarning()}<div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-plan-removal">${t("plans.keep")}</button><button class="text-action" type="button" data-action="confirm-plan-removal">${t("plans.confirmRemove")}</button></div></div>` : ""}
  </li>`;
}

function renderSavedPlans() {
  const plans = [...state.plans].sort(domain.comparePlans);
  const now = new Date();
  const upcoming = plans.filter((plan) => domain.isUpcomingPlan(plan, now));
  const earlier = plans.filter((plan) => !domain.isUpcomingPlan(plan, now)).reverse();
  return `<section class="saved-plans" aria-labelledby="plans-heading">
    <h3 id="plans-heading" tabindex="-1">${t("plans.heading")}</h3>
    ${!plansReadable ? `<p class="booking-empty">${t("plans.unavailable")}</p>` : plans.length ? [
      { key: "upcoming", items: upcoming }, { key: "earlier", items: earlier },
    ].filter((group) => group.items.length).map((group) => `<div class="booking-group"><h4>${t(`plans.${group.key}`)}</h4>${group.key === "earlier" ? `<p class="booking-group__note">${t("plans.earlierNote")}</p>` : ""}<ul class="booking-list">${group.items.map(renderSavedPlan).join("")}</ul></div>`).join("") : `<p class="booking-empty">${t("plans.empty")}</p>`}
  </section>`;
}

function renderSavedActivities() {
  return `<section class="saved-activities" aria-labelledby="activities-heading">
    <h3 id="activities-heading" tabindex="-1">${t("activities.title")}</h3>
    <p class="prototype-note">${t("activities.help")}</p>
    ${state.savedActivitiesWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.savedActivitiesWarning))}</p>` : ""}
    ${!activitiesReadable ? `<p class="booking-empty">${t("activities.unavailable")}</p>` : state.savedActivities.length ? `<ul class="booking-list">${state.savedActivities.map((activity, index) => {
      const removing = sameSavedActivity(activity, state.removingActivity);
      const choosing = sameSavedActivity(activity, state.pendingUseActivity);
      const description = { title: activity.title };
      return `<li class="saved-activity"><div class="saved-activity__row"><div class="saved-activity__details">
        <h4 class="saved-activity__title">${escapeHtml(activity.title)}</h4>
        ${activity.notes ? `<p class="saved-activity__notes" id="activity-notes-${index}">${escapeHtml(activity.notes)}</p>` : ""}
      </div>${removing || choosing ? "" : `<div class="saved-activity__actions">
        <button class="text-action" type="button" data-action="use-activity" data-activity-id="${escapeHtml(activity.id)}" aria-label="${escapeHtml(t("activity.useLabel", description))}" ${activity.notes ? `aria-describedby="activity-notes-${index}"` : ""}>${t("activity.use")}</button>
        <button class="text-action" type="button" data-action="remove-activity" data-activity-id="${escapeHtml(activity.id)}" aria-label="${escapeHtml(t("activity.removeLabel", description))}">${t("action.remove")}</button>
      </div>`}</div>
      ${removing ? `<div class="booking-removal" role="group" aria-label="${escapeHtml(t("activity.removeLabel", description))}"><p>${escapeHtml(t("activity.removePrompt", description))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-activity-removal">${t("activity.keepSaved")}</button><button class="text-action" type="button" data-action="confirm-activity-removal">${t("activity.confirmRemove")}</button></div></div>` : ""}
      ${choosing ? `<div class="booking-removal" role="group" aria-label="${escapeHtml(t("activity.useLabel", description))}"><p>${escapeHtml(t("activity.replacePrompt", description))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-use-activity">${t("activity.keepWords")}</button><button class="text-action" type="button" data-action="confirm-use-activity">${t("activity.confirmUse")}</button></div></div>` : ""}
      </li>`;
    }).join("")}</ul>` : `<p class="booking-empty">${t("activities.empty")}</p>`}
  </section>`;
}

function renderPlannerScreen() {
  const upcoming = getUpcomingPlan();
  const weeklyCount = domain.getWeeklyPlanCount(state.plans);
  const draft = state.planDraft;
  const disabled = !plansReadable || legacyMigrationPending || state.plansMigrating;
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="planner-screen" aria-labelledby="planner-heading">
      <p class="eyebrow">${t("planner.eyebrow")}</p>
      <h2 id="planner-heading" tabindex="-1">${t("planner.title")}</h2>
      <p class="intro-copy">${t("planner.intro")}</p>
      ${plansReadable ? `${renderCalendar()}
        <article class="upcoming-card"><div class="upcoming-card__content"><p class="upcoming-card__eyebrow">${t("planner.upcoming")}</p><p class="upcoming-card__title">${escapeHtml(upcoming ? upcoming.title : t("planner.empty"))}</p><p class="upcoming-card__details">${escapeHtml(upcoming ? formatPlanDate(upcoming) : t("planner.emptyHint"))}</p></div></article>
        ${renderWeeklySummary(t("week.heading"), t(weeklyCount === 1 ? "week.one" : "week.many", { count: weeklyCount }))}` : ""}
      ${state.removingPlan && plansReadable ? "" : renderStorageWarning()}
      ${state.plansMigrating ? `<p class="prototype-note" role="status">${t("plan.migrating")}</p>` : legacyMigrationPending ? `<button class="quiet-action" type="button" data-action="retry-plan-migration">${t("plan.retryMigration")}</button>` : ""}
      <form id="plan-form" class="plan-form" aria-labelledby="plan-form-heading">
        <h3 id="plan-form-heading">${t("plan.add")}</h3>
        <label for="plan-title">${t("plan.title")}</label>
        <input id="plan-title" name="title" data-plan-field="title" type="text" maxlength="160" required value="${escapeHtml(draft.title)}" placeholder="${escapeHtml(t("plan.placeholder"))}">
        <div class="plan-form__date-time"><div><label for="plan-date">${t("plan.date")}</label><input id="plan-date" name="date" data-plan-field="date" type="date" required value="${escapeHtml(draft.date)}"></div><div><label for="plan-time">${t("plan.time")}</label><input id="plan-time" name="time" data-plan-field="time" type="time" value="${escapeHtml(draft.time)}"></div></div>
        <label for="plan-notes">${t("plan.notes")}</label>
        <textarea id="plan-notes" name="notes" data-plan-field="notes" rows="4" maxlength="4000">${escapeHtml(draft.notes)}</textarea>
        <p class="prototype-note" id="plan-help">${t("plan.help")}</p>
        <div class="form-actions"><button class="solid-action" type="submit" aria-describedby="plan-help" ${disabled || !draft.title.trim() || !draft.date ? "disabled" : ""}>${t("plan.save")}</button><button class="quiet-action" type="button" data-action="keep-activity" ${!activitiesReadable || !draft.title.trim() || isActivityKept() ? "disabled" : ""}>${t(isActivityKept() ? "activity.kept" : "activity.keep")}</button></div>
      </form>
      ${renderSavedActivities()}${renderSavedPlans()}${renderBackup()}
    </section>${renderFooter()}
  `;
  appRoot.dataset.screen = "planner";
}

function render() {
  const active = document.activeElement;
  const planField = active?.dataset?.planField;
  const selectionStart = active?.selectionStart;
  const selectionEnd = active?.selectionEnd;
  document.documentElement.lang = state.locale;
  document.title = t("app.title");
  document.querySelector('meta[name="description"]').setAttribute("content", t("app.description"));
  switch (state.screen) {
    case "home": renderHomeScreen(); break;
    case "pile": renderPileScreen(); break;
    case "write": renderWriteScreen(); break;
    case "paths": renderPathsScreen(); break;
    case "fire": renderFireScreen(); break;
    case "planner": renderPlannerScreen(); break;
    default: throw new Error(`Unknown screen: ${state.screen}`);
  }
  renderedTimeContext = getTimeContext();
  window.history.replaceState({ screen: state.screen }, "", `#${state.screen}`);
  if (state.screen === "planner" && ["title", "date", "time", "notes"].includes(planField)) {
    const replacement = document.getElementById(active.id);
    if (replacement instanceof HTMLElement) {
      replacement.focus();
      if (typeof selectionStart === "number" && typeof selectionEnd === "number") {
        replacement.setSelectionRange(selectionStart, selectionEnd);
      }
    }
  }
}

appRoot.addEventListener("change", async (event) => {
  if (state.saving) return;
  const control = event.target;
  if (control instanceof HTMLInputElement && control.id === "backup-file") {
    await readBackup(control.files?.[0]);
  } else if (control instanceof HTMLSelectElement && control.id === "interface-language") {
    changeLocale(control.value);
  }
});

appRoot.addEventListener("click", async (event) => {
  if (state.saving || !(event.target instanceof Element)) return;
  const actionButton = event.target.closest("[data-action]");
  if (!(actionButton instanceof HTMLButtonElement) || actionButton.disabled) return;
  switch (actionButton.dataset.action) {
    case "navigate":
      statusRegion.textContent = "";
      if (mainScreens.includes(actionButton.dataset.screen)) navigate(actionButton.dataset.screen);
      break;
    case "next-landing":
      state.landingIndex = (state.landingIndex + 1) % landings.length;
      render();
      statusRegion.textContent = t("notice.another", { title: landings[state.landingIndex].title });
      focusTarget('[data-action="next-landing"]');
      break;
    case "keep-landing": {
      const landing = landings[state.landingIndex];
      const kept = await saveStones((items) => items.some((stone) => stone.sourceId === landing.id) ? items : [{
        id: crypto.randomUUID(), kind: "saved", sourceId: landing.id, text: landing.text, createdAt: new Date().toISOString(),
      }, ...items]);
      render();
      statusRegion.textContent = t(kept ? "notice.kept" : state.stonesWarning);
      focusTarget(kept ? '[data-action="next-landing"]' : '[data-action="keep-landing"]');
      break;
    }
    case "keep-draft": {
      if (!draftReadable || !state.draft.trim() || state.draft.length > 4000) break;
      const kept = await keepDraftCheckpoint();
      render();
      statusRegion.textContent = t(kept ? "notice.draftKept" : state.draftWarning);
      focusTarget("#stone-text");
      break;
    }
    case "remove-stone":
      state.removingStoneId = actionButton.dataset.stoneId;
      render();
      focusTarget('[data-action="cancel-removal"]');
      break;
    case "cancel-removal": {
      const id = state.removingStoneId;
      state.removingStoneId = null;
      render();
      const button = [...appRoot.querySelectorAll('[data-action="remove-stone"]')].find((element) => element.dataset.stoneId === id);
      if (button) button.focus();
      else focusTarget("#pile-heading");
      break;
    }
    case "confirm-removal": {
      const stone = state.stones.find((item) => item.id === state.removingStoneId);
      if (!stone) break;
      if (await saveStones((items) => items.filter((item) => item.id !== stone.id))) {
        state.removingStoneId = null;
        statusRegion.textContent = t("notice.removed");
      }
      render();
      focusTarget("#pile-heading");
      break;
    }
    case "export-stones": {
      const contents = state.stones.map((stone) => {
        const source = landings.find((landing) => landing.id === stone.sourceId);
        return `${stone.text}\n\n${source ? `${source.author} — ${source.title} (${t("home.excerpt")})\n${source.url}` : stone.kind === "saved" ? t("pile.gone") : t("export.ownWords")}\n${t("export.saved")}: ${stone.createdAt}`;
      }).join("\n\n---\n\n");
      const url = URL.createObjectURL(new Blob([`${t("export.title")}\n\n${contents}\n`], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `acta-diurna-${state.locale}-${domain.localDateKey(new Date())}.txt`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      statusRegion.textContent = t("notice.exported");
      break;
    }
    case "export-backup": {
      let backup;
      state.backupWarning = null;
      state.backupNotice = null;
      try {
        backup = createBackup();
      } catch {
        state.backupWarning = "backup.unreadable";
        render();
        statusRegion.textContent = t(state.backupWarning);
        focusTarget('[data-action="export-backup"]');
        break;
      }
      const url = URL.createObjectURL(new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: "application/json;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `acta-diurna-${domain.localDateKey(new Date())}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.backupNotice = { key: "backup.downloaded" };
      render();
      statusRegion.textContent = t("backup.downloaded");
      focusTarget('[data-action="export-backup"]');
      break;
    }
    case "restore-stones": await restoreWritingStones(); break;
    case "restore-checkpoint": await restoreWritingCheckpoint(); break;
    case "restore-plans": await restorePlans(); break;
    case "restore-activities": await restoreSavedActivities(); break;
    case "cancel-backup-import":
      state.backupImport = null;
      state.backupWarning = null;
      state.backupNotice = null;
      render();
      focusTarget("#backup-file");
      break;
    case "keep-activity": {
      if (!activitiesReadable) break;
      const candidate = { id: crypto.randomUUID(), title: state.planDraft.title, notes: state.planDraft.notes };
      if (!isValidSavedActivity(candidate)) {
        state.savedActivitiesWarning = "warning.activityInvalid";
        render();
        focusTarget("#plan-title");
        break;
      }
      let duplicate = false;
      const kept = await saveSavedActivities((current) => {
        if (current.some((activity) => activity.title === candidate.title && activity.notes === candidate.notes)) {
          duplicate = true;
          return current;
        }
        return [...current, candidate];
      });
      if (kept) {
        state.pendingUseActivity = null;
        state.removingActivity = null;
      }
      render();
      statusRegion.textContent = kept ? t(duplicate ? "notice.activityAlreadyKept" : "notice.activityKept", { title: candidate.title })
        : t(state.savedActivitiesWarning);
      focusTarget("#plan-title");
      break;
    }
    case "use-activity": {
      if (!activitiesReadable) break;
      const expected = state.savedActivities.find((activity) => activity.id === actionButton.dataset.activityId);
      if (!expected) break;
      state.removingActivity = null;
      statusRegion.textContent = "";
      const activity = readExpectedActivity(expected);
      if (!activity) {
        render();
        focusTarget("#activities-heading");
        break;
      }
      const draft = state.planDraft;
      if ((draft.title.length || draft.notes.length) && (draft.title !== activity.title || draft.notes !== activity.notes)) {
        state.pendingUseActivity = { ...activity };
        render();
        focusTarget('[data-action="cancel-use-activity"]');
      } else applySavedActivity(activity);
      break;
    }
    case "cancel-use-activity": {
      const id = state.pendingUseActivity?.id;
      state.pendingUseActivity = null;
      render();
      const button = [...appRoot.querySelectorAll('[data-action="use-activity"]')].find((element) => element.dataset.activityId === id);
      if (button) button.focus();
      else focusTarget("#activities-heading");
      break;
    }
    case "confirm-use-activity": {
      const expected = state.pendingUseActivity;
      if (!expected) break;
      const activity = readExpectedActivity(expected);
      if (activity) applySavedActivity(activity);
      else {
        render();
        focusTarget("#activities-heading");
      }
      break;
    }
    case "remove-activity": {
      if (!activitiesReadable) break;
      const activity = state.savedActivities.find((item) => item.id === actionButton.dataset.activityId);
      if (!activity) break;
      state.pendingUseActivity = null;
      state.removingActivity = { ...activity };
      statusRegion.textContent = "";
      render();
      focusTarget('[data-action="cancel-activity-removal"]');
      break;
    }
    case "cancel-activity-removal": {
      const id = state.removingActivity?.id;
      state.removingActivity = null;
      render();
      const button = [...appRoot.querySelectorAll('[data-action="remove-activity"]')].find((element) => element.dataset.activityId === id);
      if (button) button.focus();
      else focusTarget("#activities-heading");
      break;
    }
    case "confirm-activity-removal": {
      const expected = state.removingActivity;
      if (!expected) break;
      let missing = false;
      let changed = false;
      const removed = await saveSavedActivities((current) => {
        const activity = current.find((item) => item.id === expected.id);
        if (!activity) { missing = true; return current; }
        if (!sameSavedActivity(activity, expected)) {
          state.savedActivities = current;
          changed = true;
          throw new Error("activity-changed");
        }
        return current.filter((item) => item.id !== expected.id);
      });
      if (removed || changed) state.removingActivity = null;
      render();
      statusRegion.textContent = removed ? t(missing ? "notice.activityAlreadyRemoved" : "notice.activityRemoved")
        : t(state.savedActivitiesWarning);
      focusTarget(removed || changed ? "#activities-heading" : '[data-action="cancel-activity-removal"]');
      break;
    }
    case "retry-plan-migration": await migrateLegacyPlans(); break;
    case "remove-plan": {
      if (!plansReadable || legacyMigrationPending || state.plansMigrating) break;
      const plan = state.plans.find((item) => item.id === actionButton.dataset.planId);
      if (!plan) break;
      state.removingPlan = { ...plan };
      statusRegion.textContent = "";
      render();
      focusTarget('[data-action="cancel-plan-removal"]');
      break;
    }
    case "cancel-plan-removal": {
      const id = state.removingPlan?.id;
      state.removingPlan = null;
      render();
      const button = [...appRoot.querySelectorAll('[data-action="remove-plan"]')].find((element) => element.dataset.planId === id);
      if (button) button.focus();
      else focusTarget("#plans-heading");
      break;
    }
    case "confirm-plan-removal": {
      const expected = state.removingPlan;
      if (!expected) break;
      let missing = false;
      let changed = false;
      const saved = await savePlans((items) => {
        const current = items.find((plan) => plan.id === expected.id);
        if (!current) { missing = true; return items; }
        if (!samePlan(current, expected)) {
          state.plans = items;
          changed = true;
          throw new Error("plan-changed");
        }
        return items.filter((plan) => plan.id !== expected.id);
      });
      if (saved) {
        state.removingPlan = null;
        statusRegion.textContent = t(missing ? "notice.planAlreadyRemoved" : "notice.planRemoved");
      } else if (changed) state.removingPlan = null;
      render();
      focusTarget(saved || changed ? "#plans-heading" : '[data-action="cancel-plan-removal"]');
      break;
    }
    case "clear-fire":
      state.clearingFire = true;
      render();
      focusTarget('[data-action="cancel-fire-clear"]');
      break;
    case "cancel-fire-clear":
      state.clearingFire = false;
      render();
      focusTarget('[data-action="clear-fire"]');
      break;
    case "confirm-fire-clear":
      if (await clearFireLogs()) {
        state.clearingFire = false;
        statusRegion.textContent = t("notice.fireCleared");
      }
      render();
      focusTarget(state.clearingFire ? '[data-action="cancel-fire-clear"]' : "#fire-heading");
      break;
    default: throw new Error(`Unknown action: ${actionButton.dataset.action}`);
  }
});

appRoot.addEventListener("input", (event) => {
  const control = event.target;
  if ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) &&
    ["title", "date", "time", "notes"].includes(control.dataset.planField)) {
    state.planDraft[control.dataset.planField] = control.value;
    appRoot.querySelector('#plan-form button[type="submit"]').disabled =
      !state.planDraft.title.trim() || !state.planDraft.date || !plansReadable || legacyMigrationPending || state.plansMigrating;
    const keep = appRoot.querySelector('[data-action="keep-activity"]');
    const kept = isActivityKept();
    keep.disabled = !state.planDraft.title.trim() || !activitiesReadable || kept;
    keep.textContent = t(kept ? "activity.kept" : "activity.keep");
    return;
  }
  if (control instanceof HTMLTextAreaElement && control.id === "fire-log-text") {
    state.fireDraft = control.value;
    appRoot.querySelector('#fire-log-form button[type="submit"]').disabled = !state.fireDraft.trim() || !fireReadable;
    return;
  }
  if (control instanceof HTMLTextAreaElement && control.id === "stone-text") {
    state.draft = control.value;
    appRoot.querySelector('#stone-form button[type="submit"]').disabled = !state.draft.trim() || !stonesReadable;
    const checkpoint = appRoot.querySelector('[data-action="keep-draft"]');
    const kept = state.draft.trim() && !hasUncheckpointedDraft();
    checkpoint.disabled = !state.draft.trim() || !draftReadable || kept;
    checkpoint.textContent = t(kept ? "write.checkpointKept" : "write.checkpoint");
  }
});

appRoot.addEventListener("submit", async (event) => {
  if (!(event.target instanceof HTMLFormElement)) return;
  const form = event.target;
  if (!["plan-form", "stone-form", "fire-log-form"].includes(form.id)) return;
  event.preventDefault();
  if (state.saving) return;
  const data = new FormData(form);
  if (form.id === "plan-form") {
    state.planDraft = Object.fromEntries(["title", "date", "time", "notes"].map((field) => [field, String(data.get(field) ?? "")]));
    if (!plansReadable || legacyMigrationPending || state.plansMigrating) return;
    const plan = { id: crypto.randomUUID(), ...state.planDraft, time: state.planDraft.time || null };
    if (!isValidPlan(plan)) {
      state.storageWarning = "warning.planInvalid";
      render();
      focusTarget("#plan-title");
      return;
    }
    if (await savePlans((items) => [...items, plan])) {
      blankPlanDate = domain.localDateKey(new Date());
      state.planDraft = { title: "", date: blankPlanDate, time: "", notes: "" };
      state.pendingUseActivity = null;
      statusRegion.textContent = t("notice.planSaved", { title: plan.title });
    } else statusRegion.textContent = t(state.storageWarning);
    render();
    focusTarget("#plan-title");
    return;
  }
  const text = String(data.get("text") ?? "");
  if (!text.trim() || text.length > 4000) return;
  if (form.id === "stone-form") {
    if (!stonesReadable) return;
    state.draft = text;
    const checkpoint = state.draftCheckpoint;
    if (await saveStones((items) => [{ id: crypto.randomUUID(), kind: "own", sourceId: null, text, createdAt: new Date().toISOString() }, ...items])) {
      await clearDraftCheckpoint(checkpoint);
      state.draft = "";
      navigate("pile");
      statusRegion.textContent = t("notice.written");
    } else {
      render();
      focusTarget("#stone-text");
    }
    return;
  }
  if (!fireReadable) return;
  state.fireDraft = text;
  if (await saveFireLog(text)) {
    state.fireDraft = "";
    render();
    statusRegion.textContent = t("notice.fireLeft");
    focusTarget("#fire-heading");
  } else {
    render();
    focusTarget("#fire-log-text");
  }
});

window.addEventListener("beforeunload", (event) => {
  if (state.saving || hasUncheckpointedDraft() || hasUnsavedPlan()) {
    event.preventDefault();
    event.returnValue = "";
  }
});

function readRoute() {
  const screen = window.location.hash.slice(1);
  state.screen = mainScreens.includes(screen) ? screen : "home";
  if (state.screen !== "planner") {
    state.removingPlan = null;
    state.removingActivity = null;
    state.pendingUseActivity = null;
  }
  window.history.replaceState({ screen: state.screen }, "", `#${state.screen}`);
}

window.addEventListener("popstate", () => {
  statusRegion.textContent = "";
  readRoute();
  render();
  focusTarget("section h2");
});
window.addEventListener("storage", (event) => {
  if (event.storageArea === window.localStorage &&
    [null, PLANS_STORAGE_KEY, ACTIVITIES_STORAGE_KEY, LEGACY_PLANS_STORAGE_KEY, STONES_STORAGE_KEY, FIRE_STORAGE_KEY].includes(event.key)) refreshVisibleState();
});
window.addEventListener("focus", refreshVisibleState);
window.addEventListener("pageshow", refreshVisibleState);
document.addEventListener("visibilitychange", refreshVisibleState);
window.setInterval(refreshVisibleState, 30000);

readRoute();
render();
pruneCooledFireLogs();
if (legacyMigrationPending) migrateLegacyPlans();
