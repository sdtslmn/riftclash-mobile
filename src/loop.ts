/**
 * Fixed-timestep accumulator. Returns how many simulation ticks to run for this
 * frame and the leftover time. Caps catch-up so a backgrounded tab does not spiral.
 */
export function advance(acc: number, dtMs: number, tickMs: number, maxTicks: number): { ticks: number; acc: number } {
  acc += Math.max(0, dtMs);
  let ticks = Math.floor(acc / tickMs);
  if (ticks > maxTicks) {
    ticks = maxTicks;
    acc = 0;
  } else {
    acc -= ticks * tickMs;
  }
  return { ticks, acc };
}
