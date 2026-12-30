import { ancestorsOf, connectionIdOf, locationStyleOf, nameOf } from "../../../shared/locations";

export interface Breadcrumb {
  label: string;
  path: string;
}

/** Gives the name of a server, shown as the root of its breadcrumbs. */
export type ConnectionNameOf = (connectionId: string) => string;

export function buildBreadcrumbs(path: string, connectionNameOf?: ConnectionNameOf): Breadcrumb[] {
  const style = locationStyleOf(path);
  if (style === "remote") return buildRemoteBreadcrumbs(path, connectionNameOf);
  if (style === "windows") return buildWindowsBreadcrumbs(path);
  return buildPosixBreadcrumbs(path);
}

function buildRemoteBreadcrumbs(path: string, connectionNameOf?: ConnectionNameOf): Breadcrumb[] {
  return ancestorsOf(path).map((ancestor) => {
    const connectionId = connectionIdOf(ancestor);
    const isRoot = ancestor === `remote://${connectionId}/`;
    const label = isRoot && connectionId !== null && connectionNameOf ? connectionNameOf(connectionId) : nameOf(ancestor);
    return { label, path: ancestor };
  });
}

function buildPosixBreadcrumbs(path: string): Breadcrumb[] {
  const segments = path.split("/").filter(Boolean);
  const breadcrumbs: Breadcrumb[] = [{ label: "/", path: "/" }];

  segments.forEach((segment, index) => {
    breadcrumbs.push({ label: segment, path: `/${segments.slice(0, index + 1).join("/")}` });
  });
  return breadcrumbs;
}

function buildWindowsBreadcrumbs(path: string): Breadcrumb[] {
  const [root, ...segments] = path.split(/[\\/]/).filter(Boolean);
  const breadcrumbs: Breadcrumb[] = [{ label: root, path: `${root}\\` }];

  segments.forEach((segment, index) => {
    breadcrumbs.push({ label: segment, path: `${root}\\${segments.slice(0, index + 1).join("\\")}` });
  });
  return breadcrumbs;
}
