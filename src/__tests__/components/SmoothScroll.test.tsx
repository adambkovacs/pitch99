import { render, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SmoothScroll from "@/components/SmoothScroll";

// Hand-stepped animation frames: counts only, no wall clock.
let queue: FrameRequestCallback[] = [];
let now = 0;
let scrollY = 0;

function frame() {
  now += 16;
  const due = queue;
  queue = [];
  due.forEach((cb) => cb(now));
  return due.length;
}
const wheel = () =>
  document.body.dispatchEvent(
    new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true })
  );

describe("SmoothScroll", () => {
  beforeEach(() => {
    queue = [];
    now = 1000;
    scrollY = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => queue.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("scrollTo", (o: ScrollToOptions) => { scrollY = o.top ?? 0; });
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 3000 });
    // vitest's window fails Lenis's `instanceof Window`, so it reads these.
    Object.defineProperty(window, "clientHeight", { configurable: true, value: 768 });
    Object.defineProperty(window, "scrollHeight", { configurable: true, value: 3000 });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("requests no frames while idle and resumes on wheel without jumping", () => {
    render(<SmoothScroll>x</SmoothScroll>);
    for (let i = 0; i < 5; i++) frame();
    expect(frame()).toBe(0);

    for (let round = 0; round < 2; round++) {
      now += 5000; // long idle: the first frame must not swallow the whole animation
      const start = scrollY;
      wheel();
      expect(frame()).toBe(1);
      expect(scrollY).toBeGreaterThan(start);
      expect(scrollY).toBeLessThan(start + 100);
      let frames = 0;
      while (frame() && frames < 500) frames++;
      expect(frames).toBeLessThan(200);
      expect(scrollY).toBe(start + 100);
    }
  });
});
