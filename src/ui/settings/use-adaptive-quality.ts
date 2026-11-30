import { useEffect, useState } from "react";

// Bounded foreground-only sample. Never persist or transmit timing or device identifiers.
export function useAdaptiveQuality(enabled: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    let last: number | null = null;
    let count = 0;
    let sum = 0;
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = null;
      count = 0;
      sum = 0;
    }
    function tick(now: number) {
      if (document.visibilityState !== "visible") {
        stop();
        return;
      }
      if (last !== null) {
        sum += Math.min(100, now - last);
        count++;
      }
      last = now;
      if (count >= 45) {
        setSlow(sum / count > 25);
        frame = 0;
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    function sample() {
      stop();
      if (document.visibilityState === "visible") frame = requestAnimationFrame(tick);
    }
    document.addEventListener("visibilitychange", sample);
    sample();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", sample);
    };
  }, [enabled]);
  return enabled && slow;
}
