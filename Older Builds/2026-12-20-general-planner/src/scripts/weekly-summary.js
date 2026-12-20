function renderWeeklySummary(heading, message) {
  return `
    <section class="weekly-summary">
      <h3 class="weekly-summary__heading">${heading}</h3>
      <p class="weekly-summary__guidance">${message}</p>
    </section>
  `;
}

export { renderWeeklySummary };
