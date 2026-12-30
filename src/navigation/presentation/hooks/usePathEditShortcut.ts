import { useEffect } from "react";
import { useNavigation } from "../context/NavigationContext";

const EDIT_PATH_KEY = "l";

export function usePathEditShortcut(isBlocked: boolean) {
  const startEditingPath = useNavigation((state) => state.startEditingPath);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isBlocked || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== EDIT_PATH_KEY) return;
      event.preventDefault();
      startEditingPath();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isBlocked, startEditingPath]);
}
