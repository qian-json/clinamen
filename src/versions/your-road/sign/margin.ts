/** What a sign allows for, so it still works for a real person on a bad day. */

/** About the time it takes to get on the brake when something really surprises you, in seconds (Green, 2000). */
export const REACTION = 1.5;
/** Ice this much slicker than it looks. */
const SLICKER = 0.02;
/** Nobody measured ice much slicker than this, so the sign doesn't allow for it either. */
const SLICKEST = 0.05;

/** The ice a sign is worked out for: a bit worse than it looks. */
export const worseThan = (grip: number): number => Math.max(Math.min(grip, SLICKEST), grip - SLICKER);
