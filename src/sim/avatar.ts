// The player's own look: a few choices of coat, hat, scarf, glasses and bag, drawn on the crowd's figure (src/render/
// crowd.ts) wherever the player is, and sent in presence so other players see it (src/sim/shared.ts). Plain data: the
// choices, the defaults for a late-November morning, and a packed whole number for the wire and the saved settings.

/** What each choice is: its index is what's stored and sent. */
export const COATS = ['Red', 'Navy', 'Green', 'Grey', 'Brown', 'Maroon', 'Teal', 'Cream'] as const;
export const HATS = ['None', 'Beanie', 'Flat cap', 'Cap'] as const;
export const ACCENTS = ['Red', 'Mustard', 'Blue', 'Green'] as const;   // the scarf's colour, and a beanie's
export const BAGS = ['None', 'Shoulder bag', 'Rucksack'] as const;

export interface AvatarLook {
  /** Index into COATS. */
  coat: number;
  /** Index into HATS. */
  hat: number;
  scarf: boolean;
  /** Index into ACCENTS: the scarf and the beanie. */
  accent: number;
  glasses: boolean;
  /** Index into BAGS. */
  bag: number;
}

/** A warm coat, a beanie, a scarf and a rucksack: late November. */
export const DEFAULT_AVATAR: AvatarLook = { coat: 0, hat: 1, scarf: true, accent: 1, glasses: false, bag: 2 };

const clampInt = (x: unknown, n: number, d: number): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < n ? x : d);

/** Whatever was stored or received, made into a look: each part checked, the default's where it's wrong. */
export function avatarOf(x: unknown): AvatarLook {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<AvatarLook>, d = DEFAULT_AVATAR;
  return {
    coat: clampInt(o.coat, COATS.length, d.coat), hat: clampInt(o.hat, HATS.length, d.hat), scarf: typeof o.scarf === 'boolean' ? o.scarf : d.scarf,
    accent: clampInt(o.accent, ACCENTS.length, d.accent), glasses: typeof o.glasses === 'boolean' ? o.glasses : d.glasses, bag: clampInt(o.bag, BAGS.length, d.bag),
  };
}

/** The most a packed look can be (11 bits). */
export const PACKED_MAX = (1 << 11) - 1;

/** A look as one whole number: coat (3 bits), hat (2), scarf (1), accent (2), glasses (1), bag (2). */
export function packAvatar(a: AvatarLook): number {
  return a.coat | (a.hat << 3) | ((a.scarf ? 1 : 0) << 5) | (a.accent << 6) | ((a.glasses ? 1 : 0) << 8) | (a.bag << 9);
}

/** A packed look into `out` (reused), or false when it isn't one (out of range, a choice that doesn't exist). */
export function unpackAvatar(n: unknown, out: AvatarLook): boolean {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > PACKED_MAX) return false;
  const coat = n & 7, hat = (n >> 3) & 3, accent = (n >> 6) & 3, bag = (n >> 9) & 3;
  if (coat >= COATS.length || bag >= BAGS.length) return false;
  out.coat = coat; out.hat = hat; out.scarf = ((n >> 5) & 1) === 1; out.accent = accent; out.glasses = ((n >> 8) & 1) === 1; out.bag = bag;
  return true;
}
