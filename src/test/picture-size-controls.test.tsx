import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PictureAdjustmentControls } from "@/components/picture-adjustment-controls";

afterEach(cleanup);

describe("fine picture size adjustments", () => {
  it("increases size by only one percent per click", () => {
    const change = vi.fn();
    render(<PictureAdjustmentControls value={{ zoom: 100 }} onChange={change} />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom picture in" }));
    expect(change).toHaveBeenCalledWith({ x: 0, y: 0, zoom: 101 });
  });
  it("decreases size by only one percent per click", () => {
    const change = vi.fn();
    render(<PictureAdjustmentControls value={{ zoom: 100 }} onChange={change} />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom picture out" }));
    expect(change).toHaveBeenCalledWith({ x: 0, y: 0, zoom: 99 });
  });
  it("accepts single-percent slider adjustments without changing position", () => {
    const change = vi.fn();
    render(<PictureAdjustmentControls value={{ x: 5, y: -2, zoom: 100 }} onChange={change} />);
    fireEvent.change(screen.getByRole("slider", { name: "Picture zoom" }), { target: { value: "101" } });
    expect(change).toHaveBeenCalledWith({ x: 5, y: -2, zoom: 101 });
  });
});