const legacyActivityTitles = new Map([
  ["cycle", { en: "Bike ride", sv: "Cykelrunda" }],
  ["walk", { en: "Walk", sv: "Promenad" }],
  ["cross-trainer", { en: "Cross-trainer", sv: "Crosstrainer" }],
  ["bodyweight", { en: "Bodyweight exercises", sv: "Kroppsviktsträning" }],
]);

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function startOfWeek(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function getWeeklyPlanCount(plans, referenceDate = new Date()) {
  const start = startOfWeek(referenceDate);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  const startKey = localDateKey(start);
  const endKey = localDateKey(end);
  return plans.filter((plan) => plan.date >= startKey && plan.date < endKey).length;
}

function comparePlans(left, right) {
  return `${left.date}|${left.time ?? ""}|${left.id}`
    .localeCompare(`${right.date}|${right.time ?? ""}|${right.id}`);
}

function isUpcomingPlan(plan, now = new Date()) {
  return plan.time === null
    ? plan.date >= localDateKey(now)
    : new Date(`${plan.date}T${plan.time}:00`) > now;
}

export const plannerDomain = Object.freeze({
  localDateKey,
  dateFromKey,
  startOfWeek,
  getWeeklyPlanCount,
  comparePlans,
  isUpcomingPlan,
  getLegacyActivityTitle: (id, locale) => legacyActivityTitles.get(id)?.[locale] ?? null,
});
