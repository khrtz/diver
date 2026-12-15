import type { Transition } from "framer-motion";

/* Spring presets — used app-wide so transitions feel coherent. snappy is for
 * direct-manipulation responses (drag-drop snap, selection ring); gentle is
 * for entering/exiting panels and overlays. */
export const spring = {
  snappy: { type: "spring", stiffness: 520, damping: 38 } as Transition,
  gentle: { type: "spring", stiffness: 340, damping: 32 } as Transition,
  wobbly: { type: "spring", stiffness: 220, damping: 18 } as Transition,
} as const;

/* Material-style cubic curves. Use ease.out for most enters, ease.in for
 * exits, ease.standard when shape is more important than direction.
 *
 * `apple` is Apple's signature spring-like cubic — fast at the start,
 * gently decelerating with NO overshoot. Used for tile hover and selection
 * affordances so the UI reads as "smooth" rather than "bouncy". The
 * `appleSoft` variant is even softer, suitable for entering elements. */
export const ease = {
  out: [0.22, 1, 0.36, 1],
  in: [0.55, 0, 0.65, 0.4],
  standard: [0.4, 0, 0.2, 1],
  apple: [0.32, 0.72, 0, 1],
  appleSoft: [0.16, 1, 0.3, 1],
} as const;

/* Common duration tokens (in seconds) — keep them tight so the UI feels
 * responsive. `hover` is calibrated to feel weightless on tile lifts. */
export const duration = {
  fast: 0.12,
  base: 0.18,
  slow: 0.28,
  hover: 0.24,
  tap: 0.16,
} as const;

/* Helper: pick spring vs reduced-motion stub based on a flag from the hook. */
export function reducedSpring(reduced: boolean, preset: Transition): Transition {
  return reduced ? { duration: 0.01 } : preset;
}
