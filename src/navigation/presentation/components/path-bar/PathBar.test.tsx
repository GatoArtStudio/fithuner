import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createNavigationStore } from "../../../application/stores/navigation-store";
import { NavigationProvider } from "../../context/NavigationContext";
import { PathBar, type PathSubmitOutcome } from "./PathBar";

const CURRENT_PATH = "/home/user/docs";

function renderPathBar(outcome: PathSubmitOutcome = { kind: "opened" }) {
  const navigationStore = createNavigationStore({ openDirectory: vi.fn(async (path?: string) => path ?? null) });
  const onSubmit = vi.fn(async (): Promise<PathSubmitOutcome> => outcome);
  const onFinished = vi.fn();
  render(
    <NavigationProvider store={navigationStore}>
      <PathBar currentPath={CURRENT_PATH} onSubmit={onSubmit} onFinished={onFinished} />
    </NavigationProvider>,
  );
  return { navigationStore, onSubmit, onFinished };
}

function startEditing(navigationStore: ReturnType<typeof createNavigationStore>) {
  act(() => navigationStore.getState().startEditingPath());
  return screen.getByRole("textbox", { name: "Path" }) as HTMLInputElement;
}

describe("PathBar", () => {
  it("shows the breadcrumbs of the current folder", () => {
    renderPathBar();

    expect(screen.getByRole("button", { name: "docs" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Path" })).toBeNull();
  });

  it("starts editing with the whole path selected when the empty area is clicked", () => {
    const { navigationStore } = renderPathBar();

    fireEvent.click(document.querySelector("[class*='emptyArea']") as Element);

    const input = screen.getByRole("textbox", { name: "Path" }) as HTMLInputElement;
    expect(input.value).toBe(CURRENT_PATH);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(CURRENT_PATH.length);
    expect(navigationStore.getState().isEditingPath).toBe(true);
  });

  it("selects the whole text again when editing starts while it is already open", () => {
    const { navigationStore } = renderPathBar();
    const input = startEditing(navigationStore);
    input.setSelectionRange(2, 4);

    act(() => navigationStore.getState().startEditingPath());

    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it("submits the text on Enter and leaves the field to the caller", async () => {
    const { navigationStore, onSubmit, onFinished } = renderPathBar();
    const input = startEditing(navigationStore);
    fireEvent.change(input, { target: { value: "/home" } });

    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledWith("/home", navigationStore.getState().pathEditId);
    await act(async () => undefined);
    expect(navigationStore.getState().isEditingPath).toBe(false);
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("ignores a second Enter while the first one is being checked", async () => {
    const { navigationStore, onSubmit } = renderPathBar();
    const input = startEditing(navigationStore);
    onSubmit.mockImplementation(() => new Promise<PathSubmitOutcome>(() => undefined));

    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("shows a failure under the bar, links it to the field and clears it when typing", async () => {
    const { navigationStore, onFinished } = renderPathBar({ kind: "failed", message: "This folder does not exist" });
    const input = startEditing(navigationStore);

    fireEvent.keyDown(input, { key: "Enter" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("This folder does not exist");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
    expect(document.activeElement).toBe(input);
    expect(onFinished).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "/home" } });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });

  it("does not show an old failure when a navigation ended the edit and editing starts again", async () => {
    const { navigationStore } = renderPathBar({ kind: "failed", message: "This folder does not exist" });
    fireEvent.keyDown(startEditing(navigationStore), { key: "Enter" });
    await screen.findByRole("alert");

    await act(() => navigationStore.getState().navigateTo("/home"));
    startEditing(navigationStore);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("cancels on Escape, restores the breadcrumbs and gives the focus back to the file list", () => {
    const { navigationStore, onFinished } = renderPathBar();
    const input = startEditing(navigationStore);

    fireEvent.keyDown(input, { key: "Escape" });

    expect(navigationStore.getState().isEditingPath).toBe(false);
    expect(screen.queryByRole("textbox", { name: "Path" })).toBeNull();
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("cancels when the focus moves to another element, but keeps the text when only the window loses focus", () => {
    const { navigationStore, onFinished } = renderPathBar();
    const input = startEditing(navigationStore);

    fireEvent.blur(input);
    expect(navigationStore.getState().isEditingPath).toBe(true);

    const other = document.createElement("button");
    document.body.appendChild(other);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    act(() => other.focus());

    expect(navigationStore.getState().isEditingPath).toBe(false);
    expect(onFinished).not.toHaveBeenCalled();
    other.remove();
    vi.restoreAllMocks();
  });

  it("stops the key events of the field from reaching the window", () => {
    const { navigationStore } = renderPathBar();
    const input = startEditing(navigationStore);
    const windowListener = vi.fn();
    window.addEventListener("keydown", windowListener);

    fireEvent.keyDown(input, { key: "Delete" });
    window.removeEventListener("keydown", windowListener);

    expect(windowListener).not.toHaveBeenCalled();
  });
});
