/** Swallows the click that follows a drag, so releasing a drag does not also activate what it ended on. */
export function suppressNextClick() {
  const swallow = (event: MouseEvent) => event.stopPropagation();
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}
