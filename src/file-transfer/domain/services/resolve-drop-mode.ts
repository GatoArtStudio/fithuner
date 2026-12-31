import { connectionIdOf } from "../../../shared/locations";
import type { TransferMode } from "../entities/transfer";

export interface DropKeys {
  /** Ctrl or Cmd is held. */
  copyKey: boolean;
  /** Shift is held. */
  moveKey: boolean;
}

const LOCAL_SYSTEM = "local";

function systemOf(location: string): string {
  return connectionIdOf(location) ?? LOCAL_SYSTEM;
}

/**
 * Inside one system (the disk, or one server) a drop moves, and Ctrl copies.
 * Between different systems a drop copies, and Shift moves.
 */
export function resolveDropMode(sources: string[], targetDirectory: string, keys: DropKeys): TransferMode {
  const targetSystem = systemOf(targetDirectory);
  const isSameSystem = sources.every((source) => systemOf(source) === targetSystem);
  if (isSameSystem) return keys.copyKey ? "copy" : "move";
  return keys.moveKey && !keys.copyKey ? "move" : "copy";
}
