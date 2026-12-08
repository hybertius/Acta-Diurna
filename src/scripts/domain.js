const activityGroups = [
  {
    name: "group.outdoors",
    activities: [
      {
        id: "cycle",
        name: "activity.cycle.name",
        durationMinutes: 20,
        environment: "location.outdoors",
        equipment: "equipment.bike",
        requiredEquipment: "bike",
        location: "outdoors",
        energyLevel: null,
        description: "activity.cycle.description",
        equipmentReason: "activity.cycle.equipmentReason",
        icon: "../assets/activity-option.svg",
      },
      {
        id: "walk",
        name: "activity.walk.name",
        durationMinutes: 20,
        environment: "location.outdoors",
        equipment: "equipment.none",
        requiredEquipment: null,
        location: "outdoors",
        energyLevel: null,
        description: "activity.walk.description",
        equipmentReason: "equipment.notNeeded",
        icon: "../assets/activity-option.svg",
      },
    ],
  },
  {
    name: "group.low",
    activities: [
      {
        id: "cross-trainer",
        name: "activity.cross-trainer.name",
        durationMinutes: 25,
        environment: "location.indoors",
        equipment: "equipment.machine",
        requiredEquipment: "cross-trainer",
        location: "indoors",
        energyLevel: "low",
        description: "activity.cross-trainer.description",
        equipmentReason: "activity.cross-trainer.equipmentReason",
        icon: "../assets/activity-option.svg",
      },
      {
        id: "bodyweight",
        name: "activity.bodyweight.name",
        durationMinutes: 20,
        environment: "location.indoors",
        equipment: "equipment.none",
        requiredEquipment: null,
        location: "indoors",
        energyLevel: "low",
        description: "activity.bodyweight.description",
        equipmentReason: "equipment.notNeeded",
        icon: "../assets/activity-option.svg",
      },
    ],
  },
];
const activities = activityGroups.flatMap((group) => group.activities);
const activityById = new Map(activities.map((activity) => [activity.id, activity]));
// Keep recommendation ties independent of the display language.
const recommendationTieOrder = ["cross-trainer", "cycle", "bodyweight", "walk"];
const energyLabels = {
  low: "energy.low",
  normal: "energy.normal",
  high: "energy.high",
};
const locationLabels = {
  indoors: "location.indoors",
  outdoors: "location.outdoors",
};
const equipmentLabels = {
  bike: "equipment.bike",
  "cross-trainer": "equipment.cross-trainer",
};
const energyLevels = new Set(Object.keys(energyLabels));
const locations = new Set(Object.keys(locationLabels));
const equipmentTypes = new Set(Object.keys(equipmentLabels));
const contextMatchBonuses = {
  energy: 2,
  location: 1,
  equipment: 1,
};
const slotDefinitions = [
  { weekdayOffset: 0, time: "10:30" },
  { weekdayOffset: 1, time: "10:30" },
  { weekdayOffset: 2, time: "10:30" },
  { weekdayOffset: 3, time: "16:30" },
  { weekdayOffset: 4, time: "15:30" },
];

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

function getWeeklyAwarenessLabel(activitiesThisWeek) {
  if (activitiesThisWeek === 0) {
    return "Open Horizon";
  }
  if (activitiesThisWeek <= 2) {
    return "Light Activity";
  }
  if (activitiesThisWeek <= 4) {
    return "Steady Activity";
  }
  if (activitiesThisWeek <= 6) {
    return "High Activity";
  }
  return "Full Week";
}

function getWeeklyAwareness(bookings, referenceDate = new Date()) {
  const start = startOfWeek(referenceDate);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  const startKey = localDateKey(start);
  const endKey = localDateKey(end);
  const activitiesThisWeek = Array.isArray(bookings)
    ? bookings.filter(
        (booking) =>
          booking !== null &&
          typeof booking === "object" &&
          typeof booking.date === "string" &&
          booking.date >= startKey &&
          booking.date < endKey,
      ).length
    : 0;

  return {
    activitiesThisWeek,
    label: getWeeklyAwarenessLabel(activitiesThisWeek),
  };
}

function getWeeklyGuidance(summary) {
  const validShape =
    summary !== null &&
    typeof summary === "object" &&
    Number.isInteger(summary.activitiesThisWeek) &&
    summary.activitiesThisWeek >= 0;
  const validSummary =
    validShape && summary.label === getWeeklyAwarenessLabel(summary.activitiesThisWeek);

  if (!validSummary) {
    throw new TypeError("A valid weekly awareness summary is required.");
  }

  const { activitiesThisWeek } = summary;
  const activityWord = activitiesThisWeek === 1 ? "activity is" : "activities are";

  return {
    key: "weekly-activity-count",
    message: `${activitiesThisWeek} ${activityWord} planned this week.`,
  };
}

function createTimeSlots(now = new Date()) {
  const monday = startOfWeek(now);
  const slots = [];
  let weekOffset = 0;

  while (slots.length < 10) {
    slotDefinitions.forEach((definition) => {
      if (slots.length === 10) {
        return;
      }

      const [hour, minute] = definition.time.split(":").map(Number);
      const date = new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + weekOffset + definition.weekdayOffset,
        hour,
        minute,
      );

      if (date <= now) {
        return;
      }

      const dateKey = localDateKey(date);
      slots.push({
        id: `${dateKey}|${definition.time}`,
        date: dateKey,
        time: definition.time,
        durationMinutes: 30,
      });
    });
    weekOffset += 7;
  }

  return slots;
}

function compareMatch(activityValue, userValue, allowedValues) {
  if (!allowedValues.has(activityValue) || !allowedValues.has(userValue)) {
    return "unknown";
  }
  return activityValue === userValue ? "match" : "mismatch";
}

function getEquipmentMatch(activity, availableEquipment) {
  if (activity.requiredEquipment === null) {
    return "match";
  }
  if (
    !equipmentTypes.has(activity.requiredEquipment) ||
    !Array.isArray(availableEquipment) ||
    availableEquipment.some((item) => !equipmentTypes.has(item))
  ) {
    return "unknown";
  }
  return availableEquipment.includes(activity.requiredEquipment) ? "match" : "mismatch";
}

function getMatchFactors(activity, userState) {
  return {
    time: "match",
    energy: compareMatch(activity.energyLevel, userState.energy, energyLevels),
    location: compareMatch(activity.location, userState.location, locations),
    equipment: getEquipmentMatch(activity, userState.equipment),
  };
}

function getContextMatchBonus(matchFactors) {
  return Object.entries(contextMatchBonuses).reduce(
    (bonus, [factor, weight]) =>
      bonus + (matchFactors[factor] === "match" ? weight : 0),
    0,
  );
}

function getRecommendations(timeSlot, userState = {}) {
  const context = userState && typeof userState === "object" ? userState : {};

  return activities
    .filter((activity) => activity.durationMinutes <= timeSlot.durationMinutes)
    .map((activity) => {
      const matchFactors = getMatchFactors(activity, context);
      return {
        activity,
        score:
          100 -
          (timeSlot.durationMinutes - activity.durationMinutes) * 2 +
          getContextMatchBonus(matchFactors),
        matchFactors,
      };
    })
    .filter(
      ({ activity, matchFactors }) =>
        activity.requiredEquipment === null || matchFactors.equipment === "match",
    )
    .sort(
      (left, right) =>
        right.score - left.score ||
        recommendationTieOrder.indexOf(left.activity.id) -
          recommendationTieOrder.indexOf(right.activity.id),
    );
}

export const trainingPlannerDomain = Object.freeze({
  activityGroups,
  activities,
  createTimeSlots,
  dateFromKey,
  energyLabels,
  equipmentLabels,
  getActivity: (activityId) => activityById.get(activityId) ?? null,
  getRecommendations,
  getWeeklyAwareness,
  getWeeklyGuidance,
  locationLabels,
  localDateKey,
  startOfWeek,
});
