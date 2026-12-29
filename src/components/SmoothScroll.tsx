"use client";

import { useEffect } from "react";
import Lenis from "lenis";

export default function SmoothScroll({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });

    let rafId = 0;
    function raf(time: number) {
      lenis.raf(time);
      rafId = lenis.isScrolling === "smooth" ? requestAnimationFrame(raf) : 0;
    }

    // Lenis has no idle sleep (its autoRaf never stops), so frames run only
    // while a smooth scroll is in flight. Only wheel input starts one here;
    // touch, keyboard, anchors and window.scrollTo scroll natively. A future
    // lenis.scrollTo() caller would also have to wake this loop.
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      lenis.on("virtual-scroll", () => {
        if (rafId) return;
        // Forget the time slept, or the first frame would jump to the target.
        lenis.time = performance.now() - 16;
        rafId = requestAnimationFrame(raf);
      });
    }

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  return <div>{children}</div>;
}
