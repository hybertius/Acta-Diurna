import { trainingPlannerDomain as domain } from "./domain.js";
import { renderWeeklySummary } from "./weekly-summary.js";

const STORAGE_KEY = "training-planner.scheduled-activities.v1";
const PREFERENCES_STORAGE_KEY = "training-planner.user-preferences.v1";
const STONES_STORAGE_KEY = "acta-diurna.stones.v1";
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
const mainScreens = ["home", "pile", "write", "paths", "planner"];
const planningScreens = ["times", "activities", "confirmation"];
const appRoot = document.querySelector("#app");
const statusRegion = document.querySelector("#app-status");
let startupStorageWarning = null;
let startupPreferencesWarning = null;
let startupStonesWarning = null;
let stonesReadable = true;

if (
  !domain ||
  !(appRoot instanceof HTMLElement) ||
  !(statusRegion instanceof HTMLElement)
) {
  throw new Error("Required app elements or domain data are missing from the page.");
}

const { activityGroups } = domain;
const state = {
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
  landingIndex: 0,
  draft: "",
  removingStoneId: null,
};
let renderedTimeContext = "";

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

async function updateStoredItems(key, validateItem, identity, update) {
  state.saving = true;
  appRoot.inert = true;
  appRoot.setAttribute("aria-busy", "true");
  try {
    if (!navigator.locks) throw new Error("storage-lock-unavailable");
    return await navigator.locks.request(key, { mode: "exclusive" }, () => {
      // Read and write under the same lock; a fresh read alone still races other tabs.
      const current = readStoredItems(key, validateItem, identity);
      const items = update(current);
      if (items !== current) {
        window.localStorage.setItem(key, JSON.stringify({ version: 1, items }));
      }
      return items;
    });
  } finally {
    state.saving = false;
    appRoot.inert = false;
    appRoot.removeAttribute("aria-busy");
  }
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
    startupStonesWarning = "Din hög gick inte att läsa. Inget har skrivits över. Spara inte mer här förrän webbläsarens lagring har kontrollerats.";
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
      ? "Säker sparning kräver en webbläsare med Web Locks via HTTPS eller localhost. Texten finns kvar här; kopiera den innan du lämnar sidan."
      : "Det gick inte att läsa eller spara din hög. Inget har skrivits över. Texten finns kvar här; kopiera den innan du lämnar sidan.";
    return false;
  }
}

function renderStonesWarning() {
  return `<div data-stones-warning>${state.stonesWarning ? `<p class="storage-warning" role="alert">${escapeHtml(state.stonesWarning)}</p>` : ""}</div>`;
}

function renderCairnMark() {
  return `<svg class="cairn-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M7 35c2-5 29-6 34 0 5 7-34 9-34 0Z" fill="currentColor" opacity=".9"/>
    <path d="M12 24c3-5 21-5 25 0 4 7-27 8-25 0Z" fill="currentColor" opacity=".65"/>
    <path d="M19 13c2-4 10-4 12 0 3 6-14 7-12 0Z" fill="currentColor" opacity=".45"/>
  </svg>`;
}

function renderFooter() {
  return `<footer class="page-footer"><span>Acta Diurna</span><span>Inget behöver lämnas efter ett besök.</span></footer>`;
}

function navigate(screen, { replace = false } = {}) {
  refreshStoredState();
  state.removingStoneId = null;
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
    startupStorageWarning = "Det gick inte att läsa sparad planering. Inget skrivs över. Kontrollera webbläsarens lagring innan du sparar igen.";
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
    startupPreferencesWarning = "Det gick inte att läsa sparade preferenser. Dina val kan behöva anges igen.";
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
    state.preferencesWarning = "Det gick inte att spara preferenserna. Kontrollera webbläsarens lagring och försök igen.";
    return false;
  }
}

async function saveScheduledActivities(update) {
  try {
    state.scheduledActivities = await updateStoredItems(STORAGE_KEY, isValidStoredActivity, "slotId", update);
    state.storageWarning = null;
    return true;
  } catch (error) {
    console.error("Unable to save the scheduled activity.", error);
    state.storageWarning = error.message === "slot-unavailable"
      ? "Den tiden är inte längre ledig. Välj en annan tid."
      : error.message === "plan-changed"
        ? "Planen har ändrats i en annan flik. Kontrollera den och försök igen. Inget har tagits bort."
        : error.message === "storage-lock-unavailable"
          ? "Säker sparning kräver en webbläsare med Web Locks via HTTPS eller localhost. Planen har inte sparats."
          : "Det gick inte att läsa eller spara planeringen. Inget skrivs över. Kontrollera webbläsarens lagring och försök igen.";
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
  state.storageWarning = "Den tiden är inte längre ledig. Välj en annan tid.";
  statusRegion.textContent = state.storageWarning;
  if (planningScreens.includes(state.screen)) state.screen = "times";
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
    state.stonesWarning = "Din hög gick inte att läsa. Inget skrivs över. Texten du skriver finns kvar här.";
  }
  try {
    state.scheduledActivities = readStoredItems(STORAGE_KEY, isValidStoredActivity, "slotId");
  } catch (error) {
    console.error("Unable to refresh scheduled activities.", error);
    state.storageWarning = "Det gick inte att läsa sparad planering. Inget skrivs över. Kontrollera webbläsarens lagring innan du sparar igen.";
  }
}

function getTimeContext() {
  return `${domain.localDateKey(new Date())}|${domain.createTimeSlots()[0].id}|${getUpcomingActivity()?.slotId ?? ""}`;
}

function refreshVisibleState() {
  if (state.saving || document.visibilityState !== "visible") return;
  const previous = JSON.stringify([state.stones, state.scheduledActivities, state.stonesWarning, state.storageWarning]);
  refreshStoredState();
  const current = JSON.stringify([state.stones, state.scheduledActivities, state.stonesWarning, state.storageWarning]);
  if (previous === current && renderedTimeContext === getTimeContext()) return;
  if (state.screen === "write") {
    const warning = appRoot.querySelector("[data-stones-warning]");
    warning.textContent = state.stonesWarning ?? "";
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

function formatWeekday(dateKey, options = { weekday: "long" }) {
  const label = new Intl.DateTimeFormat("sv-SE", options).format(domain.dateFromKey(dateKey));
  return label.charAt(0).toLocaleUpperCase("sv-SE") + label.slice(1);
}

function formatActivityDetails(activity) {
  return `${activity.durationMinutes} min · ${activity.environment} · ${activity.equipment}`;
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
  const links = [["home", "Dagen"], ["pile", "Min hög"], ["planner", "Planera"], ["paths", "Stigarna"]];
  const back = { times: ["planner", "Till planeringen"], activities: ["times", "Till tiderna"], confirmation: ["activities", "Till aktiviteterna"] }[state.screen];
  return `
    <header class="screen-header">
      <h1 id="screen-title"><button class="brand" type="button" data-action="navigate" data-screen="home" aria-label="Acta Diurna — till dagen">
        ${renderCairnMark()}<span>Acta Diurna<small>En plats för det som landar</small></span>
      </button></h1>
      <nav class="top-navigation" aria-label="Huvudnavigation">
        ${links.map(([screen, label]) => `<button type="button" data-action="navigate" data-screen="${screen}" ${current === screen ? 'aria-current="page"' : ""}>${label}</button>`).join("")}
      </nav>
    </header>
    ${back ? `<div class="back-row"><button class="text-action" type="button" data-action="back" data-screen="${back[0]}"><span aria-hidden="true">←</span> ${back[1]}</button></div>` : ""}
  `;
}

function renderStorageWarning() {
  return [state.storageWarning, state.preferencesWarning]
    .filter(Boolean)
    .map((warning) => `<p class="storage-warning" role="alert">${warning}</p>`)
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
  const labels = ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"];

  return `
    <section class="week-calendar" aria-label="Den här veckan">
      <h3>Den här veckan</h3>
      <div class="week-calendar__days">
        ${labels
          .map((label, index) => {
            const date = new Date(monday);
            date.setDate(monday.getDate() + index);
            const dateKey = domain.localDateKey(date);
            const hasActivity = state.scheduledActivities.some(
              (scheduled) => scheduled.date === dateKey,
            );
            return `
              <div class="week-calendar__day" aria-label="${label} ${date.getDate()}${hasActivity ? ", aktivitet planerad" : ""}">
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
        <span>Planerad aktivitet</span>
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
  const dateLabel = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long" }).format(today);
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="day-screen" aria-labelledby="home-heading">
      <div class="day-introduction">
        <div>
          <p class="eyebrow"><time datetime="${domain.localDateKey(today)}">${dateLabel}</time></p>
          <h2 id="home-heading" tabindex="-1">Lite plats<br>för dagen.</h2>
          <p class="intro-copy">För det du planerar, det du upptäcker<br class="desktop-break"> och det som råkar landa.</p>
          <button class="text-action" type="button" data-action="navigate" data-screen="write">Skriv en egen sten <span aria-hidden="true">↗</span></button>
        </div>
        <figure class="day-landscape"><img src="../assets/2.png" width="1024" height="1536" alt="Ett litet stenröse vid en stig som leder mot havet."><figcaption>En stig, inte en uppgift.</figcaption></figure>
      </div>
      <div class="day-content">
        <article class="landing-card" aria-labelledby="landing-heading">
          <div class="section-label"><h3 id="landing-heading">Dagens landning</h3><span>Från Cairns</span></div>
          <blockquote lang="en">${escapeHtml(landing.text)}</blockquote>
          <p class="stone-credit">${escapeHtml(landing.author)} · <a href="${landing.url}" target="_blank" rel="noopener noreferrer" lang="en">${escapeHtml(landing.title)}</a> <span>(utdrag)</span></p>
          <div class="landing-actions">
            <button class="quiet-action" type="button" data-action="keep-landing" ${kept || !stonesReadable ? "disabled" : ""}>${kept ? "Ligger i din hög" : "Behåll i min hög"}</button>
            <button class="text-action" type="button" data-action="next-landing">Hämta en annan <span aria-hidden="true">↻</span></button>
          </div>
          <p class="prototype-note">Ett lokalt urval av tre stenar. Ingen direktanslutning till berget.</p>
          ${renderStonesWarning()}
        </article>
        <aside class="day-aside" aria-label="Andra vägar genom dagen">
          <article class="day-plan">
            <p class="eyebrow">Din dag</p>
            <h3>${activity ? escapeHtml(activity.name) : "Dagen är fortfarande din."}</h3>
            <p>${activity ? `${formatWeekday(upcoming.date, { weekday: "long", day: "numeric", month: "short" })} · ${upcoming.time}<br>${formatActivityDetails(activity)}` : "Vill du ge något en tid finns planeringen här."}</p>
            <button class="text-action" type="button" data-action="navigate" data-screen="planner">Till planeringen <span aria-hidden="true">→</span></button>
          </article>
          <article class="pile-invitation">
            ${renderCairnMark()}
            <div><h3>Din egen lilla hög</h3><p>Egna ord och sådant du vill behålla. Bara här, hos dig.</p>
              <button class="text-action" type="button" data-action="navigate" data-screen="pile">Titta in <span aria-hidden="true">→</span></button>
            </div>
          </article>
        </aside>
      </div>
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "home";
}

function renderPileScreen() {
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen" aria-labelledby="pile-heading">
      <p class="eyebrow">Privat · den här webbläsaren</p>
      <div class="page-title-row"><h2 id="pile-heading" tabindex="-1">Min lilla hög.</h2><button class="quiet-action" type="button" data-action="navigate" data-screen="write">Skriv en egen sten</button></div>
      <p class="intro-copy">Inte allt som hände. Bara det du ville lägga här.</p>
      ${renderStonesWarning()}
      ${state.stones.length ? `<div class="stone-list">${state.stones.map((stone) => {
        const source = landings.find((landing) => landing.id === stone.sourceId);
        return `<article class="kept-stone">
          <p class="eyebrow">${stone.kind === "own" ? "Dina ord" : `Från Cairns · ${escapeHtml(source.author)}`} <span class="stone-date">${new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", year: "numeric" }).format(new Date(stone.createdAt))}</span></p>
          <p class="stone-text" ${source ? 'lang="en"' : ""}>${escapeHtml(stone.text)}</p>
          <div class="stone-bottom">${source ? `<a href="${source.url}" target="_blank" rel="noopener noreferrer" lang="en">${escapeHtml(source.title)} <span aria-hidden="true">↗</span></a>` : '<span class="muted">Sparad privat. Inte inskickad.</span>'}
            ${state.removingStoneId !== stone.id ? `<button class="text-action remove-stone" type="button" data-action="remove-stone" data-stone-id="${escapeHtml(stone.id)}" aria-label="Ta bort stenen: ${escapeHtml(stone.text.slice(0, 60))}">Ta bort</button>` : ""}
          </div>
          ${state.removingStoneId === stone.id ? `<div class="stone-removal" role="group" aria-label="Ta bort den här stenen?"><p>Ta bort den här stenen från din hög? Det går inte att ångra.</p><div class="form-actions"><button class="quiet-action" type="button" data-action="cancel-removal">Behåll stenen</button><button class="text-action" type="button" data-action="confirm-removal">Ja, ta bort</button></div></div>` : ""}
        </article>`;
      }).join("")}</div>` : `<div class="pile-empty">${renderCairnMark()}<h3>Här får något ligga kvar.</h3><p>En egen tanke. Någon annans ord.<br>Du väljer om något ska följa med.</p><button class="text-action" type="button" data-action="navigate" data-screen="home">Till dagens landning <span aria-hidden="true">→</span></button></div>`}
      <div class="privacy-note"><p>Din hög sparas bara i den här webbläsaren. Den skickas ingenstans, men kan försvinna om webbläsarens data rensas.</p>${state.stones.length ? '<button class="quiet-action" type="button" data-action="export-stones">Hämta en textkopia</button>' : ""}</div>
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "pile";
}

function renderWriteScreen() {
  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="reading-screen writing-screen" aria-labelledby="write-heading">
      <button class="text-action" type="button" data-action="navigate" data-screen="pile"><span aria-hidden="true">←</span> Till min hög</button>
      <p class="eyebrow">Dina ord · din egen plats</p>
      <h2 id="write-heading" tabindex="-1">Något stannade kvar.</h2>
      <p class="intro-copy">Det behöver inte bli en berättelse.</p>
      <form id="stone-form" class="stone-form">
        <label for="stone-text">Vad vill du lägga här?</label>
        <textarea id="stone-text" name="text" maxlength="4000" rows="7" aria-describedby="stone-help" placeholder="Jag lade märke till…">${escapeHtml(state.draft)}</textarea>
        <p id="stone-help">Sparas privat i din hög, bara när du väljer det. Inget skickas till berget.</p>
        ${renderStonesWarning()}
        <div class="form-actions"><button class="solid-action" type="submit" ${!state.draft.trim() || !stonesReadable ? "disabled" : ""}>Lägg i min hög</button><button class="text-action" type="button" data-action="navigate" data-screen="home">Till dagen</button></div>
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
      <p class="eyebrow">Några vägar vidare</p>
      <h2 id="paths-heading" tabindex="-1">Samma landskap.<br>Flera stigar.</h2>
      <p class="intro-copy">Du behöver inte känna hela kartan för att gå en bit.</p>
      <div class="paths-layout">
        <img class="paths-landscape" src="../assets/1.png" width="1024" height="1536" alt="En stilla skogsstig mellan mossa, sten och träd." loading="lazy">
        <div class="path-list">
          <article><p class="eyebrow">Läsa & vandra</p><h3>Cairns</h3><p>De bevarade mötena, tankarna och omvägarna. Följ en tråd, eller välj en annan.</p><a href="https://hybertius.github.io/lore-cairns/archive/" target="_blank" rel="noopener noreferrer">Besök arkivet <span aria-hidden="true">↗</span></a></article>
          <article><p class="eyebrow">Hitta fotfäste</p><h3>En karta bredvid</h3><p>Wikin ger sammanhang och vägar in. En följeslagare när du vill, ingen introduktion att klara av.</p><a href="https://hybertius.github.io/L.O.R.E-Cairns-Wiki/getting-started.html" target="_blank" rel="noopener noreferrer">Öppna guiden <span aria-hidden="true">↗</span></a></article>
          <article><p class="eyebrow">En tanke för senare</p><h3>Berget bredvid</h3><p>En möjlig gemensam plats att erbjuda en egen sten till. En kusin till Cairns, inte samma arkiv.</p><p class="prototype-note">Inte anslutet i den här prototypen. Din privata hög är inte en kö till publicering.</p><button class="text-action" type="button" data-action="navigate" data-screen="pile">Till din egen hög <span aria-hidden="true">→</span></button></article>
        </div>
      </div>
    </section>
    ${renderFooter()}
  `;
  appRoot.dataset.screen = "paths";
}

function renderPlannerScreen() {
  const upcoming = getUpcomingActivity();
  const activity = upcoming ? getActivity(upcoming.activityId) : null;
  const weeklyAwareness = domain.getWeeklyAwareness(state.scheduledActivities);
  const weeklyGuidance = domain.getWeeklyGuidance(weeklyAwareness);
  const upcomingTitle = upcoming && activity
    ? `${formatWeekday(upcoming.date)} ${upcoming.time} · ${activity.name}`
    : "Inget planerat ännu";
  const upcomingDetails = upcoming && activity
    ? formatActivityDetails(activity)
    : "Välj en tid när det passar dig.";

  appRoot.innerHTML = `
    ${renderHeader()}
    <section class="planner-screen" aria-labelledby="planner-heading">
      <p class="eyebrow">En praktisk stig</p>
      <h2 id="planner-heading" tabindex="-1">Lite utrymme i kalendern.</h2>
      <p class="intro-copy">Planera något när det passar. Det är inte ett mått på dagen.</p>
      <p class="prototype-note">Tiderna är exempel, inte hämtade från din kalender.</p>
      ${renderCalendar()}
      <article class="upcoming-card">
        <img class="upcoming-card__icon" src="../assets/activity-home.svg" alt="">
        <div class="upcoming-card__content">
          <p class="upcoming-card__eyebrow">Nästa planerade aktivitet</p>
          <p class="upcoming-card__title">${upcomingTitle}</p>
          <p class="upcoming-card__details">${upcomingDetails}</p>
        </div>
      </article>
      ${renderWeeklySummary(weeklyAwareness, weeklyGuidance)}
      ${renderStorageWarning()}
      <button class="primary-action" type="button" data-action="show-times">Visa exempel på tider</button>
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
        aria-label="${dayLabel} ${slot.time}, 30 minuter"
      >
        <img class="time-slot-card__icon" src="../assets/activity-time.svg" alt="">
        <span class="time-slot-card__content">
          <span>${dayLabel}</span>
          <span>${slot.time}</span>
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
      <h2 class="screen-title-pill" id="time-heading" tabindex="-1">${availableSlots.length > 0 ? "Lediga tider" : "Inga lediga tider"}</h2>
      ${availableSlots.length > 0 ? '<p class="time-screen__hint">Välj en tid som passar dig.</p>' : ""}
      ${renderStorageWarning()}
      ${
        availableSlots.length > 0
          ? `
            <ul class="time-slot-list">
              ${availableSlots.map((slot) => renderTimeSlot(slot, state.selectedTimeId)).join("")}
            </ul>
            <button class="primary-action" type="button" data-action="confirm-time" ${hasSelection ? "" : "disabled"}>
              Fortsätt
            </button>
          `
          : `
            <div class="empty-state">
              <img class="empty-state__illustration" src="../assets/empty-state-sloth.png" alt="">
              <p class="empty-message">Alla exempeltider är bokade. Dina planer finns kvar.</p>
            </div>
            <button class="primary-action" type="button" data-action="reset-plan">Återställ exempelplan</button>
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
    <section class="activity-context" aria-label="Valfria förutsättningar">
      <fieldset class="activity-context__energy">
        <legend>Hur känns det idag? <span>Valfritt</span></legend>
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
                  <span>${label}</span>
                </label>
              `,
            )
            .join("")}
        </div>
      </fieldset>
      <details class="activity-context__preferences" ${state.preferencesPanelOpen ? "open" : ""}>
        <summary>Sparade preferenser</summary>
        <p class="activity-context__help">Plats och utrustning sparas på den här enheten och kan ändras vid ett senare tillfälle.</p>
        <label class="activity-context__label" for="context-location">Föredragen miljö</label>
        <select id="context-location" data-context-field="location">
          <option value="" ${location === null ? "selected" : ""}>Ingen preferens</option>
          ${Object.entries(domain.locationLabels)
            .map(
              ([value, label]) =>
                `<option value="${value}" ${location === value ? "selected" : ""}>${label}</option>`,
            )
            .join("")}
        </select>
        <fieldset class="activity-context__equipment">
          <legend>Utrustning du har tillgång till</legend>
          <p class="activity-context__help">Välj utrustning, eller lämna allt omarkerat om du inte vill ange det.</p>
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
                    <span>${label}</span>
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
              <span>Ingen utrustning</span>
            </label>
          </div>
        </fieldset>
      </details>
      <p class="activity-context__note">Energi gäller bara den här bokningen. Matchningar kan påverka vilket pass som föreslås.</p>
    </section>
  `;
}

const matchStatusLabels = {
  match: "Matchar",
  mismatch: "Skiljer sig",
  unknown: "Inte jämförd",
};

function getMatchExplanations(recommendation, selectedTime) {
  const { activity, matchFactors } = recommendation;
  const energyPreference = state.energyLevel;
  const locationPreference = state.userPreferences.location;
  const equipmentPreference = state.userPreferences.equipment;
  const equipmentLabel = domain.equipmentLabels[activity.requiredEquipment];
  const energyDetail =
    matchFactors.energy === "match"
      ? `Aktivitetens märkning (${domain.energyLabels[activity.energyLevel]}) passar din valda nivå.`
      : matchFactors.energy === "mismatch"
        ? `Aktiviteten är märkt ${domain.energyLabels[activity.energyLevel]}; du valde ${domain.energyLabels[energyPreference]}.`
        : energyPreference === null
          ? activity.energyLevel === null
            ? "Ingen nivå vald och aktiviteten saknar energimärkning."
            : `Ingen energinivå vald. Aktiviteten är märkt ${domain.energyLabels[activity.energyLevel]}.`
          : "Aktiviteten saknar energimärkning.";
  const locationDetail =
    matchFactors.location === "match"
      ? `Matchar din sparade preferens (${domain.locationLabels[locationPreference]}).`
      : matchFactors.location === "mismatch"
        ? `Aktiviteten är ${domain.locationLabels[activity.location]}; din sparade preferens är ${domain.locationLabels[locationPreference]}.`
        : locationPreference === null
          ? activity.location === null
            ? "Ingen miljöpreferens sparad och aktivitetens miljö är inte känd."
            : `Ingen miljöpreferens sparad. Aktiviteten är ${domain.locationLabels[activity.location]}.`
          : "Aktiviteten saknar miljömärkning.";
  const equipmentDetail =
    activity.requiredEquipment === null
      ? "Ingen utrustning behövs."
      : matchFactors.equipment === "match"
        ? `Aktiviteten behöver ${equipmentLabel}, och tillgången är markerad.`
        : matchFactors.equipment === "mismatch"
          ? equipmentPreference.length === 0
            ? `Aktiviteten behöver ${equipmentLabel}, men du har angett att du saknar utrustning.`
            : `Aktiviteten behöver ${equipmentLabel}, men tillgången är inte markerad i dina preferenser.`
          : `Aktiviteten behöver ${equipmentLabel}; din tillgång är inte angiven.`;

  return [
    {
      label: "Tid",
      status: matchFactors.time,
      detail: `Passar bäst i din lediga tid (${activity.durationMinutes} av ${selectedTime.durationMinutes} min).`,
    },
    {
      label: "Energi",
      status: matchFactors.energy,
      detail: energyDetail,
    },
    {
      label: "Plats",
      status: matchFactors.location,
      detail: locationDetail,
    },
    {
      label: "Utrustning",
      status: matchFactors.equipment,
      detail: equipmentDetail,
    },
  ].map((factor) => ({
    ...factor,
    statusLabel: matchStatusLabels[factor.status] ?? matchStatusLabels.unknown,
  }));
}

function renderActivityCard(activity, recommendation, selectedTime) {
  const selected = activity.id === state.selectedActivityId;
  const recommended = recommendation?.activity.id === activity.id;
  const matchExplanations = recommended
    ? getMatchExplanations(recommendation, selectedTime)
    : [];
  const ariaLabel = [
    activity.name,
    `${activity.durationMinutes} minuter`,
    activity.environment,
    activity.description,
    recommended
      ? `Förslag. Varför det här förslaget? ${matchExplanations.map(({ label, statusLabel, detail }) => `${label}: ${statusLabel}. ${detail}`).join(" ")}`
      : activity.equipmentReason,
  ].filter(Boolean).join(", ");

  return `
    <li>
      <button
        class="activity-option-card"
        type="button"
        data-action="select-activity"
        data-activity-id="${activity.id}"
        aria-pressed="${selected}"
        aria-label="${ariaLabel}"
      >
        <img
          class="activity-option-card__icon${recommended ? " activity-option-card__icon--recommended" : ""}"
          src="${activity.icon}"
          alt=""
        >
        <span class="activity-option-card__content">
          <span class="activity-option-card__title">${activity.name}</span>
          <span class="activity-option-card__description">${activity.durationMinutes} min · ${activity.environment}</span>
          <span class="activity-option-card__personality">${activity.description}</span>
          ${
            recommended
              ? `
                <span class="activity-option-card__recommendation">Förslag</span>
                <span class="activity-option-card__why">
                  <span class="activity-option-card__why-title">Varför det här förslaget?</span>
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
      <h2 class="screen-title-pill" id="activity-heading" tabindex="-1">Välj aktivitet</h2>
      <p class="activity-screen__hint">Pass som ryms på ${selectedTime.durationMinutes} minuter. Välj det som känns lagom.</p>
      ${renderStorageWarning()}
      ${renderContextCapture()}
      <div class="activity-groups">
        ${activityGroups
          .map(
            (group) => `
              <section class="activity-group" aria-labelledby="group-${group.activities[0].id}">
                <h3 id="group-${group.activities[0].id}">${group.name}</h3>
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
        Fortsätt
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
      <h2 class="confirmation-screen__heading" id="confirmation-heading" tabindex="-1">Din plan</h2>
      ${renderStorageWarning()}
      <article class="confirmed-activity">
        <img class="confirmed-activity__icon" src="../assets/activity-confirmed.svg" alt="">
        <div class="confirmed-activity__content">
          <p class="confirmed-activity__title">${activity.name}</p>
          <p class="confirmed-activity__time">${formatWeekday(timeSlot.date, { weekday: "long", day: "numeric", month: "short" })} ${timeSlot.time}</p>
          <p class="confirmed-activity__details">${formatActivityDetails(activity)}</p>
        </div>
      </article>
      <p class="confirmation-screen__note">Ta en titt – bekräfta när du är redo.</p>
      <button class="primary-action" type="button" data-action="confirm-booking">Spara planen</button>
    </section>
  `;
  appRoot.dataset.screen = "confirmation";
}

function render() {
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

appRoot.addEventListener("change", (event) => {
  const control = event.target;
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
    statusRegion.textContent = `${domain.energyLabels[energy]} energinivå vald för den här bokningen. Matchningar kan påverka vilket pass som föreslås.`;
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
    statusRegion.textContent = "Det gick inte att spara preferenserna. Ändringen återställdes.";
  } else {
    statusRegion.textContent = "Preferenserna sparades på den här enheten. Matchningar kan påverka vilket pass som föreslås.";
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
      statusRegion.textContent = `En annan sten ur det lokala urvalet: ${landings[state.landingIndex].title}.`;
      focusTarget('[data-action="next-landing"]');
      break;
    case "keep-landing": {
      const landing = landings[state.landingIndex];
      const kept = await saveStones((items) => items.some((stone) => stone.sourceId === landing.id) ? items : [{
        id: crypto.randomUUID(), kind: "saved", sourceId: landing.id,
        text: landing.text, createdAt: new Date().toISOString(),
      }, ...items]);
      render();
      statusRegion.textContent = kept ? "Stenen ligger nu privat i din hög." : state.stonesWarning;
      focusTarget(kept ? '[data-action="next-landing"]' : '[data-action="keep-landing"]');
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
        statusRegion.textContent = "Stenen har tagits bort från din hög.";
      }
      render();
      focusTarget("#pile-heading");
      break;
    }
    case "export-stones": {
      const contents = state.stones.map((stone) => {
        const source = landings.find((landing) => landing.id === stone.sourceId);
        return `${stone.text}\n\n${source ? `${source.author} — ${source.title} (utdrag)\n${source.url}` : "Mina egna ord"}\nSparad: ${stone.createdAt}`;
      }).join("\n\n---\n\n");
      const url = URL.createObjectURL(new Blob([`Min hög — Acta Diurna\n\n${contents}\n`], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `acta-diurna-min-hog-${domain.localDateKey(new Date())}.txt`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      statusRegion.textContent = "En textkopia har skickats till webbläsarens nedladdning. Ingen sten har publicerats.";
      break;
    }
    case "show-times":
      resetBookingContext();
      state.selectedTimeId = null;
      state.selectedActivityId = null;
      statusRegion.textContent = getAvailableTimeSlots().length > 0
        ? "Välj en tid som passar dig."
        : "Alla exempeltider är bokade. Dina planer finns kvar.";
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
      statusRegion.textContent = `Tid vald: ${formatWeekday(slot.date)} ${slot.time}. Välj ett pass som känns lagom.`;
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
      statusRegion.textContent = "Du kan välja förslaget eller ett annat pass som passar dig.";
      navigate("activities");
      break;
    case "select-activity": {
      const activity = getActivity(actionButton.dataset.activityId);
      if (!activity) {
        return;
      }
      state.selectedActivityId = activity.id;
      statusRegion.textContent = `Du valde ${activity.name}.`;
      render();
      focusTarget('.activity-option-card[aria-pressed="true"]');
      break;
    }
    case "confirm-activity":
      if (!getActivity(state.selectedActivityId)) {
        return;
      }
      statusRegion.textContent = "Ta en titt på planen. Bekräfta när du är redo.";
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
      statusRegion.textContent = `${activity.name} planerad ${formatWeekday(slot.date)} ${slot.time}.`;
      navigate("planner");
      break;
    }
    case "reset-plan": {
      const confirmedPlan = JSON.stringify(state.scheduledActivities);
      if (!window.confirm("Återställa exempelplanen? Alla sparade aktiviteter i den här webbläsaren tas bort.")) {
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
      statusRegion.textContent = "Exempelplanen återställd. Välj en tid som passar dig.";
      render();
      focusTarget("#time-heading");
      break;
    }
    default:
      throw new Error(`Unknown action: ${actionButton.dataset.action}`);
  }
});

appRoot.addEventListener("input", (event) => {
  if (event.target instanceof HTMLTextAreaElement && event.target.id === "stone-text") {
    state.draft = event.target.value;
    appRoot.querySelector('#stone-form button[type="submit"]').disabled = !state.draft.trim() || !stonesReadable;
  }
});

appRoot.addEventListener("submit", async (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== "stone-form") return;
  event.preventDefault();
  const text = String(new FormData(event.target).get("text") ?? "");
  if (state.saving || !text.trim() || text.length > 4000 || !stonesReadable) return;
  state.draft = text;
  if (await saveStones((items) => [{
    id: crypto.randomUUID(), kind: "own", sourceId: null,
    text, createdAt: new Date().toISOString(),
  }, ...items])) {
    state.draft = "";
    navigate("pile");
    statusRegion.textContent = "Din sten ligger nu privat i din hög. Inget har skickats vidare.";
  } else {
    render();
    focusTarget("#stone-text");
  }
});

window.addEventListener("beforeunload", (event) => {
  if (state.draft.trim() || state.saving) {
    event.preventDefault();
    event.returnValue = "";
  }
});

function readRoute() {
  const screen = window.location.hash.slice(1);
  state.screen = [...mainScreens, ...planningScreens].includes(screen) ? screen : "home";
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
  if (event.storageArea === window.localStorage && [null, STORAGE_KEY, STONES_STORAGE_KEY].includes(event.key)) refreshVisibleState();
});
window.addEventListener("focus", refreshVisibleState);
window.addEventListener("pageshow", refreshVisibleState);
document.addEventListener("visibilitychange", refreshVisibleState);
window.setInterval(refreshVisibleState, 30000);

readRoute();
render();
