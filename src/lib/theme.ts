// Light/dark preference. Kept in a cookie so the server renders the right
// theme on the first paint (no flash), and remembered per device for a year.
export type Theme = "light" | "dark";
export const THEME_COOKIE = "vistrel-theme";
export const THEME_MAX_AGE = 60 * 60 * 24 * 365;

export function parseTheme(value: string | undefined | null): Theme {
  return value === "dark" ? "dark" : "light";
}
