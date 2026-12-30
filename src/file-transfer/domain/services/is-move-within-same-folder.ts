import { parentOf, trimTrailingSeparator } from "../../../shared/locations";

export function isMoveWithinSameFolder(sources: string[], destinationDirectory: string): boolean {
  const destination = trimTrailingSeparator(destinationDirectory);
  return sources.length > 0 && sources.every((source) => parentOf(source) === destination);
}
