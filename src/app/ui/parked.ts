/** True while someone is driving. The map's own work waits then, so the road never stutters under them. */
export const someone = { driving: false };

/** Resolves at once, unless someone is driving. Then it's when they're back. */
export async function parked(): Promise<void> {
  while (someone.driving) await new Promise((next) => setTimeout(next, 250));
}
