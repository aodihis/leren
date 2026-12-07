import { toast } from "@leren/ui";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

/**
 * The router scrolls to the top after each navigation, and jsdom reports that `scrollTo` is not
 * implemented. Replacing it with a no-op keeps the test output free of that noise.
 */
vi.stubGlobal("scrollTo", vi.fn());

/**
 * The one-time-code input probes the page with `elementFromPoint` to detect password-manager
 * badges, and jsdom does not implement it. Reporting that no element is at the point is what a
 * browser without such a badge reports.
 */
document.elementFromPoint = () => null;

/**
 * Radix measures a switch with a `ResizeObserver`, and jsdom does not implement it. This observer
 * never reports a size, which is what a browser reports for an element that has no layout.
 */
vi.stubGlobal(
  "ResizeObserver",
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

/**
 * The toaster reads the colour scheme with `matchMedia`, and jsdom does not implement it. This
 * query never matches and never changes, which is what a browser reports for a light scheme.
 */
window.matchMedia = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
});

/**
 * ProseMirror measures the selection with `getClientRects` when it scrolls the cursor into view,
 * and jsdom does not implement it. Reporting no rectangles is what a browser reports for a node
 * that has no layout.
 */
function stubLayoutMeasurements() {
  const noRectangles = { length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] };

  Range.prototype.getClientRects = () => noRectangles;

  Range.prototype.getBoundingClientRect = () => new DOMRect();

  Element.prototype.getClientRects = () => noRectangles;
}

stubLayoutMeasurements();

/**
 * Unmounts the rendered components after each test, because Testing Library registers this only
 * when the runner exposes global hooks. It also dismisses the toasts, which live in a store outside
 * React, so that the next toaster does not show them again.
 */
afterEach(() => {
  cleanup();
  toast.dismiss();
});
