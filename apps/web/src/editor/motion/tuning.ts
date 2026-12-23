/**
 * Every duration, speed and distance of the editor's motion. A spring's rate says how fast it goes
 * home: from 24 px, a rate of 70 is there within 85 ms; from 800 px, a rate of 60 within 165 ms.
 */
export const tuning = {
  /** Springs, per second. */
  rate: {
    /** The cursor and the selection's edge over a short way: in one piece. */
    short: 70,
    /** Over a longer way the side that goes first is faster than the side that follows: the smear. */
    lead: 88,
    trail: 60,
    /** Text that scrolls, and the cursor with it. */
    scroll: 52,
  },
  /** Up to here a way is short, from there on the smear grows until `long`. In px. */
  short: 60,
  long: 320,
  /** Nearer than this is there. In px. */
  settled: 0.5,
  /** No motion takes longer, whatever its springs say. */
  limitMs: 180,
  /** A motion starts as if it had begun this long ago, so its first frame already shows some of it. */
  headStartMs: 10,
  /** Between two points at which a spring is worked out. The browser fills in the rest. */
  stepMs: 10,
  /** How far text slides when it jumps by more than what was on screen. As a share of the height. */
  farScroll: 0.35,
  /** A key that waited this long for its turn means that the machine is behind. Then nothing moves until no key came for `restMs`. */
  behind: { waitedMs: 30, restMs: 500 },
  /** Above this many, cursors and pieces of a selection jump. */
  many: 60,
  /** Yanked, pasted, undone: shown, then gone. */
  flash: { holdMs: 70, fadeMs: 230 },
  /** Around the cursor when the mode changes. */
  ring: { ms: 200, growPx: 5 },
  /** Lines below a fold that opens or closes. */
  fold: { ms: 130, px: 28 },
  /** Popup, prompt and messages. */
  panel: { arriveMs: 110, leaveMs: 80, px: 4 },
  matchMs: 120,
  /** Out fast, in to land softly: for everything that is not a spring. */
  ease: "cubic-bezier(0.2, 0, 0, 1)",
} as const
