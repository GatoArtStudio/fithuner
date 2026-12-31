export { ancestorsOf, nameOf, parentFoldersOf, parentOf, trimTrailingSeparator } from "./location-parts";
export { describeLocation, describeLocationsIn, describePath } from "./location-labels";
export type { ConnectionNameOf } from "./location-labels";
export {
  connectionIdOf,
  formatRemoteLocation,
  isRemoteLocation,
  isRemoteLocationOrNull,
  locationStyleOf,
  separatorOf,
  serverPathOf,
} from "./location-style";
export { enclosingPathIn } from "./enclosing-path";
export { isInside } from "./is-inside";
export { withoutNestedPaths } from "./without-nested-paths";
