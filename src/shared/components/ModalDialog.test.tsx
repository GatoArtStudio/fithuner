import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ModalDialog } from "./ModalDialog";

function Harness({ onClose }: { onClose: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open
      </button>
      {isOpen && (
        <ModalDialog
          title="Sample"
          onClose={() => {
            onClose();
            setIsOpen(false);
          }}
        >
          <button type="button">First</button>
          <button type="button">Second</button>
        </ModalDialog>
      )}
    </>
  );
}

describe("ModalDialog", () => {
  it("names the dialog by its title", () => {
    render(<ModalDialog title="Sample" onClose={vi.fn()}>body</ModalDialog>);
    expect(screen.getByRole("dialog", { name: "Sample" })).toBeTruthy();
  });

  it("moves focus into the dialog and gives it back when it closes", () => {
    render(<Harness onClose={vi.fn()} />);
    const opener = screen.getByRole("button", { name: "Open" });
    opener.focus();

    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "First" }));

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(document.activeElement).toBe(opener);
  });

  it("closes on Escape and stops the key from reaching the page", () => {
    const onClose = vi.fn();
    const pageListener = vi.fn();
    window.addEventListener("keydown", pageListener);
    try {
      render(<ModalDialog title="Sample" onClose={onClose}>body</ModalDialog>);

      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(pageListener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", pageListener);
    }
  });

  it("keeps Tab inside the dialog", () => {
    render(<Harness onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog");
    const first = screen.getByRole("button", { name: "First" });
    const second = screen.getByRole("button", { name: "Second" });

    second.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(second);
  });

  it("starts on the element marked as the initial focus", () => {
    render(
      <ModalDialog title="Sample" onClose={vi.fn()}>
        <button type="button">Plain</button>
        <button type="button" data-initial-focus="">
          Marked
        </button>
      </ModalDialog>,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Marked" }));
  });
});
