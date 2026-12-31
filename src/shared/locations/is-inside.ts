import { separatorOf } from "./location-style";

function withTrailingSeparator(location: string): string {
  return /[\\/]$/.test(location) ? location : `${location}${separatorOf(location)}`;
}

/** True when the location is the folder itself or lies somewhere below it. */
export function isInside(folder: string, location: string): boolean {
  return withTrailingSeparator(location).startsWith(withTrailingSeparator(folder));
}
