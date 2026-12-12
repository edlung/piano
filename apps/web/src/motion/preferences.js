const key = "piano-trainer:motion";
export function readPreferences() {
  let values;
  try {
    values = JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    values = {};
  }
  return {
    enabled: true,
    bg: true,
    sparks: true,
    names: true,
    volume: 70,
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
    ...values,
  };
}
export function savePreferences(prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* private browsing */
  }
}
