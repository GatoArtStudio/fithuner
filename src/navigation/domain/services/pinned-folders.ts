export const MAX_PINNED_FOLDERS = 50;

export type PinnedFolderStep = 1 | -1;

const ROOT_PATH_PATTERN = /^([A-Za-z]:)?[\\/]*$/;
const TRAILING_SEPARATORS_PATTERN = /[\\/]+$/;
const PATH_SEPARATOR_PATTERN = /[\\/]/;

export function isPinned(folders: string[], path: string): boolean {
  return folders.includes(path);
}

export function pinFolder(folders: string[], path: string): string[] {
  if (isPinned(folders, path) || folders.length >= MAX_PINNED_FOLDERS) return folders;
  return [...folders, path];
}

export function unpinFolder(folders: string[], path: string): string[] {
  if (!isPinned(folders, path)) return folders;
  return folders.filter((folder) => folder !== path);
}

export function movePinnedFolder(folders: string[], path: string, step: PinnedFolderStep): string[] {
  const index = folders.indexOf(path);
  const targetIndex = index + step;
  if (index === -1 || targetIndex < 0 || targetIndex >= folders.length) return folders;

  const moved = [...folders];
  moved[index] = folders[targetIndex];
  moved[targetIndex] = path;
  return moved;
}

export function pinnedFolderLabel(path: string): string {
  if (ROOT_PATH_PATTERN.test(path)) return path;
  const segments = path.replace(TRAILING_SEPARATORS_PATTERN, "").split(PATH_SEPARATOR_PATTERN);
  return segments[segments.length - 1];
}
