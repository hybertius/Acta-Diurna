import { trainingPlannerDomain as domain } from "./domain.js";
import { renderWeeklySummary } from "./weekly-summary.js";
import { locales, translate } from "./locale.js";

const STORAGE_KEY = "training-planner.scheduled-activities.v1";
const PREFERENCES_STORAGE_KEY = "training-planner.user-preferences.v1";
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
const planningScreens = ["times", "activities", "confirmation"];
const appRoot = document.querySelector("#app");
const statusRegion = document.querySelector("#app-status");
let startupStorageWarning = null;
let startupPreferencesWarning = null;
let startupStonesWarning = null;
let startupLocaleWarning = null;
let startupDraftWarning = null;
let startupFireWarning = null;
let initialDraftCheckpoint = null;
let stonesReadable = true;
let bookingsReadable = true;
let draftReadable = true;
let fireReadable = true;

if (
  !domain ||
  !(appRoot instanceof HTMLElement) ||
  !(statusRegion instanceof HTMLElement)
) {
  throw new Error("Required app elements or domain data are missing from the page.");
}

const { activityGroups } = domain;
const state = {
  locale: loadLocale(),
  localeWarning: startupLocaleWarning,
  saving: false,
  screen: "home",
  selectedTimeId: null,
  selectedActivityId: null,
  scheduledActivities: loadScheduledActivities(),
  energyLevel: null,
  userPreferences: loadUserPreferences(),
  preferencesPanelOpen: false,
  storageWarning: startupStorageWarning,
  preferencesWarning: startupPreferencesWarning,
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
  writingImport: null,
  backupReading: false,
  writingBackupWarning: null,
  writingBackupNotice: null,
  removingStoneId: null,
  removingBooking: null,
};
let renderedTimeContext = "";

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
  const preferences = appRoot.querySelector(".activity-context__preferences");
  if (preferences instanceof HTMLDetailsElement) state.preferencesPanelOpen = preferences.open;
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
      // Read and write under the same lock; a fresh read alone still races other tabs.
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
    // A quiet prune must not clear a flag an ordinary save still holds.
    if (!quiet) {
      state.saving = false;
      appRoot.inert = false;
      appRoot.removeAttribute("aria-busy");
    }
  }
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
    state.draftWarning = error.message === "storage-lock-unavailable"
      ? "warning.draftLock"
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

function createWritingBackup() {
  const stones = readStoredItems(STONES_STORAGE_KEY, isValidStoredStone, "id");
  const checkpoint = readStoredItems(DRAFT_STORAGE_KEY, isValidDraftCheckpoint, "id")[0] ?? null;
  const sourceIds = new Set(stones.map((stone) => stone.sourceId));
  return {
    format: "acta-diurna-writing",
    version: 1,
    exportedAt: new Date().toISOString(),
    stones: stones.map(normalizeWritingStone),
    checkpoint,
    sources: landings.filter((landing) => sourceIds.has(landing.id))
      .map(({ id, title, author, url }) => ({ id, title, author, url })),
  };
}

function parseWritingBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("backup-invalid");
  }
  if (
    backup?.format !== "acta-diurna-writing" || backup.version !== 1 ||
    typeof backup.exportedAt !== "string" || !Number.isFinite(Date.parse(backup.exportedAt)) ||
    !Array.isArray(backup.stones) || !backup.stones.every(isValidStoredStone) ||
    new Set(backup.stones.map((stone) => stone.id)).size !== backup.stones.length ||
    (backup.checkpoint !== null && !isValidDraftCheckpoint(backup.checkpoint)) ||
    !Array.isArray(backup.sources) || !backup.sources.every((source) => source &&
      ["id", "title", "author", "url"].every((field) => typeof source[field] === "string"))
  ) throw new Error("backup-invalid");
  return {
    stones: backup.stones.map(normalizeWritingStone),
    checkpoint: backup.checkpoint ? {
      id: "draft", text: backup.checkpoint.text, savedAt: backup.checkpoint.savedAt,
    } : null,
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

async function readWritingBackup(file) {
  if (!file || state.backupReading) return;
  state.backupReading = true;
  state.writingImport = null;
  state.writingBackupWarning = null;
  state.writingBackupNotice = null;
  render();
  try {
    state.writingImport = {
      fileName: file.name,
      backup: parseWritingBackup(await file.text()),
      stonesRestored: false,
      checkpointRestored: false,
    };
  } catch (error) {
    state.writingBackupWarning = error.message === "backup-invalid" ? "backup.invalid" : "backup.fileReadFailed";
  } finally {
    state.backupReading = false;
    if (state.screen === "pile") {
      render();
      focusTarget("#writing-backup-heading");
    }
  }
}

async function restoreWritingStones() {
  const preview = state.writingImport;
  if (!preview || preview.stonesRestored || !preview.backup.stones.length) return;
  state.writingBackupWarning = null;
  state.writingBackupNotice = null;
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
    state.writingBackupNotice = { key: count === 1 ? "backup.oneStoneRestored" : "backup.stonesRestored", values: { count } };
  } catch (error) {
    state.writingBackupWarning = error.message === "backup-stone-conflict" ? "backup.stoneConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.writingBackupWarning ? t(state.writingBackupWarning)
    : t(state.writingBackupNotice.key, state.writingBackupNotice.values);
  focusTarget("#writing-backup-heading");
}

async function restoreWritingCheckpoint() {
  const preview = state.writingImport;
  if (!preview?.backup.checkpoint || preview.checkpointRestored) return;
  state.writingBackupWarning = null;
  state.writingBackupNotice = null;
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
    state.writingBackupNotice = { key: preservedDraft ? "backup.checkpointRestoredWithDraft" : "backup.checkpointRestored" };
  } catch (error) {
    state.writingBackupWarning = error.message === "backup-draft-conflict" ? "backup.draftConflict"
      : error.message === "storage-lock-unavailable" ? "backup.lock"
        : error.message === "storage-read-unavailable" ? "backup.unreadable" : "backup.restoreFailed";
  }
  render();
  statusRegion.textContent = state.writingBackupWarning ? t(state.writingBackupWarning) : t(state.writingBackupNotice.key);
  focusTarget("#writing-backup-heading");
}

function isValidStoredStone(stone) {
  return stone && typeof stone.id === "string" &&
    typeof stone.text === "string" && stone.text.trim().length > 0 && stone.text.length <= 4000 &&
    typeof stone.createdAt === "string" && Number.isFinite(Date.parse(stone.createdAt)) &&
    ((stone.kind === "own" && stone.sourceId === null) ||
      (stone.kind === "saved" && landings.some((landing) => landing.id === stone.sourceId)));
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
    state.stonesWarning = error.message === "storage-lock-unavailable"
      ? "warning.stonesLock"
      : "warning.stonesSave";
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
    state.fireWarning = error.message === "storage-lock-unavailable"
      ? "warning.fireLock"
      : "warning.fireSave";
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
    state.fireWarning = error.message === "storage-lock-unavailable"
      ? "warning.fireLock"
      : "warning.fireSave";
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
  state.removingBooking = null;
  state.screen = screen;
  window.history[replace ? "replaceState" : "pushState"]({ screen }, "", `#${screen}`);
  render();
  focusTarget("section h2");
  window.scrollTo({ top: 0, behavior: "instant" });
}

function isValidStoredActivity(item) {
  return (
    item !== null &&
    typeof item === "object" &&
    typeof item.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
    domain.localDateKey(domain.dateFromKey(item.date)) === item.date &&
    typeof item.time === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.time) &&
    item.slotId === `${item.date}|${item.time}` &&
    domain.getActivity(item.activityId) !== null
  );
}

function loadScheduledActivities() {
  try {
    return readStoredItems(STORAGE_KEY, isValidStoredActivity, "slotId");
  } catch (error) {
    console.error("Unable to load saved activities.", error);
    bookingsReadable = false;
    startupStorageWarning = "warning.planRead";
    return [];
  }
}

function getDefaultUserPreferences() {
  return { location: null, equipment: null };
}

function isValidStoredPreferences(value) {
  if (value === null || typeof value !== "object") {
    return false;
  }

  const validLocation =
    value.location === null ||
    Object.prototype.hasOwnProperty.call(domain.locationLabels, value.location);
  const validEquipment =
    value.equipment === null ||
    (Array.isArray(value.equipment) &&
      value.equipment.every((item) =>
        Object.prototype.hasOwnProperty.call(domain.equipmentLabels, item),
      ) &&
      new Set(value.equipment).size === value.equipment.length);

  return (
    value.version === 1 &&
    validLocation &&
    validEquipment
  );
}

function loadUserPreferences() {
  try {
    const savedValue = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (savedValue === null) {
      return getDefaultUserPreferences();
    }

    const parsedValue = JSON.parse(savedValue);
    if (!isValidStoredPreferences(parsedValue)) {
      throw new Error("Saved user preferences have an unexpected format.");
    }

    return {
      location: parsedValue.location,
      equipment: parsedValue.equipment === null ? null : [...parsedValue.equipment],
    };
  } catch (error) {
    console.error("Unable to load saved user preferences.", error);
    startupPreferencesWarning = "warning.preferencesRead";
    return getDefaultUserPreferences();
  }
}

function saveUserPreferences(preferences) {
  try {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ version: 1, ...preferences }),
    );
    state.preferencesWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to save user preferences.", error);
    state.preferencesWarning = "warning.preferencesSave";
    return false;
  }
}

async function saveScheduledActivities(update) {
  try {
    state.scheduledActivities = await updateStoredItems(STORAGE_KEY, isValidStoredActivity, "slotId", update);
    bookingsReadable = true;
    state.storageWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to save the scheduled activity.", error);
    state.storageWarning = error.message === "slot-unavailable"
      ? "warning.slotUnavailable"
      : error.message === "plan-changed"
        ? "warning.planChanged"
        : error.message === "booking-changed"
          ? "warning.bookingChanged"
          : error.message === "storage-lock-unavailable"
            ? "warning.planLock"
            : "warning.planSave";
    return false;
  }
}

function getActivity(activityId) {
  return domain.getActivity(activityId);
}

function getTimeSlot(slotId) {
  return domain.createTimeSlots().find((slot) => slot.id === slotId) ?? null;
}

function resetBookingContext() {
  state.energyLevel = null;
  state.preferencesPanelOpen = false;
}

function getAvailableTimeSlots() {
  const bookedSlotIds = new Set(
    state.scheduledActivities.map((activity) => activity.slotId),
  );
  const available = domain.createTimeSlots().filter((slot) => !bookedSlotIds.has(slot.id));
  const selected = available.find((slot) => slot.id === state.selectedTimeId);
  const visible = available.slice(0, 5);
  return selected && !visible.includes(selected) ? [...visible.slice(0, 4), selected] : visible;
}

function invalidateSelectedTime() {
  state.selectedTimeId = null;
  state.selectedActivityId = null;
  resetBookingContext();
  state.storageWarning = "warning.slotUnavailable";
  statusRegion.textContent = t(state.storageWarning);
  if (planningScreens.includes(state.screen)) state.screen = "times";
}

function sameBooking(left, right) {
  return Boolean(left && right && left.slotId === right.slotId &&
    left.activityId === right.activityId && left.date === right.date && left.time === right.time);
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
    state.scheduledActivities = readStoredItems(STORAGE_KEY, isValidStoredActivity, "slotId");
    if (!bookingsReadable && state.storageWarning === "warning.planRead") state.storageWarning = null;
    bookingsReadable = true;
    if (state.removingBooking && !state.scheduledActivities.some((booking) => sameBooking(booking, state.removingBooking))) {
      state.removingBooking = null;
      state.storageWarning = "warning.bookingChanged";
    }
  } catch (error) {
    console.error("Unable to refresh scheduled activities.", error);
    bookingsReadable = false;
    state.removingBooking = null;
    state.storageWarning = "warning.planRead";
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

function getTimeContext() {
  return `${domain.localDateKey(new Date())}|${domain.createTimeSlots()[0].id}|${getUpcomingActivity()?.slotId ?? ""}`;
}

function refreshVisibleState() {
  if (state.saving || document.visibilityState !== "visible") return;
  const previous = JSON.stringify([state.stones, state.scheduledActivities, state.stonesWarning, state.storageWarning, state.fireLogs, state.fireWarning]);
  refreshStoredState();
  const current = JSON.stringify([state.stones, state.scheduledActivities, state.stonesWarning, state.storageWarning, state.fireLogs, state.fireWarning]);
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
  const preferences = appRoot.querySelector(".activity-context__preferences");
  if (preferences instanceof HTMLDetailsElement) state.preferencesPanelOpen = preferences.open;
  render();
  if (!active || active === document.body) return;
  const replacement = active.id ? document.getElementById(active.id) :
    [...appRoot.querySelectorAll("[data-action]")].find((element) =>
      Object.entries(active.dataset).every(([key, value]) => element.dataset[key] === value));
  if (replacement instanceof HTMLElement && !replacement.disabled) replacement.focus();
  else focusTarget("section h2");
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

function formatActivityDetails(activity) {
  return t("activity.details", { minutes: activity.durationMinutes, environment: t(activity.environment), equipment: t(activity.equipment) });
}

function getUpcomingActivity() {
  const now = new Date();
  return state.scheduledActivities
    .filter((scheduled) => new Date(`${scheduled.date}T${scheduled.time}:00`) > now)
    .sort((left, right) =>
      `${left.date}T${left.time}`.localeCompare(`${right.date}T${right.time}`),
    )[0] ?? null;
}

function renderHeader() {
  const current = planningScreens.includes(state.screen) ? "planner" : state.screen === "write" ? "pile" : state.screen;
  const links = ["home", "pile", "planner", "paths", "fire"];
  const back = { times: "planner", activities: "times", confirmation: "activities" }[state.screen];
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
    ${back ? `<div class="back-row"><button class="text-action" type="button" data-action="back" data-screen="${back}"><span aria-hidden="true">←</span> ${t(`back.${back}`)}</button></div>` : ""}
  `;
}

function renderStorageWarning() {
  return [state.storageWarning, state.preferencesWarning]
    .filter(Boolean)
    .map((warning) => `<p class="storage-warning" role="alert">${escapeHtml(t(warning))}</p>`)
    .join("");
}

function focusTarget(selector) {
  const target = appRoot.querySelector(selector);
  if (target instanceof HTMLElement) {
    target.focus();
  }
}

function renderCalendar() {
  const monday = domain.startOfWeek(new Date());
  const days = [0, 1, 2, 3, 4, 5, 6];

  return `
    <section class="week-calendar" aria-label="${t("week.heading")}">
      <h3>${t("week.heading")}</h3>
      <div class="week-calendar__days">
        ${days
          .map((index) => {
            const date = new Date(monday);
            date.setDate(monday.getDate() + index);
            const dateKey = domain.localDateKey(date);
            const label = formatWeekday(dateKey, { weekday: "short" });
            const fullDate = formatWeekday(dateKey, { weekday: "long", day: "numeric", month: "long" });
            const hasActivity = state.scheduledActivities.some(
              (scheduled) => scheduled.date === dateKey,
            );
            return `
              <div class="week-calendar__day" aria-label="${hasActivity ? t("week.dayLabel", { date: fullDate }) : fullDate}">
                <span class="week-calendar__label">${label}</span>
                <span class="week-calendar__date">${date.getDate()}</span>
                <span class="week-calendar__marker${hasActivity ? " is-active" : ""}" aria-hidden="true"></span>
              </div>
            `;
          })
          .join("")}
      </div>
      <p class="week-calendar__legend">
        <span class="week-calendar__marker is-active" aria-hidden="true"></span>
        <span>${t("week.planned")}</span>
      </p>
    </section>
  `;
}

function renderHomeScreen() {
  const landing = landings[state.landingIndex];
  const kept = state.stones.some((stone) => stone.sourceId === landing.id);
  const upcoming = getUpcomingActivity();
  const activity = upcoming ? getActivity(upcoming.activityId) : null;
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
          ${renderStonesWarning()}
          ${renderDraftWarning()}
        </article>
        <aside class="day-aside" aria-label="${escapeHtml(t("home.otherPaths"))}">
          <article class="day-plan">
            <p class="eyebrow">${escapeHtml(t("home.yourDay"))}</p>
            <h3>${activity ? escapeHtml(t(activity.name)) : escapeHtml(t("home.dayIsYours"))}</h3>
            <p>${activity ? `${escapeHtml(formatWeekday(upcoming.date, { weekday: "long", day: "numeric", month: "short" }))} · ${escapeHtml(formatTime(upcoming.time))}<br>${formatActivityDetails(activity)}` : escapeHtml(t("home.planningHint"))}</p>
            <button class="text-action" type="button" data-action="navigate" data-screen="planner">${escapeHtml(t("home.toPlanning"))} <span aria-hidden="true">→</span></button>
          </article>
          <article class="pile-invitation">
            ${renderCairnMark()}
            <div><h3>${escapeHtml(t("home.pileTitle"))}</h3><p>${escapeHtml(t("home.pileHint"))}</p>
              <button class="text-action" type="button" data-action="navigate" data-screen="pile">${escapeHtml(t("home.visitPile"))} <span aria-hidden="true">→</span></button>
            </div>
          </article>
        </aside>
      </div>
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "home";
}

function renderWritingBackup() {
  const preview = state.writingImport;
  return `
    <section class="writing-backup" aria-labelledby="writing-backup-heading">
      <h3 id="writing-backup-heading" tabindex="-1">${escapeHtml(t("backup.title"))}</h3>
      <p class="prototype-note" id="writing-backup-scope">${escapeHtml(t("backup.scope"))}</p>
      <div class="form-actions">
        <button class="quiet-action" type="button" data-action="export-writing" ${state.backupReading ? "disabled" : ""}>${escapeHtml(t("backup.download"))}</button>
        <label class="quiet-action backup-file-control" for="writing-backup-file">${escapeHtml(t("backup.choose"))}<input class="visually-hidden" id="writing-backup-file" type="file" accept=".json,application/json" aria-label="${escapeHtml(t("backup.choose"))}" aria-describedby="writing-backup-scope" ${state.backupReading ? "disabled" : ""}></label>
      </div>
      ${state.backupReading ? `<p class="prototype-note" role="status">${escapeHtml(t("backup.reading"))}</p>` : ""}
      ${state.writingBackupWarning ? `<p class="storage-warning" role="alert">${escapeHtml(t(state.writingBackupWarning))}</p>` : ""}
      ${state.writingBackupNotice ? `<p class="prototype-note" role="status">${escapeHtml(t(state.writingBackupNotice.key, state.writingBackupNotice.values))}</p>` : ""}
      ${preview ? `<div class="backup-preview" role="group" aria-label="${escapeHtml(t("backup.preview"))}">
        <p>${escapeHtml(t("backup.file", { name: preview.fileName }))}</p>
        <p>${escapeHtml(t(preview.backup.stones.length === 1 ? "backup.contentsOne" : "backup.contents", { count: preview.backup.stones.length, checkpoint: t(preview.backup.checkpoint ? "backup.hasCheckpoint" : "backup.noCheckpoint") }))}</p>
        <p>${escapeHtml(t("backup.rule"))}</p>
        <div class="form-actions">
          <button class="quiet-action" type="button" data-action="restore-writing-stones" ${preview.stonesRestored || !preview.backup.stones.length ? "disabled" : ""}>${escapeHtml(t(preview.stonesRestored ? "backup.stonesDone" : "backup.restoreStones"))}</button>
          <button class="quiet-action" type="button" data-action="restore-writing-draft" ${preview.checkpointRestored || !preview.backup.checkpoint ? "disabled" : ""}>${escapeHtml(t(preview.checkpointRestored ? "backup.draftDone" : "backup.restoreDraft"))}</button>
          <button class="text-action" type="button" data-action="cancel-writing-import">${escapeHtml(t("backup.cancel"))}</button>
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
      ${renderStonesWarning()}
      ${renderDraftWarning()}
      ${state.stones.length ? `<div class="stone-list">${state.stones.map((stone) => {
        const source = landings.find((landing) => landing.id === stone.sourceId);
        return `<article class="kept-stone">
          <p class="eyebrow">${stone.kind === "own" ? escapeHtml(t("pile.ownWords")) : `${escapeHtml(t("home.from"))} · ${escapeHtml(source.author)}`} <span class="stone-date">${escapeHtml(formatDate(new Date(stone.createdAt), { day: "numeric", month: "short", year: "numeric" }))}</span></p>
          <p class="stone-text" ${source ? 'lang="en"' : ""}>${escapeHtml(stone.text)}</p>
          <div class="stone-bottom">${source ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer" lang="en">${escapeHtml(source.title)} <span aria-hidden="true">↗</span></a>` : `<span class="muted">${escapeHtml(t("pile.privateNote"))}</span>`}
            ${state.removingStoneId !== stone.id ? `<button class="text-action remove-stone" type="button" data-action="remove-stone" data-stone-id="${escapeHtml(stone.id)}" aria-label="${escapeHtml(t('pile.removeLabel',{text:stone.text.slice(0,60)}))}">${escapeHtml(t("action.remove"))}</button>` : ""}
          </div>
          ${state.removingStoneId === stone.id ? `<div class="stone-removal" role="group" aria-label="${escapeHtml(t("pile.removeQuestion"))}"><p>${escapeHtml(t("pile.removePrompt"))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-removal">${escapeHtml(t("pile.keep"))}</button><button class="text-action" type="button" data-action="confirm-removal">${escapeHtml(t("pile.confirmRemove"))}</button></div></div>` : ""}
        </article>`;
      }).join("")}</div>` : `<div class="pile-empty">${renderCairnMark()}<h3>${escapeHtml(t("pile.emptyTitle"))}</h3><p>${escapeHtml(t("pile.emptyFirst"))}<br>${escapeHtml(t("pile.emptyLast"))}</p><button class="text-action" type="button" data-action="navigate" data-screen="home">${escapeHtml(t("back.home"))} <span aria-hidden="true">→</span></button></div>`}
      <div class="privacy-note"><p>${escapeHtml(t("pile.storageNote"))}</p>${state.stones.length ? `<button class="quiet-action" type="button" data-action="export-stones">${escapeHtml(t("action.export"))}</button>` : ""}</div>
      ${renderWritingBackup()}
    </section>
    ${renderFooter()}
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
        ${renderStonesWarning()}
        ${renderDraftWarning()}
        <div class="form-actions"><button class="quiet-action" type="button" data-action="keep-draft" aria-describedby="draft-help" ${!state.draft.trim() || !draftReadable || checkpointKept ? "disabled" : ""}>${escapeHtml(t(checkpointKept ? "write.checkpointKept" : "write.checkpoint"))}</button></div>
        <p class="prototype-note" id="draft-help">${escapeHtml(t("write.checkpointHelp"))}</p>
        ${state.draftCheckpoint ? `<p class="prototype-note">${escapeHtml(t("write.checkpointStatus", { date: formatDate(new Date(state.draftCheckpoint.savedAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }))}</p>` : ""}
        <div class="form-actions"><button class="solid-action" type="submit" ${!state.draft.trim() || !stonesReadable ? "disabled" : ""}>${escapeHtml(t("write.save"))}</button><button class="text-action" type="button" data-action="navigate" data-screen="home">${escapeHtml(t("back.home"))}</button></div>
      </form>
    </section>
    ${renderFooter()}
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
    </section>
    ${renderFooter()}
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
      <div class="fire-suggestions">
        <p class="eyebrow">${escapeHtml(t("fire.suggestionEyebrow"))}</p>
        <p>${escapeHtml(t("fire.suggestion1"))}</p>
        <p>${escapeHtml(t("fire.suggestion2"))}</p>
        <p>${escapeHtml(t("fire.suggestion3"))}</p>
      </div>
      <form id="fire-log-form" class="stone-form">
        <label for="fire-log-text">${escapeHtml(t("fire.label"))}</label>
        <textarea id="fire-log-text" name="text" maxlength="4000" rows="5" aria-describedby="fire-log-help" placeholder="${escapeHtml(t("fire.placeholder"))}">${escapeHtml(state.fireDraft)}</textarea>
        <p id="fire-log-help">${escapeHtml(t("fire.help"))}</p>
        <div class="form-actions"><button class="solid-action" type="submit" id="fire-log-submit" ${!state.fireDraft.trim() || !fireReadable ? "disabled" : ""}>${escapeHtml(t("fire.save"))}</button></div>
      </form>
      <div class="fire-logs">
        <h3 class="fire-logs__heading">${escapeHtml(t("fire.logsHeading"))}</h3>
        ${state.fireLogs.length ? state.fireLogs.map((log) => `<article class="fire-log">
            <p class="eyebrow"><span class="stone-date">${escapeHtml(formatDate(new Date(log.createdAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }))}</span></p>
            <p class="fire-log__text">${escapeHtml(log.text)}</p>
          </article>`).join("") : `<div class="pile-empty"><h3>${escapeHtml(t("fire.emptyTitle"))}</h3><p>${escapeHtml(t("fire.emptyBody"))}</p></div>`}
      </div>
      ${state.clearingFire && state.fireLogs.length ? `<div class="fire-removal" role="group" aria-label="${escapeHtml(t("fire.clearQuestion"))}"><p>${escapeHtml(t("fire.clearPrompt"))}</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-fire-clear">${escapeHtml(t("fire.keepLog"))}</button><button class="text-action" type="button" data-action="confirm-fire-clear">${escapeHtml(t("fire.confirmClear"))}</button></div></div>` : `<div class="privacy-note"><p>${escapeHtml(t("fire.storageNote"))}</p>${state.fireLogs.length ? `<button class="quiet-action" type="button" data-action="clear-fire">${escapeHtml(t("fire.clear"))}</button>` : ""}</div>`}
      <p class="prototype-note">${escapeHtml(t("fire.windowNote", { days: FIRE_WINDOW_DAYS }))}</p>
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "fire";
}

function renderSavedBooking(booking) {
  const activity = getActivity(booking.activityId);
  const description = {
    activity: t(activity.name),
    date: formatWeekday(booking.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    time: formatTime(booking.time),
  };
  const removing = sameBooking(booking, state.removingBooking);
  return `
    <li class="saved-booking">
      <div class="saved-booking__row">
        <div class="saved-booking__details">
          <h5 class="saved-booking__title">${escapeHtml(description.activity)}</h5>
          <p><time datetime="${booking.date}T${booking.time}">${escapeHtml(description.date)} · ${escapeHtml(description.time)}</time></p>
          <p>${escapeHtml(formatActivityDetails(activity))}</p>
        </div>
        ${removing ? "" : `<button class="text-action" type="button" data-action="remove-booking" data-booking-id="${escapeHtml(booking.slotId)}" aria-label="${escapeHtml(t("bookings.removeLabel", description))}">${t("action.remove")}</button>`}
      </div>
      ${removing ? `<div class="booking-removal" role="group" aria-label="${escapeHtml(t("bookings.removeLabel", description))}">
        <p>${escapeHtml(t("bookings.removePrompt", description))}</p>
        ${renderStorageWarning()}
        <div class="form-actions">
          <button class="quiet-action" type="button" data-action="cancel-booking-removal">${t("bookings.keep")}</button>
          <button class="text-action" type="button" data-action="confirm-booking-removal">${t("bookings.confirmRemove")}</button>
        </div>
      </div>` : ""}
    </li>
  `;
}

function renderSavedBookings() {
  const now = new Date();
  const bookings = [...state.scheduledActivities].sort((left, right) =>
    `${left.date}T${left.time}`.localeCompare(`${right.date}T${right.time}`));
  const upcoming = bookings.filter((booking) => new Date(`${booking.date}T${booking.time}:00`) > now);
  const earlier = bookings.filter((booking) => new Date(`${booking.date}T${booking.time}:00`) <= now).reverse();
  return `
    <section class="saved-plans" aria-labelledby="bookings-heading">
      <h3 id="bookings-heading" tabindex="-1">${t("bookings.heading")}</h3>
      ${!bookingsReadable ? `<p class="booking-empty">${t("bookings.unavailable")}</p>` : bookings.length ? [
        { key: "upcoming", items: upcoming },
        { key: "earlier", items: earlier },
      ].filter((group) => group.items.length).map((group) => `
        <div class="booking-group">
          <h4>${t(`bookings.${group.key}`)}</h4>
          ${group.key === "earlier" ? `<p class="booking-group__note">${t("bookings.earlierNote")}</p>` : ""}
          <ul class="booking-list">${group.items.map(renderSavedBooking).join("")}</ul>
        </div>
      `).join("") : `<p class="booking-empty">${t("bookings.empty")}</p>`}
    </section>
  `;
}

function renderPlannerScreen() {
  const upcoming = getUpcomingActivity();
  const activity = upcoming ? getActivity(upcoming.activityId) : null;
  const weeklyAwareness = domain.getWeeklyAwareness(state.scheduledActivities);
  const weeklyGuidance = {
    ...domain.getWeeklyGuidance(weeklyAwareness),
    message: t(weeklyAwareness.activitiesThisWeek === 1 ? "week.one" : "week.many", { count: weeklyAwareness.activitiesThisWeek }),
  };
  const weeklyPresentation = { ...weeklyAwareness, label: t(`week.${weeklyAwareness.label}`) };
  const upcomingTitle = upcoming && activity
    ? `${formatWeekday(upcoming.date, { weekday: "long", day: "numeric", month: "short" })} ${formatTime(upcoming.time)} · ${t(activity.name)}`
    : t("planner.empty");
  const upcomingDetails = upcoming && activity
    ? formatActivityDetails(activity)
    : t("planner.emptyHint");

  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="planner-screen" aria-labelledby="planner-heading">
      <p class="eyebrow">${t("planner.eyebrow")}</p>
      <h2 id="planner-heading" tabindex="-1">${t("planner.title")}</h2>
      <p class="intro-copy">${t("planner.intro")}</p>
      <p class="prototype-note">${t("planner.sampleNote")}</p>
      ${renderCalendar()}
      <article class="upcoming-card">
        <img class="upcoming-card__icon" src="../assets/activity-home.svg" alt="">
        <div class="upcoming-card__content">
          <p class="upcoming-card__eyebrow">${t("planner.upcoming")}</p>
          <p class="upcoming-card__title">${upcomingTitle}</p>
          <p class="upcoming-card__details">${upcomingDetails}</p>
        </div>
      </article>
      ${renderWeeklySummary(weeklyPresentation, weeklyGuidance, t("week.heading"))}
      ${state.removingBooking ? "" : renderStorageWarning()}
      <button class="primary-action" type="button" data-action="show-times">${t("planner.showTimes")}</button>
      ${renderSavedBookings()}
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "planner";
}

function renderTimeSlot(slot, selectedTimeId) {
  const selected = slot.id === selectedTimeId;
  const dayLabel = formatWeekday(slot.date, { weekday: "long", day: "numeric", month: "short" });
  return `
    <li>
      <button
        class="time-slot-card"
        type="button"
        data-action="select-time"
        data-time-id="${slot.id}"
        aria-pressed="${selected}"
        aria-label="${t("times.slotLabel", { date: dayLabel, time: formatTime(slot.time), minutes: slot.durationMinutes })}"
      >
        <img class="time-slot-card__icon" src="../assets/activity-time.svg" alt="">
        <span class="time-slot-card__content">
          <span>${dayLabel}</span>
          <span>${formatTime(slot.time)}</span>
        </span>
        <span class="selection-indicator${selected ? " is-selected" : ""}" aria-hidden="true">
          <img src="../assets/selection-time.svg" alt="">
        </span>
      </button>
    </li>
  `;
}

function renderTimeScreen() {
  const availableSlots = getAvailableTimeSlots();
  const hasSelection = getTimeSlot(state.selectedTimeId) !== null;

  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="time-screen" aria-labelledby="time-heading" data-node-id="197:387">
      <h2 class="screen-title-pill" id="time-heading" tabindex="-1">${t(availableSlots.length > 0 ? "times.title" : "times.emptyTitle")}</h2>
      ${availableSlots.length > 0 ? `<p class="time-screen__hint">${t("times.hint")}</p>` : ""}
      ${renderStorageWarning()}
      ${
        availableSlots.length > 0
          ? `
            <ul class="time-slot-list">
              ${availableSlots.map((slot) => renderTimeSlot(slot, state.selectedTimeId)).join("")}
            </ul>
            <button class="primary-action" type="button" data-action="confirm-time" ${hasSelection ? "" : "disabled"}>
              ${t("action.continue")}
            </button>
          `
          : `
            <div class="empty-state">
              <img class="empty-state__illustration" src="../assets/empty-state-sloth.png" alt="">
              <p class="empty-message">${t("times.full")}</p>
            </div>
            <button class="primary-action" type="button" data-action="reset-plan">${t("times.reset")}</button>
          `
      }
    </section>
  `;
  appRoot.dataset.screen = "times";
}

function renderContextCapture() {
  const { location, equipment } = state.userPreferences;
  const equipmentOptions = Object.entries(domain.equipmentLabels);
  const noEquipmentSelected = equipment !== null && equipment.length === 0;

  return `
    <section class="activity-context" aria-label="${escapeHtml(t("context.label"))}">
      <fieldset class="activity-context__energy">
        <legend>${t("context.energyQuestion")} <span>${t("context.optional")}</span></legend>
        <div class="activity-context__choices">
          ${Object.entries(domain.energyLabels)
            .map(
              ([value, label]) => `
                <label class="activity-context__choice" for="context-energy-${value}">
                  <input
                    id="context-energy-${value}"
                    type="radio"
                    name="booking-energy"
                    value="${value}"
                    data-context-field="energy"
                    ${state.energyLevel === value ? "checked" : ""}
                  >
                  <span>${t(label)}</span>
                </label>
              `,
            )
            .join("")}
        </div>
      </fieldset>
      <details class="activity-context__preferences" ${state.preferencesPanelOpen ? "open" : ""}>
        <summary>${t("context.preferences")}</summary>
        <p class="activity-context__help">${t("context.preferencesHint")}</p>
        <label class="activity-context__label" for="context-location">${t("context.location")}</label>
        <select id="context-location" data-context-field="location">
          <option value="" ${location === null ? "selected" : ""}>${t("context.noPreference")}</option>
          ${Object.entries(domain.locationLabels)
            .map(
              ([value, label]) =>
                `<option value="${value}" ${location === value ? "selected" : ""}>${t(label)}</option>`,
            )
            .join("")}
        </select>
        <fieldset class="activity-context__equipment">
          <legend>${t("context.equipment")}</legend>
          <p class="activity-context__help">${t("context.equipmentHint")}</p>
          <div class="activity-context__choices">
            ${equipmentOptions
              .map(
                ([value, label]) => `
                  <label class="activity-context__choice" for="context-equipment-${value}">
                    <input
                      id="context-equipment-${value}"
                      type="checkbox"
                      value="${value}"
                      data-context-field="equipment"
                      ${equipment?.includes(value) ? "checked" : ""}
                    >
                    <span>${t(label)}</span>
                  </label>
                `,
              )
              .join("")}
            <label class="activity-context__choice" for="context-equipment-none">
              <input
                id="context-equipment-none"
                type="checkbox"
                value="none"
                data-context-field="equipment"
                ${noEquipmentSelected ? "checked" : ""}
              >
              <span>${t("equipment.none")}</span>
            </label>
          </div>
        </fieldset>
      </details>
      <p class="activity-context__note">${t("context.note")}</p>
    </section>
  `;
}

function getMatchExplanations(recommendation, selectedTime) {
  const { activity, matchFactors } = recommendation;
  const energyPreference = state.energyLevel;
  const locationPreference = state.userPreferences.location;
  const equipmentPreference = state.userPreferences.equipment;
  const translateOptionalLabel = (key) => (key ? t(key) : "");
  const activityEnergy = translateOptionalLabel(domain.energyLabels[activity.energyLevel]);
  const selectedEnergy = translateOptionalLabel(domain.energyLabels[energyPreference]);
  const activityLocation = translateOptionalLabel(domain.locationLabels[activity.location]);
  const selectedLocation = translateOptionalLabel(domain.locationLabels[locationPreference]);
  const equipmentLabel = translateOptionalLabel(domain.equipmentLabels[activity.requiredEquipment]);
  const energyDetail =
    matchFactors.energy === "match"
      ? t("match.energyMatch", { activity: activityEnergy })
      : matchFactors.energy === "mismatch"
        ? t("match.energyMismatch", { activity: activityEnergy, selected: selectedEnergy })
        : energyPreference === null
          ? activity.energyLevel === null
            ? t("match.energyNeither")
            : t("match.energyNotChosen", { activity: activityEnergy })
          : t("match.energyNotLabelled");
  const locationDetail =
    matchFactors.location === "match"
      ? t("match.locationMatch", { selected: selectedLocation })
      : matchFactors.location === "mismatch"
        ? t("match.locationMismatch", { activity: activityLocation, selected: selectedLocation })
        : locationPreference === null
          ? activity.location === null
            ? t("match.locationNeither")
            : t("match.locationNotChosen", { activity: activityLocation })
          : t("match.locationNotLabelled");
  const equipmentDetail =
    activity.requiredEquipment === null
      ? t("equipment.notNeeded")
      : matchFactors.equipment === "match"
        ? t("match.equipmentMatch", { equipment: equipmentLabel })
        : matchFactors.equipment === "mismatch"
          ? equipmentPreference.length === 0
            ? t("match.equipmentNone", { equipment: equipmentLabel })
            : t("match.equipmentMissing", { equipment: equipmentLabel })
          : t("match.equipmentUnknown", { equipment: equipmentLabel });

  return [
    {
      label: t("match.time"),
      status: matchFactors.time,
      detail: t("match.timeDetail", {
        minutes: activity.durationMinutes,
        available: selectedTime.durationMinutes,
      }),
    },
    {
      label: t("match.energy"),
      status: matchFactors.energy,
      detail: energyDetail,
    },
    {
      label: t("match.location"),
      status: matchFactors.location,
      detail: locationDetail,
    },
    {
      label: t("match.equipment"),
      status: matchFactors.equipment,
      detail: equipmentDetail,
    },
  ].map((factor) => {
    const status = ["match", "mismatch", "unknown"].includes(factor.status)
      ? factor.status
      : "unknown";
    return { ...factor, statusLabel: t(`match.${status}`) };
  });
}

function renderActivityCard(activity, recommendation, selectedTime) {
  const selected = activity.id === state.selectedActivityId;
  const recommended = recommendation?.activity.id === activity.id;
  const matchExplanations = recommended
    ? getMatchExplanations(recommendation, selectedTime)
    : [];
  const ariaLabel = [
    t(activity.name),
    t("activity.minutes", { minutes: activity.durationMinutes }),
    t(activity.environment),
    t(activity.description),
    recommended
      ? t("activity.suggestedLabel", {
          details: matchExplanations
            .map(({ label, statusLabel, detail }) => `${label}: ${statusLabel}. ${detail}`)
            .join(" "),
        })
      : activity.equipmentReason ? t(activity.equipmentReason) : "",
  ].filter(Boolean).join(", ");

  return `
    <li>
      <button
        class="activity-option-card"
        type="button"
        data-action="select-activity"
        data-activity-id="${activity.id}"
        aria-pressed="${selected}"
        aria-label="${escapeHtml(ariaLabel)}"
      >
        <img
          class="activity-option-card__icon${recommended ? " activity-option-card__icon--recommended" : ""}"
          src="${activity.icon}"
          alt=""
        >
        <span class="activity-option-card__content">
          <span class="activity-option-card__title">${t(activity.name)}</span>
          <span class="activity-option-card__description">${t("activity.shortDetails", { minutes: activity.durationMinutes, environment: t(activity.environment) })}</span>
          <span class="activity-option-card__personality">${t(activity.description)}</span>
          ${
            recommended
              ? `
                <span class="activity-option-card__recommendation">${t("activity.suggested")}</span>
                <span class="activity-option-card__why">
                  <span class="activity-option-card__why-title">${t("activity.why")}</span>
                  <span class="activity-match-factors">
                    ${matchExplanations
                      .map(
                        ({ label, status, statusLabel, detail }) => `
                          <span class="activity-match-factor" data-status="${status}">
                            <span class="activity-match-factor__label">${label}</span>
                            <span class="activity-match-factor__status">${statusLabel}</span>
                            <span class="activity-match-factor__detail">${detail}</span>
                          </span>
                        `,
                      )
                      .join("")}
                  </span>
                </span>
              `
              : ""
          }
        </span>
        <span class="selection-indicator${selected ? " is-selected" : ""}" aria-hidden="true">
          <img src="../assets/selection-activity.svg" alt="">
        </span>
      </button>
    </li>
  `;
}

function renderActivityScreen() {
  const selectedTime = getTimeSlot(state.selectedTimeId);
  if (!selectedTime) {
    state.screen = "times";
    renderTimeScreen();
    return;
  }

  const recommendations = domain.getRecommendations(selectedTime, {
    energy: state.energyLevel,
    location: state.userPreferences.location,
    equipment: state.userPreferences.equipment,
  });
  const recommendationRanks = new Map(
    recommendations.map(({ activity }, index) => [activity.id, index]),
  );
  const recommendation = recommendations[0] ?? null;
  const hasSelection = getActivity(state.selectedActivityId) !== null;

  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="activity-screen" aria-labelledby="activity-heading" data-node-id="139:156">
      <h2 class="screen-title-pill" id="activity-heading" tabindex="-1">${t("activity.title")}</h2>
      <p class="activity-screen__hint">${t("activity.hint", { minutes: selectedTime.durationMinutes })}</p>
      ${renderStorageWarning()}
      ${renderContextCapture()}
      <div class="activity-groups">
        ${activityGroups
          .map(
            (group) => `
              <section class="activity-group" aria-labelledby="group-${group.activities[0].id}">
                <h3 id="group-${group.activities[0].id}">${t(group.name)}</h3>
                <ul class="activity-option-list">
                  ${group.activities
                    .map((activity, originalIndex) => ({
                      activity,
                      rank: recommendationRanks.get(activity.id),
                      originalIndex,
                    }))
                    .sort((left, right) => {
                      if (left.rank === undefined) {
                        return right.rank === undefined
                          ? left.originalIndex - right.originalIndex
                          : 1;
                      }
                      if (right.rank === undefined) {
                        return -1;
                      }
                      return left.rank - right.rank;
                    })
                    .map(({ activity }) =>
                      renderActivityCard(activity, recommendation, selectedTime),
                    )
                    .join("")}
                </ul>
              </section>
            `,
          )
          .join("")}
      </div>
      <button class="primary-action" type="button" data-action="confirm-activity" ${hasSelection ? "" : "disabled"}>
        ${t("action.continue")}
      </button>
    </section>
  `;
  appRoot.dataset.screen = "activities";
}

function renderConfirmationScreen() {
  const timeSlot = getTimeSlot(state.selectedTimeId);
  const activity = getActivity(state.selectedActivityId);
  if (!timeSlot || !activity) {
    state.screen = "activities";
    renderActivityScreen();
    return;
  }

  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="confirmation-screen" aria-labelledby="confirmation-heading" data-node-id="164:165">
      <h2 class="confirmation-screen__heading" id="confirmation-heading" tabindex="-1">${t("review.title")}</h2>
      ${renderStorageWarning()}
      <article class="confirmed-activity">
        <img class="confirmed-activity__icon" src="../assets/activity-confirmed.svg" alt="">
        <div class="confirmed-activity__content">
          <p class="confirmed-activity__title">${t(activity.name)}</p>
          <p class="confirmed-activity__time">${formatWeekday(timeSlot.date, { weekday: "long", day: "numeric", month: "short" })} ${formatTime(timeSlot.time)}</p>
          <p class="confirmed-activity__details">${formatActivityDetails(activity)}</p>
        </div>
      </article>
      <p class="confirmation-screen__note">${t("review.note")}</p>
      <button class="primary-action" type="button" data-action="confirm-booking">${t("review.save")}</button>
    </section>
  `;
  appRoot.dataset.screen = "confirmation";
}

function render() {
  document.documentElement.lang = state.locale;
  document.title = t("app.title");
  document.querySelector('meta[name="description"]').setAttribute("content", t("app.description"));
  if (state.selectedTimeId && (!getTimeSlot(state.selectedTimeId) || state.scheduledActivities.some((item) => item.slotId === state.selectedTimeId))) {
    invalidateSelectedTime();
  }
  switch (state.screen) {
    case "home":
      renderHomeScreen();
      break;
    case "pile":
      renderPileScreen();
      break;
    case "write":
      renderWriteScreen();
      break;
    case "paths":
      renderPathsScreen();
      break;
    case "fire":
      renderFireScreen();
      break;
    case "planner":
      renderPlannerScreen();
      break;
    case "times":
      renderTimeScreen();
      break;
    case "activities":
      renderActivityScreen();
      break;
    case "confirmation":
      renderConfirmationScreen();
      break;
    default:
      throw new Error(`Unknown screen: ${state.screen}`);
  }
  renderedTimeContext = getTimeContext();
  window.history.replaceState({ screen: state.screen }, "", `#${state.screen}`);
}

appRoot.addEventListener("change", async (event) => {
  const control = event.target;
  if (state.saving) return;
  if (control instanceof HTMLInputElement && control.id === "writing-backup-file") {
    await readWritingBackup(control.files?.[0]);
    return;
  }
  if (control instanceof HTMLSelectElement && control.id === "interface-language") {
    changeLocale(control.value);
    return;
  }
  if (
    state.screen !== "activities" ||
    (!(control instanceof HTMLInputElement) &&
      !(control instanceof HTMLSelectElement)) ||
    !control.dataset.contextField
  ) {
    return;
  }

  if (!control.id) {
    throw new Error("Context controls must have an id to preserve keyboard focus.");
  }

  const preferencesPanel = appRoot.querySelector(".activity-context__preferences");
  state.preferencesPanelOpen =
    preferencesPanel instanceof HTMLDetailsElement && preferencesPanel.open;

  if (control.dataset.contextField === "energy") {
    const energy = control.value;
    if (!Object.prototype.hasOwnProperty.call(domain.energyLabels, energy)) {
      return;
    }

    state.energyLevel = energy;
    statusRegion.textContent = t("notice.energy", { energy: t(domain.energyLabels[energy]) });
    renderActivityScreen();
    focusTarget(`#${control.id}`);
    return;
  }

  const previousPreferences = state.userPreferences;
  const updatedPreferences = { ...previousPreferences };

  if (control.dataset.contextField === "location") {
    const location = control.value || null;
    if (
      location !== null &&
      !Object.prototype.hasOwnProperty.call(domain.locationLabels, location)
    ) {
      return;
    }
    updatedPreferences.location = location;
  } else if (control.dataset.contextField === "equipment") {
    const noEquipmentControl = appRoot.querySelector("#context-equipment-none");
    if (!(noEquipmentControl instanceof HTMLInputElement)) {
      throw new Error("The no-equipment preference control is missing.");
    }

    if (control.value === "none" && control.checked) {
      appRoot
        .querySelectorAll('input[data-context-field="equipment"]:not(#context-equipment-none)')
        .forEach((input) => {
          if (input instanceof HTMLInputElement) {
            input.checked = false;
          }
        });
    } else if (control.value !== "none" && control.checked) {
      noEquipmentControl.checked = false;
    }

    const selectedEquipment = [
      ...appRoot.querySelectorAll('input[data-context-field="equipment"]:checked'),
    ]
      .filter((input) => input instanceof HTMLInputElement && input.value !== "none")
      .map((input) => input.value);

    updatedPreferences.equipment = noEquipmentControl.checked
      ? []
      : selectedEquipment.length > 0
        ? selectedEquipment
        : null;
  } else {
    return;
  }

  state.userPreferences = updatedPreferences;
  if (!saveUserPreferences(updatedPreferences)) {
    state.userPreferences = previousPreferences;
    statusRegion.textContent = t("notice.preferencesFailed");
  } else {
    statusRegion.textContent = t("notice.preferencesSaved");
  }

  renderActivityScreen();
  focusTarget(`#${control.id}`);
});

appRoot.addEventListener("click", async (event) => {
  if (state.saving || !(event.target instanceof Element)) {
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!(actionButton instanceof HTMLButtonElement) || actionButton.disabled) {
    return;
  }

  switch (actionButton.dataset.action) {
    case "navigate":
      statusRegion.textContent = "";
      if (mainScreens.includes(actionButton.dataset.screen)) navigate(actionButton.dataset.screen);
      break;
    case "back":
      statusRegion.textContent = "";
      if (["planner", "times", "activities"].includes(actionButton.dataset.screen)) navigate(actionButton.dataset.screen);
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
        id: crypto.randomUUID(), kind: "saved", sourceId: landing.id,
        text: landing.text, createdAt: new Date().toISOString(),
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
      [...appRoot.querySelectorAll('[data-action="remove-stone"]')].find((button) => button.dataset.stoneId === id).focus();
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
        return `${stone.text}\n\n${source ? `${source.author} — ${source.title} (${t("home.excerpt")})\n${source.url}` : t("export.ownWords")}\n${t("export.saved")}: ${stone.createdAt}`;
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
    case "export-writing": {
      let backup;
      state.writingBackupWarning = null;
      state.writingBackupNotice = null;
      try {
        backup = createWritingBackup();
      } catch {
        state.writingBackupWarning = "backup.unreadable";
        render();
        statusRegion.textContent = t(state.writingBackupWarning);
        focusTarget('[data-action="export-writing"]');
        break;
      }
      const url = URL.createObjectURL(new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: "application/json;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `acta-diurna-writing-${domain.localDateKey(new Date())}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.writingBackupNotice = { key: "backup.downloaded" };
      render();
      statusRegion.textContent = t("backup.downloaded");
      focusTarget('[data-action="export-writing"]');
      break;
    }
    case "restore-writing-stones":
      await restoreWritingStones();
      break;
    case "restore-writing-draft":
      await restoreWritingCheckpoint();
      break;
    case "cancel-writing-import":
      state.writingImport = null;
      state.writingBackupWarning = null;
      state.writingBackupNotice = null;
      render();
      focusTarget("#writing-backup-file");
      break;
    case "show-times":
      resetBookingContext();
      state.selectedTimeId = null;
      state.selectedActivityId = null;
      statusRegion.textContent = t(getAvailableTimeSlots().length > 0 ? "times.hint" : "times.full");
      navigate("times");
      break;
    case "select-time": {
      const slot = getTimeSlot(actionButton.dataset.timeId);
      if (!slot || !getAvailableTimeSlots().some((available) => available.id === slot.id)) {
        return;
      }
      if (state.selectedTimeId !== slot.id) {
        state.selectedActivityId = null;
        resetBookingContext();
      }
      state.selectedTimeId = slot.id;
      statusRegion.textContent = t("notice.timeSelected", { date: formatWeekday(slot.date, { weekday: "long", day: "numeric", month: "short" }), time: formatTime(slot.time) });
      render();
      focusTarget('.time-slot-card[aria-pressed="true"]');
      break;
    }
    case "confirm-time":
      refreshStoredState();
      if (!getTimeSlot(state.selectedTimeId) || state.scheduledActivities.some((item) => item.slotId === state.selectedTimeId)) {
        invalidateSelectedTime();
        navigate("times");
        return;
      }
      statusRegion.textContent = t("notice.chooseActivity");
      navigate("activities");
      break;
    case "select-activity": {
      const activity = getActivity(actionButton.dataset.activityId);
      if (!activity) {
        return;
      }
      state.selectedActivityId = activity.id;
      statusRegion.textContent = t("notice.activitySelected", { activity: t(activity.name) });
      render();
      focusTarget('.activity-option-card[aria-pressed="true"]');
      break;
    }
    case "confirm-activity":
      if (!getActivity(state.selectedActivityId)) {
        return;
      }
      statusRegion.textContent = t("notice.review");
      navigate("confirmation");
      break;
    case "confirm-booking": {
      const slot = getTimeSlot(state.selectedTimeId);
      const activity = getActivity(state.selectedActivityId);
      if (!slot || !activity) {
        invalidateSelectedTime();
        navigate("times");
        return;
      }

      let unavailable = false;
      const saved = await saveScheduledActivities((items) => {
        if (new Date(`${slot.date}T${slot.time}:00`) <= new Date() || items.some((item) => item.slotId === slot.id)) {
          state.scheduledActivities = items;
          unavailable = true;
          throw new Error("slot-unavailable");
        }
        return [...items, { slotId: slot.id, date: slot.date, time: slot.time, activityId: activity.id }];
      });
      if (!saved) {
        if (unavailable) {
          invalidateSelectedTime();
          navigate("times");
        } else {
          render();
          focusTarget('[data-action="confirm-booking"]');
        }
        return;
      }

      state.selectedTimeId = null;
      state.selectedActivityId = null;
      resetBookingContext();
      statusRegion.textContent = t("notice.booked", { activity: t(activity.name), date: formatWeekday(slot.date, { weekday: "long", day: "numeric", month: "short" }), time: formatTime(slot.time) });
      navigate("planner");
      break;
    }
    case "remove-booking": {
      const booking = state.scheduledActivities.find((item) => item.slotId === actionButton.dataset.bookingId);
      if (!booking) break;
      state.removingBooking = { ...booking };
      statusRegion.textContent = "";
      render();
      focusTarget('[data-action="cancel-booking-removal"]');
      break;
    }
    case "cancel-booking-removal": {
      const slotId = state.removingBooking?.slotId;
      state.removingBooking = null;
      render();
      const button = [...appRoot.querySelectorAll('[data-action="remove-booking"]')].find((element) => element.dataset.bookingId === slotId);
      if (button) button.focus();
      else focusTarget("#bookings-heading");
      break;
    }
    case "confirm-booking-removal": {
      const expected = state.removingBooking;
      if (!expected) break;
      let missing = false;
      let changed = false;
      const saved = await saveScheduledActivities((items) => {
        const current = items.find((booking) => booking.slotId === expected.slotId);
        if (!current) {
          missing = true;
          return items;
        }
        if (!sameBooking(current, expected)) {
          state.scheduledActivities = items;
          changed = true;
          throw new Error("booking-changed");
        }
        return items.filter((booking) => booking.slotId !== expected.slotId);
      });
      if (saved) {
        state.removingBooking = null;
        statusRegion.textContent = t(missing ? "notice.bookingAlreadyRemoved" : "notice.bookingRemoved");
      } else if (changed) {
        state.removingBooking = null;
      }
      render();
      focusTarget(saved || changed ? "#bookings-heading" : '[data-action="cancel-booking-removal"]');
      break;
    }
    case "reset-plan": {
      const confirmedPlan = JSON.stringify(state.scheduledActivities);
      if (!window.confirm(t("times.resetPrompt"))) {
        break;
      }
      if (!await saveScheduledActivities((items) => {
        if (JSON.stringify(items) !== confirmedPlan) {
          state.scheduledActivities = items;
          throw new Error("plan-changed");
        }
        return [];
      })) {
        render();
        focusTarget("#time-heading");
        break;
      }
      state.selectedTimeId = null;
      state.selectedActivityId = null;
      resetBookingContext();
      state.screen = "times";
      statusRegion.textContent = t("notice.reset");
      render();
      focusTarget("#time-heading");
      break;
    }
    case "clear-fire":
      state.clearingFire = true;
      render();
      focusTarget('[data-action="cancel-fire-clear"]');
      break;
    case "cancel-fire-clear": {
      state.clearingFire = false;
      render();
      focusTarget('[data-action="clear-fire"]');
      break;
    }
    case "confirm-fire-clear": {
      if (await clearFireLogs()) {
        state.clearingFire = false;
        statusRegion.textContent = t("notice.fireCleared");
      }
      render();
      focusTarget(state.clearingFire ? '[data-action="cancel-fire-clear"]' : "#fire-heading");
      break;
    }
    default:
      throw new Error(`Unknown action: ${actionButton.dataset.action}`);
  }
});

appRoot.addEventListener("input", (event) => {
  if (event.target instanceof HTMLTextAreaElement && event.target.id === "fire-log-text") {
    state.fireDraft = event.target.value;
    appRoot.querySelector('#fire-log-form button[type="submit"]').disabled = !state.fireDraft.trim() || !fireReadable;
    return;
  }
  if (event.target instanceof HTMLTextAreaElement && event.target.id === "stone-text") {
    state.draft = event.target.value;
    appRoot.querySelector('#stone-form button[type="submit"]').disabled = !state.draft.trim() || !stonesReadable;
    const checkpoint = appRoot.querySelector('[data-action="keep-draft"]');
    const kept = state.draft.trim() && !hasUncheckpointedDraft();
    checkpoint.disabled = !state.draft.trim() || !draftReadable || kept;
    checkpoint.textContent = t(kept ? "write.checkpointKept" : "write.checkpoint");
  }
});

appRoot.addEventListener("submit", async (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== "stone-form") return;
  event.preventDefault();
  const text = String(new FormData(event.target).get("text") ?? "");
  if (state.saving || !text.trim() || text.length > 4000 || !stonesReadable) return;
  state.draft = text;
  const checkpoint = state.draftCheckpoint;
  if (await saveStones((items) => [{
    id: crypto.randomUUID(), kind: "own", sourceId: null,
    text, createdAt: new Date().toISOString(),
  }, ...items])) {
    await clearDraftCheckpoint(checkpoint);
    state.draft = "";
    navigate("pile");
    statusRegion.textContent = t("notice.written");
  } else {
    render();
    focusTarget("#stone-text");
  }
});

window.addEventListener("beforeunload", (event) => {
  if (state.saving || hasUncheckpointedDraft()) {
    event.preventDefault();
    event.returnValue = "";
  }
});

appRoot.addEventListener("submit", async (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== "fire-log-form") return;
  event.preventDefault();
  const text = String(new FormData(event.target).get("text") ?? "");
  if (state.saving || !text.trim() || text.length > 4000 || !fireReadable) return;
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

function readRoute() {
  const screen = window.location.hash.slice(1);
  state.screen = [...mainScreens, ...planningScreens].includes(screen) ? screen : "home";
  if (state.screen !== "planner") state.removingBooking = null;
  if (["activities", "confirmation"].includes(state.screen) && !getTimeSlot(state.selectedTimeId)) state.screen = "planner";
  if (state.screen === "confirmation" && !getActivity(state.selectedActivityId)) state.screen = "activities";
  window.history.replaceState({ screen: state.screen }, "", `#${state.screen}`);
}

window.addEventListener("popstate", () => {
  statusRegion.textContent = "";
  readRoute();
  render();
  focusTarget("section h2");
});

window.addEventListener("storage", (event) => {
  if (event.storageArea === window.localStorage && [null, STORAGE_KEY, STONES_STORAGE_KEY, FIRE_STORAGE_KEY].includes(event.key)) refreshVisibleState();
});
window.addEventListener("focus", refreshVisibleState);
window.addEventListener("pageshow", refreshVisibleState);
document.addEventListener("visibilitychange", refreshVisibleState);
window.setInterval(refreshVisibleState, 30000);

readRoute();
render();
pruneCooledFireLogs();
