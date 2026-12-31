import { enclosingPathIn } from "./enclosing-path";
import { parentOf, trimTrailingSeparator } from "./location-parts";

/**
 * The paths that do not lie inside another path of the list, in the order they were given.
 * A folder and a file inside it leave only the folder; a folder named "/a/bc" does not contain "/a/b".
 */
export function withoutNestedPaths(paths: string[]): string[] {
  const listed = new Set(paths.map(trimTrailingSeparator));
  return paths.filter((path) => {
    const parent = parentOf(trimTrailingSeparator(path));
    return parent === null || enclosingPathIn(listed, parent) === null;
  });
}
