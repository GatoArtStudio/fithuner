import { ancestorsOf, locationStyleOf, nameOf } from "../../../shared/locations";

export interface Breadcrumb {
  label: string;
  path: string;
}

export function buildBreadcrumbs(path: string): Breadcrumb[] {
  const style = locationStyleOf(path);
  if (style === "remote") return buildRemoteBreadcrumbs(path);
  if (style === "windows") return buildWindowsBreadcrumbs(path);
  return buildPosixBreadcrumbs(path);
}

function buildRemoteBreadcrumbs(path: string): Breadcrumb[] {
  return ancestorsOf(path).map((ancestor) => ({ label: nameOf(ancestor), path: ancestor }));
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
