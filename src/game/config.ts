/** Shared world dimensions. Units are metres, seconds and metres/second. */
export const STEP = 1 / 120;
export const LANES = 4;
export const LANE_W = 3.5;
export const ROAD_HALF = (LANES * LANE_W) / 2;
/** How far the player's centre may move sideways before scraping the rail. */
export const PLAYER_LIMIT = ROAD_HALF - 0.55;
export const WALL_X = 13;

export const CHUNK_LEN = 40;
export const CHUNKS = 12;
/** Every repeating road pattern must divide this so the shader scroll can wrap. */
export const SCROLL_PERIOD = CHUNK_LEN * CHUNKS;

export const MAX_TRAFFIC = 14;
export const KMH = 3.6;

export const PLAYER_HALF_W = 1.0;
export const PLAYER_HALF_L = 2.2;

export const laneX = (lane: number): number => (lane - (LANES - 1) / 2) * LANE_W;

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
