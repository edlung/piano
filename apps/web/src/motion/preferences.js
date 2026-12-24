const key = "piano-trainer:motion";
export function readPreferences() {
  let values;
  try {
    values = JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    values = {};
  }
  // Old releases persisted the system default even when the user never chose it.
  const system = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const override = values?.motionOverride ?? (values?.reduced === true && values.motionOverride === undefined ? true : null);
  return {
    enabled: true,
    bg: true,
    sparks: true,
    names: true,
    naming: "latin",
    fingers: true,
    follow: true,
    volume: 70,
    economy: Boolean(/** @type {any} */ (navigator).connection?.saveData),
    ...values,
    motionOverride: override,
    reduced: override ?? system,
  };
}
export function savePreferences(prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* private browsing */
  }
}
