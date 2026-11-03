// MapLibre paint values cannot use CSS variables, so the map reads the same design tokens from the page at run time.
// Falls back to a neutral grey if a token is missing, never to a colour that could read as "safe".
export function readToken(name: string): string {
  if (typeof window === "undefined") return "#9aa8b5";
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || "#9aa8b5";
}
