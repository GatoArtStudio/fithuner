import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThemePicker } from "./ThemePicker";

function renderPicker(onChange = vi.fn()) {
  render(<ThemePicker label="Theme" description="Choose how it looks." value="system" onChange={onChange} />);
  return onChange;
}

describe("ThemePicker", () => {
  it("offers every theme as a radio in one group", () => {
    renderPicker();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(11);
    expect(new Set(radios.map((radio) => radio.getAttribute("name"))).size).toBe(1);
    expect(screen.getByRole("radio", { name: "Tokyo Night" })).toBeTruthy();
  });

  it("reports the theme id of the chosen option", () => {
    const onChange = renderPicker();

    fireEvent.click(screen.getByRole("radio", { name: "Catppuccin Mocha" }));

    expect(onChange).toHaveBeenCalledWith("catppuccinMocha");
  });

  it("marks the chosen theme with more than color", () => {
    renderPicker();

    const chosen = screen.getByRole("radio", { name: "Follow system" });

    expect((chosen as HTMLInputElement).checked).toBe(true);
    expect(chosen.closest("label")?.querySelector("svg")).not.toBeNull();
  });

  it("hides the samples from assistive technology", () => {
    const { container } = render(
      <ThemePicker label="Theme" description="Choose how it looks." value="dark" onChange={vi.fn()} />,
    );

    const samples = container.querySelectorAll('[aria-hidden="true"][class*="sample"]');
    expect(samples).toHaveLength(11);
  });
});
