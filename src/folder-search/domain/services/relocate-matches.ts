import { enclosingPathIn, isInside, nameOf, parentOf, trimTrailingSeparator } from "../../../shared/locations";
import type { EntryMove } from "../../../file-operations";
import type { SearchMatch } from "../entities/search";

/** Where each moved path went, by its old path. */
export type MoveDestinations = ReadonlyMap<string, string>;

export function destinationsOf(moves: EntryMove[]): MoveDestinations {
  return new Map(moves.map((move) => [trimTrailingSeparator(move.from), move.to]));
}

/** The path a search result has after the moves, or the same path when no move touched it. */
export function relocatedPathOf(path: string, destinations: MoveDestinations): string {
  const movedPath = enclosingPathIn(destinations, path);
  const destination = movedPath === null ? undefined : destinations.get(movedPath);
  if (movedPath === null || destination === undefined) return path;
  return destination + path.slice(movedPath.length);
}

/** The folder of a result relative to the search root, with the separators of the path: "docs/q1", or "" at the root. */
export function relativeFolderOf(path: string, root: string): string {
  const parent = parentOf(path);
  if (parent === null) return "";
  const trimmedRoot = trimTrailingSeparator(root);
  if (trimTrailingSeparator(parent) === trimmedRoot) return "";
  return parent.slice(trimmedRoot.length).replace(/^[\\/]+/, "");
}

/** The result after the moves, or null when it left the search root. */
export function relocateMatch(match: SearchMatch, destinations: MoveDestinations, root: string): SearchMatch | null {
  const path = relocatedPathOf(match.path, destinations);
  if (!isInside(root, path)) return null;
  if (path === match.path) return match;
  return { ...match, path, name: nameOf(path), relativeFolder: relativeFolderOf(path, root) };
}
