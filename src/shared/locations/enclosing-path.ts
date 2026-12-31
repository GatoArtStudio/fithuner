import { parentOf, trimTrailingSeparator } from "./location-parts";

/**
 * The listed path that is the location or holds it, or null. It walks up the parents of the location, so the cost
 * does not depend on how many paths are listed. The listed paths must have no trailing separator.
 */
export function enclosingPathIn(paths: { has: (path: string) => boolean }, location: string): string | null {
  let current: string | null = trimTrailingSeparator(location);
  while (current !== null) {
    if (paths.has(current)) return current;
    current = parentOf(current);
  }
  return null;
}
