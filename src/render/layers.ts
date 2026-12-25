/** What only one kind of camera draws. All else lies on layer 0 of three.js, which every camera draws. */
/** Only the player's own view: what mirrors do without, and lists filled for that view. */
export const DIRECT = 1;
/** Only the mirrors: lists filled for the view behind the car. */
export const BEHIND = 2;
/** The cabin, for the inside mirror. */
export const CABIN = 3;
