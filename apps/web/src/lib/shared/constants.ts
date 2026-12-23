/** Named CS2 / FACEIT values. Prefer these over unexplained literals. */

/** GOTV tick rate when the demo header omits one. */
export const DEFAULT_TICK_RATE = 64;

/**
 * Horizontal pawn speed, in units per second, above which playback and clip
 * export draw the later sample instead of blending. The limit is this speed
 * times the real tick gap, so a stride-4 step at 64 tick is 62.5 units.
 * Vertical movement does not count.
 */
export const PAWN_INTERP_MAX_SPEED = 1000;

/**
 * How often React HUD / scoreboard `tick` may change during playback.
 * The canvas rAF path reads `tickRef` at full rate.
 */
export const HUD_TICK_HZ = 10;

export const HUD_TICK_INTERVAL_MS = 1000 / HUD_TICK_HZ;

/** Competitive spawn HP (reset each round). */
export const FULL_HEALTH = 100;

/** `player_hurt.hitgroup` (CS2). Keep aligned with `crates/cs2analyzer/src/constants.rs`. */
export const HITGROUP_GENERIC = 0;
export const HITGROUP_HEAD = 1;
export const HITGROUP_CHEST = 2;
export const HITGROUP_STOMACH = 3;
export const HITGROUP_LEFT_ARM = 4;
export const HITGROUP_RIGHT_ARM = 5;
export const HITGROUP_LEFT_LEG = 6;
export const HITGROUP_RIGHT_LEG = 7;
export const HITGROUP_GEAR = 8;

export const HITGROUP_LABELS = [
  "generic",
  "head",
  "chest",
  "stomach",
  "left arm",
  "right arm",
  "left leg",
  "right leg",
  "gear",
] as const;

export function hitgroupLabel(hitgroup: number): string {
  return HITGROUP_LABELS[hitgroup] ?? HITGROUP_LABELS[HITGROUP_GENERIC];
}

/** FACEIT knife round: max freeze equipment and no gun kill. */
export const KNIFE_ROUND_MAX_EQUIPMENT = 200;

/** Average freeze equipment treated as an eco. */
export const ECO_MAX_EQUIPMENT = 2000;

/** Average freeze equipment still a force-buy (below this is not a full buy). */
export const FORCE_BUY_MAX_EQUIPMENT = 3700;

/** MR12: rounds in one half of regulation. */
export const REGULATION_ROUNDS_PER_HALF = 12;

/** MR12: both halves (12+12). */
export const REGULATION_ROUNDS = 24;

/** Competitive 5v5 roster size per side. */
export const COMPETITIVE_PLAYERS_PER_SIDE = 5;

/** First 1-based round number of overtime. */
export const FIRST_OVERTIME_ROUND = 25;

/**
 * Tournament `mp_overtime_startmoney` (12500). Same string as Rust
 * `CONVAR_DEFAULTS`. The economy view uses this for an overtime round.
 */
export const OVERTIME_START_MONEY = 12500;

/** Radar map PNG desaturate: 0 = original color, 1 = full gray. */
export const RADAR_GRAY_MIN = 0;
export const RADAR_GRAY_MAX = 1;
/** Shipped look: HSV-style desaturate on the map PNG only. */
export const DEFAULT_RADAR_GRAY = 1;

/** Floor for the user-settings series drop cap. */
export const SERIES_MIN_FILES = 2;

/** Shipped default GOTV files in one habits series (Preferences default). */
export const SERIES_MAX_FILES = 12;

/** Hard ceiling for the user-settings series drop cap. */
export const SERIES_MAX_FILES_HARD = 24;

/** Soft UI warning when the series drop cap is set above this (RAM). */
export const SERIES_MAX_FILES_SOFT_WARN = SERIES_MAX_FILES;

export function seriesRamWarning(): string {
  return `More than ${SERIES_MAX_FILES_SOFT_WARN} demos at once can use a lot of RAM.`;
}

/** Hard cap for one dropped demo so a huge file fails before WASM (1 GiB). */
export const DEMO_MAX_BYTES = 1024 * 1024 * 1024;

/** Bytes read to classify a drop (gzip / Source 1 / CS2 magic). */
export const DEMO_MAGIC_BYTES = 8;

/** Concurrent WASM parse workers (queue the rest). */
export const PARSE_POOL_MAX = 3;

/** Floor for the user-settings parse worker cap. */
export const PARSE_POOL_MIN = 1;

/** Hard ceiling for the user-settings parse worker cap (hw clamp is at use). */
export const PARSE_POOL_HARD_MAX = 8;

/** Soft UI warning when the parse pool is set above this (RAM). */
export const PARSE_POOL_SOFT_WARN = 4;

/** Allowed demo playback rates in the viewer. */
export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const;

export const DEFAULT_PLAYBACK_SPEED = 1;

/** Habits overlay: default seconds after freeze end when round length is unknown. */
export const SERIES_HABITS_WINDOW_SECONDS = 20;

/** Habits overlay trail window clamp when round length is known. */
export const SERIES_HABITS_WINDOW_MIN_SECONDS = 5;
export const SERIES_HABITS_WINDOW_MAX_SECONDS = 60;

/**
 * Spare width, in CSS pixels, before a split aggregated round row returns to one line.
 * About one chip wide, and larger than the thin scrollbar, so the row does not flap
 * when that scrollbar appears or disappears.
 */
export const AGGREGATED_ROUND_ROW_SPLIT_HYSTERESIS_PX = 24;

/**
 * Aggregated Overall: merge overlapping samples within this world-unit radius.
 * ~2–3 player widths / a tight corridor so spawn scatter stays one trunk.
 * Preferences clamp: PATH_BRANCH_MERGE_MIN … PATH_BRANCH_MERGE_MAX.
 */
export const PATH_BRANCH_MERGE_DISTANCE = 256;
export const PATH_BRANCH_MERGE_MIN = 64;
export const PATH_BRANCH_MERGE_MAX = 1024;

/** Overall resample step along each run (world units), smaller than merge distance. */
export const PATH_BRANCH_STEP_DISTANCE = 192;
export const PATH_BRANCH_STEP_MIN = 32;
export const PATH_BRANCH_STEP_MAX = 768;
/** Step stays at least this many world units below merge after clamp. */
export const PATH_BRANCH_STEP_GAP = 32;

/** Hide Overall forks taken by fewer than this share of scoped runs. */
export const PATH_BRANCH_MIN_SHARE = 0.05;
export const PATH_BRANCH_MIN_SHARE_MIN = 0;
/** 25% — hiding more than a quarter of forks is rarely useful. */
export const PATH_BRANCH_MIN_SHARE_MAX = 0.25;

/** Integer percent scale for Overall labels (`25% (5/20)`). */
export const PATH_BRANCH_PERCENT_SCALE = 100;

/** First-wave util multiset window after freeze (util-set chips). */
export const SERIES_FIRST_WAVE_SECONDS = 8;

/**
 * How often to sample alive positions when tallying layout-group hits.
 * Groups are whole sites (A / Mid / Outside), so one second is enough.
 */
export const SERIES_GROUP_HIT_STEP_SECONDS = 1;

/** Min matching Steam IDs to merge "X" and "Team X" roster aliases. */
export const SERIES_TEAM_MERGE_MIN_STEAM_OVERLAP = 3;

/** Overtime side-swap block length. */
export const OVERTIME_BLOCK_ROUNDS = 3;

/** One overtime is two MR3 blocks (CT and T). */
export const OVERTIME_PERIOD_ROUNDS = OVERTIME_BLOCK_ROUNDS * 2;

/**
 * Synthetic Steam IDs for GOTV / offline bots (`m_steamID == 0`).
 * Identity is `BOT_STEAM_ID_BASE + CCSPlayerController` entity index.
 * Keep aligned with `crates/cs2analyzer/src/constants.rs`.
 */
export const BOT_STEAM_ID_BASE = 0xb0700000;

/** Controller-index span reserved for synthetic bot ids (safe JS integers). */
export const BOT_STEAM_ID_SPAN = 0x10000;

/** True for parser-assigned bot identities, never for a human SteamID64. */
export function isBotSteamId(steamId: number): boolean {
  return steamId >= BOT_STEAM_ID_BASE && steamId < BOT_STEAM_ID_BASE + BOT_STEAM_ID_SPAN;
}

/** KAST / trade window: teammate kills the attacker. */
export const TRADE_SECONDS = 5;

/**
 * Competitive defuse-map round length (`mp_roundtime_defuse`, 1:55).
 * The HUD uses `Round.round_time_s` when the demo carried `m_iRoundTime`.
 */
export const ROUND_TIME_DEFUSE_S = 115;

/** C4 fuse after plant. */
export const BOMB_SECONDS = 40;

/** C4 arm time (hold E). GOTV completed plants are ~3.12s. */
export const PLANT_SECONDS = 3.2;

export const DEFUSE_WITH_KIT_SECONDS = 5;
export const DEFUSE_WITHOUT_KIT_SECONDS = 10;

/** Blind duration below this is ignored in review notes. */
export const MIN_REVIEW_FLASH_SECONDS = 0.4;

/** Loose C4 radar ping (cycles per second). */
export const LOOSE_C4_PULSE_HZ = 1.4;

/** Full cover before a smoke thins out. The cloud is gone at `SMOKE_DURATION_SECONDS`. */
export const SMOKE_SECONDS = 18;
/** Dissipating tail. CS2 stays opaque for ~18s, then fades over ~4s. */
export const SMOKE_FADE_SECONDS = 4;
/**
 * `smokegrenade_detonate` to `smokegrenade_expired` when the demo omits the expire.
 * Keep aligned with `crates/cs2analyzer/src/constants.rs`.
 */
export const SMOKE_DURATION_SECONDS = SMOKE_SECONDS + SMOKE_FADE_SECONDS;
export const MOLOTOV_SECONDS = 7;
export const HE_DECOY_SECONDS = 0.5;
export const FLASH_POP_SECONDS = 0.4;

/** Full-face CS2 flash; scales the radar countdown dial around a blinded pawn. */
export const FLASH_FULL_SECONDS = 5.47;

/**
 * Pawn `m_flFlashDuration` often snaps to the full overlay (~5.1–5.47s) even on
 * a weak pop. `player_blind` can repeat the same band for every marked pawn.
 * Radar and Utility ignore this band; they use shorter samples only.
 */
/** Wide enough that `4.95.toFixed(1) === "5.0"` leftover snaps are excluded. */
export const FLASH_OVERLAY_SLACK_SECONDS = 0.57;
export const FLASH_OVERLAY_SPIKE_SECONDS = FLASH_FULL_SECONDS - FLASH_OVERLAY_SLACK_SECONDS;

/**
 * How long after detonate a blind may still be attributed to that flash.
 * GOTV can deliver `player_blind` after the projectile `end_tick`; this is not
 * the 5.47s overlay — leftover duration samples later in the round are a
 * different flash (or a dead pawn still reporting).
 */
export const FLASH_BLIND_ATTRIBUTION_SECONDS = 2;

/**
 * A later flash may take a victim only when duration jumps by more than this
 * after that flash’s detonate. Smaller steps are leftover decay / re-reports.
 * Overlay snaps and remaining time from an earlier attributed peak are not a
 * new onset — radar “still yellow” is not “blinded by this throw”.
 */
export const FLASH_ONSET_RISE_SECONDS = 0.2;

/** How long an HE/flash pop stays drawn after detonate. */
export const HE_BURST_SECONDS = 0.55;
export const FLASH_BURST_SECONDS = 0.35;

/** World-unit gap: nades farther than this are different sites. */
export const NADE_SITE_SEPARATION = 2000;

/** World-unit gap: execute pulses farther than this stay separate. */
export const PULSE_SITE_SEPARATION = 2400;

/** Radar pixels: a landing this close to a drawn callout still counts as near it. */
export const CALLOUT_NEAR_RADIUS = 80;

/** Nearest callout stands alone if it is within this fraction of the next. */
export const CALLOUT_CLOSEST_RATIO = 0.7;

/** Max neighbors listed as "between X, Y, Z". */
export const CALLOUT_BETWEEN_MAX = 3;

/** Seconds after freeze before we look for a T site take. */
export const T_PUSH_DELAY_SECONDS = 8;

/** How often to sample T positions while hunting a take. */
export const T_PUSH_STEP_SECONDS = 2;

/** Alive Ts that must still be grouped to count as a take. */
export const T_PUSH_MIN_PLAYERS = 3;

/** Max average distance from the T centroid (world units). */
export const T_PUSH_MAX_SPREAD = 1100;

/** How far the T centroid must travel from freeze (world units). */
export const T_PUSH_MIN_MOVED = 750;

/** Seconds of playback kept after an Action beat. */
export const ACTION_HIGHLIGHT_SECONDS = 8;

/** Kill-feed rows stay this long. */
export const KILL_FEED_SECONDS = 10;

/** Spectator last-hit line stays this long after the enemy hurt. */
export const LAST_HIT_SECONDS = 4;

/** Max kill-feed rows shown at once. */
export const KILL_FEED_MAX_ROWS = 6;

/** Saved-note cards per page on the home screen. */
export const SAVED_NOTES_PAGE_SIZE = 5;

export const SAVED_NOTES_PAGE_SIZE_MIN = 3;
export const SAVED_NOTES_PAGE_SIZE_MAX = 20;

/** Skip a kill line when attacker and victim are closer than this (world units). */
export const KILL_LINE_MIN_LENGTH = 24;

/** Round-clock marks on the scrubber (seconds after freeze). */
export const ROUND_TIMELINE_STEP_SECONDS = 10;

/** GOTV beat after bomb/win before the next round's freeze (round_out ~5s). */
export const ROUND_POST_ROUND_MAX_SECONDS = 5;

/** World units: skip pen samples closer than this (keep letter-sized strokes). */
export const PEN_MIN_SAMPLE_DISTANCE = 4;

/** How far interior pen points slide toward their neighbors (0–1). */
export const PEN_SMOOTH_AMOUNT = 0.2;

/** How long a Moment overlay stays on the radar by default. */
export const NOTE_MOMENT_SECONDS = 5;

/** Shortest Moment window the Notes tab will store. */
export const NOTE_MOMENT_MIN_SECONDS = 0.5;

/** Longest default Moment length stored in user settings. */
export const NOTE_MOMENT_MAX_SECONDS = 60;

/** Start/end stepper increment in the Notes tab. */
export const NOTE_MOMENT_STEP_SECONDS = 1;

/** Longest overlay group name stored on a stroke. */
export const NOTE_GROUP_NAME_MAX = 40;

/** Same cap for callout groups in the layout editor / Util chips. */
export const LAYOUT_GROUP_NAME_MAX = NOTE_GROUP_NAME_MAX;

/** Default name when squashing pens/arrows into one list row. */
export const NOTE_LAYER_NAME = "Drawings";

/** Default label for a timeline bookmark. */
export const NOTE_BOOKMARK_TITLE = "Bookmark";

/** Radar text label max width (screen px) when the box has not been resized. */
export const NOTE_TEXT_MAX_WIDTH = 160;

/** Smallest text editor / label box (screen px). */
export const NOTE_TEXT_MIN_WIDTH = 128;
export const NOTE_TEXT_MIN_HEIGHT = 40;

/** Screen px before a text-note press counts as a move, not a click. */
export const NOTE_TEXT_DRAG_PX = 4;

/** Undo stack depth for drawings. */
export const DRAW_HISTORY_LIMIT = 80;

/** Merge rapid playbook note edits (a drag) into one undo step. */
export const DRAW_HISTORY_COALESCE_MS = 400;

/** Debounce before writing the review overlay to IndexedDB. */
export const PROJECT_SAVE_DEBOUNCE_MS = 400;

/** Side panel: current layout is the floor; drag left to grow (CSS px). */
export const SIDEBAR_MIN_WIDTH = 400;
export const SIDEBAR_DEFAULT_WIDTH = 480;
export const SIDEBAR_MAX_WIDTH = 640;

/** Playbook directory tree (rightmost). */
export const PLAYBOOK_TREE_MIN_WIDTH = 200;
export const PLAYBOOK_TREE_DEFAULT_WIDTH = 260;
export const PLAYBOOK_TREE_MAX_WIDTH = 420;
export {
  PLAYBOOK_TREE_WIDTH_STORAGE_KEY,
  PLAYBOOK_DETAIL_WIDTH_STORAGE_KEY,
  LAYOUTS_SIDEBAR_WIDTH_STORAGE_KEY,
} from "./storageKeys";

/** How many playbooks the snapshot picker remembers as recent. */
export const SNAPSHOT_RECENT_MAX = 8;

/** Playbook strat data panel (left of the tree). */
export const PLAYBOOK_DETAIL_MIN_WIDTH = 280;
export const PLAYBOOK_DETAIL_DEFAULT_WIDTH = 360;
export const PLAYBOOK_DETAIL_MAX_WIDTH = 560;

/** Layouts editor callout panel. */
export const LAYOUTS_SIDEBAR_MIN_WIDTH = 280;
export const LAYOUTS_SIDEBAR_DEFAULT_WIDTH = 360;
export const LAYOUTS_SIDEBAR_MAX_WIDTH = 560;

/** Leave at least this much of `.stage` for the radar while resizing. */
export const RADAR_MIN_WIDTH = 360;

/** CS2 round-win reason codes (`m_iRoundWinStatus` / game events). */
export const WIN_REASON_BOMB = 1;
export const WIN_REASON_DEFUSE = 7;
export const WIN_REASON_CT_ELIM = 8;
export const WIN_REASON_T_ELIM = 9;
export const WIN_REASON_DRAW = 10;
export const WIN_REASON_TIME = 12;
export const WIN_REASON_T_SURRENDER = 17;
export const WIN_REASON_CT_SURRENDER = 18;

/**
 * Match rating (proprietary, whiskeyo): z-score pillars, then 5.25 + 2.10 × z_total.
 * Floor 1.00, no ceiling. Keep aligned with `.demos/rating/rating.py` v8_unclipped.
 */
export const RATING_KD_DIFF_STD = 0.3;
export const RATING_ADR_MEAN = 75;
export const RATING_ADR_STD = 18;
export const RATING_FIREPOWER_KD_WEIGHT = 0.6;
export const RATING_FIREPOWER_ADR_WEIGHT = 0.4;

export const RATING_ENTRY_DIFF_STD = 0.12;
export const RATING_MULTI_2K_WEIGHT = 1;
export const RATING_MULTI_3K_WEIGHT = 2.5;
export const RATING_MULTI_4K_WEIGHT = 5;
export const RATING_MULTI_5K_WEIGHT = 8;
export const RATING_MULTI_MEAN = 0.25;
export const RATING_MULTI_STD = 0.2;
export const RATING_IMPACT_ENTRY_WEIGHT = 0.5;
export const RATING_IMPACT_MULTI_WEIGHT = 0.5;

export const RATING_KAST_MEAN = 70;
export const RATING_KAST_STD = 12;
export const RATING_TRADE_RATE_MEAN = 0.35;
export const RATING_TRADE_RATE_STD = 0.15;
export const RATING_UDPR_SCALE = 10;
export const RATING_UTIL_MEAN = 0.7;
export const RATING_UTIL_STD = 0.4;
export const RATING_SUPPORT_KAST_WEIGHT = 0.5;
export const RATING_SUPPORT_TRADE_WEIGHT = 0.3;
export const RATING_SUPPORT_UTIL_WEIGHT = 0.2;

export const RATING_CLUTCH_1V1_WEIGHT = 1;
export const RATING_CLUTCH_1V2_WEIGHT = 2;
export const RATING_CLUTCH_1V3_WEIGHT = 3.5;
export const RATING_CLUTCH_1V4_WEIGHT = 5.5;
export const RATING_CLUTCH_1V5_WEIGHT = 8;
export const RATING_CLUTCH_STD = 0.06;
export const RATING_OBJ_PLANT_WEIGHT = 0.8;
export const RATING_OBJ_DEFUSE_WEIGHT = 1.2;
export const RATING_OBJ_MEAN = 0.1;
export const RATING_OBJ_STD = 0.1;
export const RATING_CLUTCH_PILLAR_CLUTCH_WEIGHT = 0.7;
export const RATING_CLUTCH_PILLAR_OBJ_WEIGHT = 0.3;

export const RATING_PILLAR_FIREPOWER_WEIGHT = 0.45;
export const RATING_PILLAR_IMPACT_WEIGHT = 0.25;
export const RATING_PILLAR_SUPPORT_WEIGHT = 0.18;
export const RATING_PILLAR_CLUTCH_WEIGHT = 0.12;
export const RATING_CENTER = 5.25;
export const RATING_Z_SCALE = 2.1;
export const RATING_FLOOR = 1;
/** Designed rating spread (σ) around `RATING_CENTER`. */
export const RATING_SPREAD_STD = 1.7;
/** Printed 1–10 chart high; unclipped lines can print above this. */
export const RATING_CHART_HIGH = 10;
/** Right edge of the rating-range graph (outstanding tail). */
export const RATING_GRAPH_MAX = 12;

export function tickRate(replay: { header: { tick_rate: number } }): number {
  return replay.header.tick_rate || DEFAULT_TICK_RATE;
}

/** CS2 buy menu prices. Keep aligned with `crates/cs2analyzer/src/constants.rs`. */
export const COST_GLOCK = 200;
export const COST_USP = 200;
export const COST_P2000 = 200;
export const COST_ELITE = 300;
export const COST_P250 = 300;
export const COST_TEC9 = 500;
export const COST_FIVESEVEN = 500;
export const COST_CZ75 = 500;
export const COST_DEAGLE = 700;
export const COST_REVOLVER = 600;
export const COST_MAC10 = 1050;
export const COST_MP9 = 1250;
export const COST_MP7 = 1500;
export const COST_MP5SD = 1500;
export const COST_UMP45 = 1200;
export const COST_P90 = 2350;
export const COST_BIZON = 1400;
export const COST_GALIL = 1800;
export const COST_FAMAS = 2050;
export const COST_AK47 = 2700;
export const COST_M4A4 = 2900;
export const COST_M4A1S = 2900;
export const COST_SSG08 = 1700;
export const COST_AUG = 3300;
export const COST_SG553 = 3000;
export const COST_AWP = 4750;
export const COST_SCAR20 = 5000;
export const COST_G3SG1 = 5000;
export const COST_NOVA = 1050;
export const COST_XM1014 = 2000;
export const COST_MAG7 = 1300;
export const COST_SAWEDOFF = 1100;
export const COST_M249 = 5200;
export const COST_NEGEV = 1700;
export const COST_TASER = 200;
export const COST_HE = 300;
export const COST_FLASH = 200;
export const COST_SMOKE = 300;
export const COST_MOLLY = 400;
export const COST_INC = 500;
export const COST_DECOY = 50;
export const COST_KEVLAR = 650;
export const COST_HELMET = 350;
export const COST_DEFUSER = 400;

/** Host playback heartbeats while a live room is playing. Immediate sends cover play, pause, seek, round, and speed. */
export const LIVE_PLAYBACK_HEARTBEAT_MS = 750;

/** Guest follow ignores host ticks closer than this while both clocks are playing. */
export const LIVE_PLAYBACK_DRIFT_TICKS = 32;

/** Recent live-room chat lines kept in the analyzer (matches the API). */
export const LIVE_MAX_CHAT_MESSAGES = 200;

export const LIVE_MAX_CHAT_TEXT_LEN = 500;

/** How long a live map ping stays on the radar. */
export const LIVE_PING_LINGER_MS = 4000;

/** Live rooms accept playback speeds in this inclusive range (matches the API). */
export const LIVE_MIN_PLAYBACK_SPEED = 0.25;
export const LIVE_MAX_PLAYBACK_SPEED = 8;

/** Cap drawings forwarded to a live room (matches the API). */
export const LIVE_MAX_DRAWINGS = 64;
