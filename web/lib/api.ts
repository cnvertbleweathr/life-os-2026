/**
 * lib/api.ts — typed client for the ONS FastAPI backend.
 *
 * Every type here reflects the CONFIRMED response shapes from
 * API_STATE_REFERENCE.md (verified 2026-06-19 against live data).
 * Types added for the Almanac UI revamp (2026-06-21) are marked.
 */

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/api";

export const API_BASE_URL = API_BASE;

// ── Write key ────────────────────────────────────────────────────────────────
// Personal endpoints (writes, check-in, inbox) need X-ONS-Write-Token when the
// site is reached through Cloudflare (see api/auth.py). The key is kept in
// this browser's localStorage only; on a 401 we ask once and retry.

import { setOwnerCookie } from "@/lib/style";

const TOKEN_KEY = "ons_write_token";

function storedToken(): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function askForToken(): string | null {
  if (typeof window === "undefined") return null;
  const t = window.prompt("ONS write key (saved on this device only)")?.trim();
  if (!t) return null;
  try {
    localStorage.setItem(TOKEN_KEY, t);
    setOwnerCookie(); // `/` now opens This Week on this device (middleware.ts)
  } catch {
    /* private mode: key works for this request only */
  }
  return t;
}

/** Fetch a personal endpoint with the write key, asking for it once on 401. */
async function ownerFetch(path: string, init: RequestInit = {}, prompt = true): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("X-ONS-Write-Token", token);
    return fetch(`${API_BASE}${path}`, { ...init, headers, cache: "no-store" });
  };
  const res = await send(storedToken());
  if (res.status !== 401 || !prompt) return res;
  const fresh = askForToken();
  return fresh ? send(fresh) : res;
}

/** True when this device already has the write key, so owner-only reads won't prompt. */
export function hasWriteKey(): boolean {
  return !!storedToken();
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`API ${path} returned ${res.status}`);
  }
  return res.json();
}

async function errorDetail(res: Response, path: string): Promise<string> {
  try {
    const j = await res.json();
    if (typeof j?.detail === "string") return j.detail;
    if (Array.isArray(j?.detail) && j.detail[0]?.msg) return j.detail[0].msg;
  } catch {
    /* non-JSON error body */
  }
  return `API ${path} returned ${res.status}`;
}

/** Thrown by an owner-only read made without prompting, when this device has no (valid) write key. */
export class LockedError extends Error {}

/** GET a personal endpoint (check-in, inbox). With prompt=false a missing key throws LockedError instead of asking. */
async function ownerGet<T>(path: string, prompt = true): Promise<T> {
  const res = await ownerFetch(path, {}, prompt);
  if (!prompt && (res.status === 401 || res.status === 403)) throw new LockedError(await errorDetail(res, path));
  if (!res.ok) throw new Error(await errorDetail(res, path));
  return res.json();
}

/** POST JSON to a personal endpoint. Surfaces FastAPI's message on errors. */
async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await ownerFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorDetail(res, path));
  return res.json();
}

/** "2026-10-21" → Date at local noon, so it never shifts to the previous day. */
export function parseLocalDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T12:00:00`);
}

// ── Shared / cross-cutting types ──────────────────────────────────────────────

export interface Goal {
  domain: string;
  goal_key: string;
  goal_value_type: string;
  target_numeric: number | null;
  current_value: number | null;
  progress_percent: number | null;
  pace_status?: string | null;
  label: string;
  description?: string | null;
}

// ── Home ─────────────────────────────────────────────────────────────────────

export interface HomeSummary {
  date: string;
  stat_cards: {
    weekly_miles: number;
    weekly_runs: number;
    ytd_miles: number;
    habits_done: number;
    habits_total: number;
    books_read: number;
  };
  calendar: { date: string; title: string }[];
  wod: {
    date: string;
    url: string;
    text: string;
    movements: string[];
    fetched_ok: boolean;
  } | null;
  daily10: {
    date: string;
    playlist_id: string;
    updated_at_utc: string;
    description: string;
    tewnidge_artists: string[];
    // Relative path written by spotify_daily10_decorate.py once it saves
    // a local copy of the generated cover (e.g. "covers/2026-06-24.jpg").
    // Same field/served via the same /music/daily10/cover endpoint as
    // the Music page — only present for runs after the local-save fix
    // shipped (2026-06-24).
    cover_image_path?: string;
  } | null;
  picks: unknown[];
  goals: Goal[];
}

export interface CalendarEvent {
  date: string;
  title: string;
}

export type WeatherCondition = "sun" | "partly" | "cloudy" | "wind" | "rain" | "snow";
export interface WeatherDay {
  date: string; condition: WeatherCondition; label: string; high_f: number; low_f: number;
  precip_in: number | null; snow_in: number | null; gust_mph: number | null; past: boolean;
}
/** /home/weather — this Monday–Sunday week plus current conditions (Open-Meteo, api/weather.py). */
export interface WeekWeather {
  place: string; today: string;
  current: { temp_f: number | null; condition: WeatherCondition; label: string; as_of: string | null };
  days: WeatherDay[]; source: string;
}

export const homeApi = {
  summary: () => get<HomeSummary>("/home/summary"),
  calendar: () => get<CalendarEvent[]>("/home/calendar"),
  weather: () => get<WeekWeather>("/home/weather"),
};

// ── Habits ───────────────────────────────────────────────────────────────────

/** Almanac revision: flattened habit item for the new Habits page */
export interface HabitItem {
  key: string;
  label: string;
  done: boolean;
}

export interface HabitToday {
  date: string;
  habits: HabitItem[];
  done_count: number;
  total_count: number;
}

export interface HabitStreak {
  habit: string;
  current_streak: number;
  longest_streak: number;
}

/** One day of the recent strip, read straight from the habit log. */
export interface HabitDay {
  date: string;
  logged: boolean;
  done_count: number;
  [habitKey: string]: string | boolean | number;
}

/** /habits/ytd — per habit, days done out of days with a log entry this year. */
export interface HabitYtd { habit: string; done_days: number; days_observed: number; completion_rate_pct: number; }

export const habitsApi = {
  today: () => get<HabitToday>("/habits/today"),
  ytd: () => get<HabitYtd[]>("/habits/ytd"),
  streaks: () => get<HabitStreak[]>("/habits/streaks"),
  recent: (days = 21) => get<HabitDay[]>(`/habits/recent?days=${days}`),
  /** Returns the day's full state after the write. */
  log: (habit: string, done: boolean, date?: string) =>
    post<HabitToday>("/habits/log", { habit, done, date }),
};

// ── Check-in ─────────────────────────────────────────────────────────────────

export interface CheckinValues {
  energy: number;
  mood: number;
  focus: number;
  sleep: number;
  soreness: number;
  stress: number;
}

export interface Checkin extends CheckinValues {
  date: string;
  logged_at: string | null;
  readiness: number;
  note: string;
}

export const checkinApi = {
  today: () => ownerGet<Checkin | null>("/checkin/today"),
  history: (days = 30) => ownerGet<Checkin[]>(`/checkin/history?days=${days}`),
  log: (values: CheckinValues & { note?: string; date?: string }) =>
    post<Checkin>("/checkin/log", values),
  /** Queue a pasted RECAP for the 4am sync; returns what it will do (docs/context/checkin-protocol.md). */
  recap: (text: string) => post<RecapQueued>("/checkin/recap", { text }),
  /** Recent RECAPs with what the sync did. Never prompts for the key (empty without one). */
  recaps: (limit = 5) => ownerGet<RecapRow[]>(`/checkin/recaps?limit=${limit}`, false),
};

export interface RecapPreview {
  done: { project: string; milestone: string; label: string; on: string; already: boolean; note: string | null }[];
  projects: { key: string; name: string; tier: string; milestones: { title: string; due: string }[] }[];
  people: { name: string }[];
  skipped: string[];
  problems: string[];
}

export interface RecapQueued {
  recap_id: string;
  recap_date: string;
  submitted_at: string;
  preview: RecapPreview;
}

export interface RecapRow {
  recap_id: string;
  recap_date: string;
  submitted_at: string;
  /** null until the 4am sync's ingest_recap step has applied it. */
  result: null | {
    ok: boolean;
    done?: string[];
    proposed_projects?: string[];
    proposed_people?: string[];
    skipped?: string[];
    problems?: string[];
  };
}

// ── Capture inbox ────────────────────────────────────────────────────────────

export type CaptureKind = "note" | "idea" | "task" | "link" | "log";

export interface CaptureItem {
  capture_id: string;
  captured_at: string;
  capture_date: string;
  text: string;
  kind: CaptureKind;
  domain: string | null;
  source: string;
  status: string;
}

export const inboxApi = {
  list: (limit = 50) => ownerGet<CaptureItem[]>(`/inbox?limit=${limit}`),
  capture: (text: string, kind: CaptureKind = "note", domain?: string) =>
    post<CaptureItem>("/inbox", { text, kind, domain }),
};

// ── Fitness ──────────────────────────────────────────────────────────────────

export interface FitnessSummary {
  running_summary: {
    total_miles: number;
    total_runs: number;
    avg_pace_min_mile: number;
    ytd_miles: number;
  };
  recent_runs: {
    run_date: string;
    miles: number;
    minutes: number;
    pace: number;
  }[];
  weekly_miles: { week: string; miles: number }[];
}

export interface CrossfitEntry {
  date: string;
  title: string;
  barbell_lift: string | null;
  best_result_raw: number | null;
  best_result_unit: string | null;
  /** The score as SugarWOD shows it: "18:25", "4+7", "185". */
  best_result_display?: string | null;
  /** "Load" | "Reps" | "Rounds + Reps" | "Meters" | "Checkbox" | "Other / Text"; null for timed workouts. */
  score_type?: string | null;
  rx_or_scaled?: "RX" | "SCALED" | null;
  is_pr: boolean;
}

/** Confirmed real shape from /fitness/run-days, sourced directly from
 *  strava.activities (is_run boolean, no artificial date/row cap --
 *  unlike FitnessSummary.recent_runs, which is capped server-side to
 *  the last 30 days / 10 rows). One row per run; multiple runs on the
 *  same calendar date are NOT pre-aggregated here. */
export interface RunDay {
  strava_id: number;
  start_date: string;
  distance_miles: number;
  moving_time_s: number;
}

export const fitnessApi = {
  summary: () => get<FitnessSummary>("/fitness/summary"),
  crossfit: (limit = 200) => get<CrossfitEntry[]>(`/fitness/crossfit?limit=${limit}`),
  prs: () => get<CrossfitEntry[]>("/fitness/prs"),
  runDays: (year: number) => get<RunDay[]>(`/fitness/run-days?year=${year}`),
};

// ── Reading ──────────────────────────────────────────────────────────────────

export interface ReadingSummary {
  books_read: number;
  fiction_books: number;
  nonfiction_books: number;
}

export interface BookRead {
  title: string;
  authors: string;
  classification: string; // "fiction" | "nonfiction" | "unknown"
  finished_date: string; // YYYY-MM-DD
  cached_tags: string;
}

export interface ClassificationCount {
  classification: string;
  books: number;
}

export const readingApi = {
  summary: () => get<ReadingSummary>("/reading/summary"),
  // Confirmed permanently empty — hardcover.books_read has no status
  // column, only finished books with marked_read_at. Don't build UI
  // that assumes this populates without a pipeline change.
  inProgress: () => get<unknown[]>("/reading/in-progress"),
  read: (year?: number, limit = 50) =>
    get<BookRead[]>(`/reading/read${year ? `?year=${year}&limit=${limit}` : `?limit=${limit}`}`),
  byClassification: (year?: number) =>
    get<ClassificationCount[]>(`/reading/by-classification${year ? `?year=${year}` : ""}`),
};

// ── Goals ────────────────────────────────────────────────────────────────────

export interface GoalDomainGroup {
  domain: string;
  goals: Goal[];
}

export const goalsApi = {
  progress: () => get<Goal[]>("/goals/progress"),
  byDomain: () => get<GoalDomainGroup[]>("/goals/by-domain"),
};

// ── Music ────────────────────────────────────────────────────────────────────

export interface MusicSummary {
  minutes_ytd: number | null;
  goal_minutes: number | null;
  days_listened: number | null;
  unique_artists: number | null;
  unique_tracks: number | null;
  top_artist: string | null;
  progress_pct: number | null;
}

export interface MusicDaily10 {
  available: boolean;
  date?: string;
  playlist_id?: string;
  updated_at_utc?: string;
  description?: string;
  tewnidge_artists?: string[];
  // Relative path written by spotify_daily10_decorate.py once it saves
  // a local copy of the generated cover (e.g. "covers/2026-06-24.jpg").
  // Only present for runs after the local-save fix shipped — older
  // daily10_latest.json entries won't have this field at all, which is
  // an expected gap (no image was ever saved for those days), not a bug.
  cover_image_path?: string;
}

export interface TopArtist {
  artist: string;
  minutes: number;
}

export interface TopTrack {
  track: string;
  artist: string;
  minutes: number;
}

export interface ArtistOfTheDay {
  available: boolean;
  reason?: string;
  artist?: string;
  date?: string;
  bio?: string;
  bio_source?: "TheAudioDB" | "Last.fm" | "Wikipedia";
  links?: Record<string, string>;
  image?: string;
  description?: string;
  tags?: string[];
  listeners?: number;
  similar?: string[];
  country?: string;
  formed?: number;
  members?: number;
  label?: string;
  website?: string;
  you?: { minutes?: number; plays?: number; first_played?: string; top_track?: string | null };
  shows?: { date: string; title: string; venue: string; ticket_url: string }[];
}

export const musicApi = {
  summary: () => get<MusicSummary>("/music/summary"),
  daily10: () => get<MusicDaily10>("/music/daily10"),
  // Confirmed fixed 2026-06-24 — the bug was top_artists()/top_tracks()
  // in api/routers/music.py referencing raw Spotify export field names
  // (master_metadata_album_artist_name, etc) instead of the actual
  // streams_clean.csv columns (artist_name, track_name, played_at).
  // Not a data gap — verified real artists/tracks return correctly now.
  topArtists: (limit = 20) => get<TopArtist[]>(`/music/top-artists?limit=${limit}`),
  topTracks: (limit = 20) => get<TopTrack[]>(`/music/top-tracks?limit=${limit}`),
  artistOfTheDay: (reroll = 0) => get<ArtistOfTheDay>(`/music/artist-of-the-day?reroll=${reroll}`),
  /** Minutes per month this year and the newest play in the (manual) Spotify export. */
  byMonth: () => get<MusicByMonth>("/music/by-month"),
};

export interface MusicByMonth {
  months: { month: number; minutes: number }[];
  days?: number;
  last_played: string | null;
}

// ── Shows ────────────────────────────────────────────────────────────────────

export interface ShowsSummary {
  total: number;
  my_artist_count: number;
  venues: number;
  next_show: { title: string; date: string; venue: string } | null;
}

export interface Show {
  title: string;
  venue_name: string;
  ticket_url: string;
  source: "AEG" | "Ticketmaster";
  is_my_artist: boolean;
  date: string;
  start_local?: string | null;  // Denver-local "YYYY-MM-DDTHH:MM:SS"; null = date only
  location?: string;             // "Venue, City, ST" for calendar links
  // Almanac aliases for easier use in the new pages
  venue?: string;   // alias for venue_name, populated by the wrapper
}

export const showsApi = {
  summary: async (): Promise<ShowsSummary & {
    total_shows: number;
    venue_count: number;
  }> => {
    const s = await get<ShowsSummary>("/shows/summary");
    return {
      ...s,
      total_shows: s.total,
      venue_count: s.venues,
    };
  },
  list: async (myArtistsOnly = false, limit = 100): Promise<Show[]> => {
    const shows = await get<Show[]>(
      `/shows?limit=${limit}${myArtistsOnly ? "&my_artists_only=true" : ""}`
    );
    return shows.map((s) => ({ ...s, venue: s.venue_name }));
  },
  myShows: () => get<unknown[]>("/shows/my-shows"),
};

// ── Sports ───────────────────────────────────────────────────────────────────

export interface GameSide {
  id: string;
  name: string;
  short: string;
  abbr: string;
  logo: string | null;
  score: string | null;
  record: string | null;
  rank: number | null;
  winner?: boolean;
}

/** One game from ESPN's scoreboard/schedule, normalised by api/espn.py. */
export interface Game {
  id: string;
  league: "nfl" | "cfb" | "nba" | "mlb" | "nhl" | "mls";
  league_label: string;
  name: string;
  short_name: string;
  start_utc: string | null;
  state: "pre" | "in" | "post";
  status_detail: string;
  is_live: boolean;
  home: GameSide;
  away: GameSide;
  broadcasts: string[];
  national_tv: boolean;
  note: string | null;
  postseason: boolean;
  venue: string | null;
  link: string | null; // ESPN Gamecast
  my_team: string | null;
}

export interface SportsToday {
  fetched_at: string;
  date: string;
  any_live: boolean;
  my_teams: Game[];  // today's games involving my teams
  upcoming: Game[];  // next game per team not already playing today
  top: Game[];       // top 5 by prominence heuristic
  all: Game[];
  errors: string[];
}

export interface TeamNewsArticle {
  title: string;
  description: string | null;
  url: string;
  published: string | null;
  image: string | null;
  source: string;
  team: string;
  team_abbr: string | null;
  team_logo: string | null;
  league: string;
}

export interface TeamNews {
  teams: { name: string; short: string | null; abbr: string | null; logo: string | null; league: string }[];
  articles: TeamNewsArticle[];
  errors: string[];
}

export interface NewsArticle {
  title: string;
  source: string;
  url: string;
  published: string;
}

/** GET /sports/ticker — everything the site-wide top ticker scrolls. */
export interface TickerGame extends Game {
  /** live = in progress · today = later today · final = today/last night · next = next game this week */
  ticker_group: "live" | "today" | "final" | "next";
}

export interface TickerHeadline {
  title: string;
  source: string;
  url: string;
  published: string | null;
}

export interface SportsTicker {
  fetched_at: string;
  any_live: boolean;
  games: TickerGame[];
  team_news: TeamNewsArticle[];
  headlines: TickerHeadline[];
  errors: string[];
}

export const sportsApi = {
  today: () => get<SportsToday>("/sports/today"),
  ticker: () => get<SportsTicker>("/sports/ticker"),
  teamNews: (team?: string) =>
    get<TeamNews>(`/sports/team-news${team ? `?team=${encodeURIComponent(team)}` : ""}`),
  // Generic headlines via NewsAPI — needs NEWS_API_KEY server-side.
  news: (q?: string) => get<NewsArticle[]>(`/sports/news${q ? `?q=${encodeURIComponent(q)}` : ""}`),
};

// ── CFB ──────────────────────────────────────────────────────────────────────

export interface CfbTeam {
  team: string;
  tier: string;
  win_rate: number;
  roi_pct: number;
  seasons_profitable: number;
  total_bets: number;
}

// Real columns confirmed from cfbd.advanced_stats (prior season) — joined
// into /cfb/team/{team}'s "advanced_stats" key. These are the actual
// validated metrics, NOT the fabricated power/sr_edge/pace/coach_change
// fields a prior pass invented to match a design mockup.
export interface CfbAdvancedStats {
  off_ppa: number | null;
  def_ppa: number | null;
  off_success_rate: number | null;
  def_success_rate: number | null;
  def_havoc_total: number | null;
  off_rush_ppa: number | null;
}

export interface CfbTeamDetail {
  profile: Record<string, unknown> & { season_rois_json?: string };
  recent_games: Array<{
    season: number;
    week: number;
    home_team: string;
    away_team: string;
    spread: number | null;
    spread_result: string | null;
    off_ppa_gap: number | null;
    home_conference: string | null;
  }>;
  advanced_stats: CfbAdvancedStats | null;
}

export interface CfbRecruitingYear {
  season: number;
  weighted_talent: number;
  weighted_rank: number;
  talent_percentile: number;
  single_year_points: number;
  single_year_rank: number;
}

export interface CfbMatchupRequest {
  home_team: string;
  away_team: string;
  spread: number; // negative = home favored
  over_under?: number;
  season?: number;
}

export interface CfbCoachH2H {
  home_record: number;
  away_record: number;
  total: number;
  leader: string;
  trend: string;
}

/** Confirmed real shape from /cfb/matchup-lab, verified against live
 *  output 2026-06-22 (Georgia/Alabama 2024 test case). */
export interface CfbMatchupResult {
  matchup: string;
  bet: string;
  model_score: number;
  edges: string[];
  n_edges: number;
  warnings: string[];
  ppa_gap: number | null;
  sp_gap: number | null;
  ret_gap: number | null;
  recruiting_gap: number | null;
  home_coach: string | null;
  away_coach: string | null;
  coach_h2h: CfbCoachH2H | null;
  spread: number;
  over_under: number | null;
  season: number;
  // True only if model_score >= 70 AND n_edges >= 4 -- the same bar
  // generate_picks.py uses to decide whether a real game is worth
  // publishing as a weekly pick. A matchup can have a real, populated
  // model_score and still have meets_publish_bar: false -- that's the
  // model correctly saying "no strong signal here," not missing data.
  meets_publish_bar: boolean;
}

/** Returned instead of CfbMatchupResult when cfbd.advanced_stats has no
 *  row for one or both teams in the required prior season -- a genuine
 *  data gap, distinct from a low/zero model_score. */
export interface CfbMatchupError {
  error: string;
  message: string;
}

/** Confirmed real shape from /cfb/schedule, built from cfbd_pipeline.py's
 *  own /games field mapping (id, startDate, homeTeam, awayTeam, etc). */
export interface CfbScheduleGame {
  game_id: number;
  season: number;
  week: number;
  start_date: string | null;
  neutral_site: boolean;
  conference_game: boolean;
  home_team: string;
  home_conference: string | null;
  away_team: string;
  away_conference: string | null;
  home_score: number | null;
  away_score: number | null;
  is_final: boolean;
  /** Formatted spread string e.g. "Alabama -7.0" or "PK"; null if not yet available */
  spread_line: string | null;
}

/** One game in a team's season log, from GET /cfb/team-trends. PPA is per
 *  play; def_ppa is PPA ALLOWED (lower = better). Points are scoreboard. */
export interface CfbTrendGame {
  week: number;
  opponent: string | null;
  venue: "home" | "away" | null;
  off_ppa: number | null;
  def_ppa: number | null;
  points_for: number | null;
  points_against: number | null;
}

/** Season trend summary per team from GET /cfb/team-trends. Every *_trend
 *  is signed so POSITIVE = IMPROVING (last-3 vs first-3 games). Percentiles
 *  are FBS-wide on season-average PPA (def_pct: higher = better defense). */
export interface CfbTeamTrend {
  team: string;
  season: number;
  games: number;
  last_week: number | null;
  off_avg: number | null;
  def_avg: number | null;
  net_avg: number | null;
  off_trend: number | null;
  def_trend: number | null;
  net_trend: number | null;
  points_for: number | null;
  points_against: number | null;
  ppg: number | null;
  papg: number | null;
  pf_trend: number | null;
  pa_trend: number | null;
  off_pct: number | null;
  def_pct: number | null;
  game_log: CfbTrendGame[];
}

export interface CfbWeekInfo {
  week: number;
  n_scored: number | null;
  n_official: number | null;
  graded: boolean;
}

export interface CfbWeeks {
  season: number;
  current_week: number | null;
  weeks: CfbWeekInfo[];
}

export interface CfbStrengthSummary {
  team: string;
  season: number;
  off_avg: number;
  def_avg: number;
  off_pct: number;
  def_pct: number;
  wk_trend: number | null;
  n_weeks: number;
}

/** Confirmed real shape written by scripts/generate_picks.py into
 *  data/bets/todays_picks.json, served by GET /cfb/picks (filtered to
 *  model_score >= min_score, sorted descending) and read by the CFB
 *  page's always-visible PicksList.
 *
 *  bet_type "FADE_TIER_RISK" (renamed from "FADE" 2026-06-29) means the
 *  bet IS on a team whose own historical tier is STRONG_FADE in this
 *  situation -- it is a risk label on the bet, not a different bet. The
 *  prior "FADE" value corresponded to a real bug where bet_team was
 *  silently reassigned to the opposite side from whatever score_game()
 *  actually scored, so the displayed model_score/edges described a team
 *  other than the one being recommended. `bet` always names which side
 *  to actually take, and that side is always the one score_game() scored
 *  -- no exceptions, now. */
export interface CfbPick {
  /** true = official pick, false = watchlist (from /cfb/picks) */
  meets_publish_bar?: boolean;
  matchup: string;
  bet: string;
  line: string;
  sport: string;
  edge: string;
  model_score: number;
  stars: string;
  week: number | string;
  // Added alongside the always-visible PicksColumn so the frontend can
  // compare a selected (season, week) against what these picks were
  // actually generated for. Optional because picks files written before
  // this field existed won't have it -- treat a missing season as
  // "can't confirm this matches the selected week," not as season 0.
  season?: number;
  ou: string;
  ppa_gap: number | null;
  sp_gap: number | null;
  bet_type: "EDGE" | "FADE_TIER_RISK";
  generated_at: string;
  ret_gap?: number | null;
  recruiting_gap?: number | null;
  travel_miles?: number | null;
  travel_bucket?: string | null;
  home_coach?: string | null;
  away_coach?: string | null;
  coach_h2h?: CfbCoachH2H | null;
  n_edges: number;
  warnings: string[];
  /** Written by scripts/grade_picks.py into history files once games finish. */
  outcome?: "win" | "loss" | "push" | "pending" | "ungradeable";
  pnl?: number;
  home_score?: number;
  away_score?: number;
}

/** Confirmed real shape from GET /cfb/picks/summary. Returns {count: 0}
 *  with no other keys when todays_picks.json is empty/missing — the
 *  other fields are only present when count > 0. */
export interface CfbPicksSummary {
  count: number;
  avg_score?: number;
  week?: number | string | null;
  season?: number | string | null;
}

/** Real season-level aggregates from main_marts.mart_live_picks, backing
 *  the site-wide Live Tracker banner. win_rate_pct/total_pnl/roi_pct are
 *  null (not 0) when graded_picks is 0 -- there's a real difference
 *  between "0% win rate" and "no graded picks yet," and the banner
 *  should render an em-dash for the latter, not a misleading 0%. */
export interface CfbLiveTracker {
  season: number;
  graded_picks: number;
  wins: number;
  losses: number;
  pushes: number;
  win_rate_pct: number | null;
  total_pnl: number | null;
  roi_pct: number | null;
  pending_picks: number;
}

export interface CfbStrengthRow {
  team: string;
  season: number;
  week: number;
  off_raw: number;
  def_raw: number;
}

export const cfbApi = {
  // min_score defaults to 70 server-side too (api/routers/cfb.py) --
  // passed explicitly here so the client's default is self-documenting
  // and doesn't silently drift from the server's if either changes.
  slate: (season: number, week: number) =>
    get<CfbPick[]>(`/cfb/slate?season=${season}&week=${week}`),
  picks: () =>
    get<CfbPick[]>(`/cfb/picks`),
  weeks: (season: number) => get<CfbWeeks>(`/cfb/weeks?season=${season}`),
  teamTrends: (season: number, opts?: { throughWeek?: number; teams?: string[] }) => {
    const q = new URLSearchParams({ season: String(season) });
    if (opts?.throughWeek != null) q.set("through_week", String(opts.throughWeek));
    if (opts?.teams?.length) q.set("teams", opts.teams.join(","));
    return get<CfbTeamTrend[]>(`/cfb/team-trends?${q}`);
  },
  picksSummary: () => get<CfbPicksSummary>("/cfb/picks/summary"),
  liveTracker: (season?: number) =>
    get<CfbLiveTracker>(`/cfb/live-tracker${season ? `?season=${season}` : ""}`),
  teams: () => get<CfbTeam[]>("/cfb/teams"),
  team: (team: string) =>
    get<CfbTeamDetail>(`/cfb/team/${encodeURIComponent(team)}`),
  gameContext: (gameId: string | number) =>
    get<Record<string, unknown>>(`/cfb/game-context/${gameId}`),
  recruiting: (team: string) =>
    get<CfbRecruitingYear[]>(`/cfb/recruiting/${encodeURIComponent(team)}`),
  modelInfo: () => get<Record<string, unknown>>("/cfb/model-info"),
  lineAccuracy: () => get<Record<string, unknown>[]>("/cfb/line-accuracy"),
  schedule: (season: number, week: number) =>
    get<CfbScheduleGame[]>(`/cfb/schedule?season=${season}&week=${week}`),
  strength: (season: number, teams: string[]) =>
    get<CfbStrengthRow[]>(`/cfb/strength?season=${season}&teams=${teams.join(",")}`),
  strengthSummary: (season: number, teams?: string[]) =>
    get<CfbStrengthSummary[]>(`/cfb/strength/summary?season=${season}${teams && teams.length ? `&teams=${teams.join(",")}` : ""}`),
  matchupLab: async (
    req: CfbMatchupRequest
  ): Promise<CfbMatchupResult | CfbMatchupError> => {
    const res = await fetch(`${API_BASE}/cfb/matchup-lab`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`API /cfb/matchup-lab returned ${res.status}`);
    }
    return res.json();
  },
};

export interface SeasonRoi {
  season: number;
  roi: number | null;
}

/** Parses team_profiles.season_rois_json — confirmed real shape is a JSON
 *  array of {season, roi} objects (roi nullable when a season had 0 bets),
 *  NOT a {year: roi} map. Always returns an array, never throws. */
export function parseSeasonRois(json?: string | null): SeasonRoi[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is SeasonRoi => r && typeof r.season === "number"
    );
  } catch {
    return [];
  }
}

// ── KGLW ─────────────────────────────────────────────────────────────────────

export interface KglwShowTag {
  tag: string;
  tag_slug: string;
}

export interface KglwShow {
  show_id: number;
  show_date: string;
  show_time: string | null;
  artist: string;
  show_title: string;
  venue_id: number;
  venue_name: string;
  location: string;
  city: string;
  state: string | null;
  country: string;
  tour_name: string;
  show_year: number;
  show_month: number;
  show_day: number;
  show_dayname: string;
  show_tags: KglwShowTag[];
  permalink: string;
  // Almanac aliases mapped for the new explorer
  id?: number;
  date?: string;
  venue?: string;
  tour?: string;
  upcoming?: boolean;
  videoId?: string | null;
}

export interface KglwSong {
  song_id: number;
  name: string;
  slug: string;
  is_original: boolean;
  original_artist: string;
  // Almanac addition
  versions?: number;
}

export interface KglwVenue {
  venue_id: number;
  name: string;
  city: string;
  state: string | null;
  country: string;
  capacity: number | null;
  slug: string;
}

export interface KglwJamchartEntry {
  uniqueid: string;
  show_id: number;
  song_id: number;
  song_name: string;
  show_date: string;
  venue_name: string;
  city: string;
  state: string | null;
  country: string;
  footnote: string | null;
  jamchart_note: string | null;
  is_recommended: boolean;
  permalink: string;
}

export interface KglwSummary {
  total_shows: number;
  total_songs: number;
  total_venues: number;
  total_jamchart_entries: number;
  next_show: {
    show_date: string;
    venue_name: string;
    city: string;
    country: string;
    show_title: string;
  } | null;
}

export interface KglwYoutubeMatch {
  video_id: string;
  title: string;
  published_at: string;
  show_id: number;
  show_date: string;
  venue_name: string;
  city: string;
  country: string;
  tour_year: number;
  night_number: number | null;
  match_confidence: "high" | "medium" | "low";
}

export interface KglwMusicVideo {
  video_id: string;
  title: string;
  song_title: string;
  release_date: string; // YYYY-MM-DD
  view_count: number | null;
  duration: string | null; // ISO-8601, e.g. PT4M10S
}

// Local (Denver) calendar date as YYYY-MM-DD — used to flag upcoming shows.
// ── NBA / NHL slate (api/routers/nba_nhl.py) ────────────────────────────────

export type ProLeague = "nba" | "nhl";

export interface ProPaper {
  test: string; fires: boolean; side: "OVER" | "UNDER" | null; pred_total: number | null;
  captured_total: number | null; gap: number | null; price: number | null; prices_in_band: boolean | null;
  outcome?: "win" | "loss" | "push" | null; pnl?: number | null; clv?: number | null;
}

export interface ProGame {
  game_id: string; season: number; season_type: number; game_date: string; start_time: string | null;
  matchup: string; home_team: string; away_team: string; neutral_site: boolean | null;
  captured_at: string | null; captured_after_start: boolean | null; book: string | null;
  home_spread: number | null; home_spread_price: number | null; away_spread_price: number | null;
  ml_book: string | null; home_ml: number | null; away_ml: number | null;
  total_book: string | null; total: number | null; over_price: number | null; under_price: number | null;
  verdict: string; bet: string | null; rules_fired: string[]; rules_version: string | null;
  final_status: string | null; home_score: number | null; away_score: number | null;
  went_ot: boolean | null; shootout: boolean | null;
  closing_home_spread: number | null; closing_total: number | null;
  closing_home_ml: number | null; closing_away_ml: number | null; graded_at: string | null;
  paper: ProPaper | null;
}

export interface ProSlate {
  league: ProLeague; date: string; today: string; logged: boolean; captured_at: string | null;
  previous_date: string | null; next_date: string | null; games: ProGame[];
}

export interface ProRecordDay {
  date: string; games: number; graded: number; paper_entries: number;
  paper_wins: number; paper_losses: number; paper_pushes: number; paper_pnl: number | null;
}

export interface ProRecord {
  league: ProLeague; season: number | null; seasons: number[]; first_date: string | null; last_date: string | null;
  games_logged: number; games_graded: number; captured_after_start: number; bets: number;
  paper_entries: number; paper_graded: number; paper_wins: number; paper_losses: number; paper_pushes: number;
  paper_pnl: number | null; paper_win_pct: number | null; paper_roi: number | null;
  paper_clv_avg: number | null; paper_beat_close_pct: number | null; days: ProRecordDay[];
}

export const proApi = {
  slate: (league: ProLeague, date?: string) =>
    get<ProSlate>(`/nba-nhl/${league}/slate${date ? `?date=${date}` : ""}`),
  record: (league: ProLeague, season?: number) =>
    get<ProRecord>(`/nba-nhl/${league}/record${season ? `?season=${season}` : ""}`),
};

function todayLocalIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

export const kglwApi = {
  summary: () => get<KglwSummary>("/kglw/summary"),
  shows: async (
    opts?: { upcoming?: boolean; venueId?: number; limit?: number }
  ): Promise<KglwShow[]> => {
    const params = new URLSearchParams();
    if (opts?.upcoming) params.set("upcoming", "true");
    if (opts?.venueId != null) params.set("venue_id", String(opts.venueId));
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    const qs = params.toString();
    const shows = await get<KglwShow[]>(`/kglw/shows${qs ? `?${qs}` : ""}`);
    const today = todayLocalIso();
    const mapped = shows.map((s) => {
      const d = String(s.show_date ?? "").slice(0, 10);
      return {
        ...s,
        id: s.show_id,
        date: d,
        venue: s.venue_name,
        tour: s.tour_name,
        upcoming: d >= today, // kglw.net lists announced future dates in /shows
        videoId: null as string | null,
      };
    });

    // Populate real videoId from mart_kglw_youtube_matches — built by
    // matching the official YouTube channel's uploads against kglw.shows
    // directly, since kglw.net's own links/show/{id} endpoint is broken
    // server-side (confirmed 2026-06-22 — returns a raw PHP exception as
    // the response body for every show). This mart has no dependency on
    // that endpoint at all.
    //
    // Degrades silently to videoId: null on any failure — a missing
    // endpoint or empty mart isn't an error, it's the same honest "no
    // recording" state the page has always shown.
    try {
      if (mapped.length > 0) {
        // No show_ids → the API returns every match in one call.
        const matches = await get<KglwYoutubeMatch[]>(`/kglw/youtube-matches`);
        const byShowId = new Map(matches.map((m) => [m.show_id, m.video_id]));
        for (const s of mapped) {
          s.videoId = byShowId.get(s.show_id) ?? null;
        }
      }
    } catch {
      // Endpoint not deployed yet, or mart hasn't been built — leave videoId null.
    }

    return mapped;
  },
  show: (showId: number) => get<KglwShow | null>(`/kglw/shows/${showId}`),
  // Official music videos — degrades to [] if the mart isn't built yet.
  musicVideos: () => get<KglwMusicVideo[]>("/kglw/music-videos").catch(() => [] as KglwMusicVideo[]),
  onThisDay: () => get<KglwShow[]>("/kglw/shows/on-this-day"),
  // Per-show YouTube match — used by the show detail panel as a
  // fallback/refresh if the bulk fetch in shows() didn't have this show.
  youtubeMatch: (showId: number) =>
    get<KglwYoutubeMatch[]>(`/kglw/youtube-matches?show_ids=${showId}`).catch(() => []),
  songs: async (search?: string): Promise<KglwSong[]> => {
    const songs = await get<KglwSong[]>(
      `/kglw/songs${search ? `?search=${encodeURIComponent(search)}` : ""}`
    );
    // versions isn't exposed — use 0 as placeholder
    return songs.map((s) => ({ ...s, versions: 0 }));
  },
  songShows: (songId: number) =>
    get<KglwJamchartEntry[]>(`/kglw/songs/${songId}/shows`),
  venues: (search?: string) =>
    get<KglwVenue[]>(
      `/kglw/venues${search ? `?search=${encodeURIComponent(search)}` : ""}`
    ),
  jamchart: (recommendedOnly = false, limit = 1000) =>
    get<KglwJamchartEntry[]>(
      `/kglw/jamchart?limit=${limit}${recommendedOnly ? "&recommended=true" : ""}`
    ),
};

// ── Film ─────────────────────────────────────────────────────────────────────
// /api/film (api/routers/film.py). Watches, library and scene are public; the
// review queue and the clip editor are owner only. plex_clip and youtube GIFs
// reach only the owner, so strips are
// fetched with the write key when this device has it and handed to the scene
// engine as object URLs.

export type FilmSource = "letterboxd" | "plex" | "both";
export type RenderMode = "sprite" | "plex_clip" | "motif" | "youtube";
export type CatalogStatus = "suggested" | "approved" | "rejected" | "rendered";

export interface FilmWatch {
  watch_id: string;
  film_key: string;
  tmdb_id: number | null;
  title: string;
  film_year: number | null;
  watch_date: string;
  watch_year: number;
  source: FilmSource;
  rating: number | null;
  liked: boolean;
  has_review: boolean;
  is_rewatch: boolean;
  watch_number: number;
  letterboxd_url: string | null;
  plex_plays: number;
  /** A rendered GIF this device may see. */
  gif: boolean;
  /** How that GIF was made, and its version for cache-busting the strip. */
  gif_mode: RenderMode | null;
  gif_version: string | null;
  /** Owner only: where the film's clip stands, for the editor. */
  clip?: ClipStatus;
}

/** rendering / queued: the API is on it; failed: see error; waiting: approved, for the 9:00 sync. */
export type ClipState = "queued" | "rendering" | "failed" | "waiting" | "done" | "none";

export interface ClipStatus {
  state: ClipState;
  error: string | null;
  render_mode: RenderMode | null;
  youtube_url: string | null;
  clip_start: number | null;
  rendered_at: string | null;
}

export interface LibraryFilm {
  film_key: string;
  tmdb_id: number | null;
  title: string;
  year: number | null;
  scene_label: string | null;
  scene_note: string | null;
  render_mode: RenderMode;
  rendered_at: string | null;
}

export interface FilmLibrary {
  films: LibraryFilm[];
  counts: Record<CatalogStatus, number>;
}

export interface FilmScene {
  film_key: string;
  title: string;
  year: number | null;
  scene_label: string | null;
  strip: "gif" | "motif";
  version: string | null;
}

export interface CatalogRow {
  film_key: string;
  tmdb_id: number | null;
  title: string;
  year: number | null;
  scene_label: string | null;
  scene_note: string | null;
  suggested_timestamp_s: number | null;
  suggestion_confidence: "low" | "medium" | "high" | null;
  render_mode: RenderMode;
  clip_start: number | null;
  clip_end: number | null;
  plex_file: string | null;
  status: CatalogStatus;
  suggested_at: string | null;
}

export interface CatalogEdit {
  scene_label?: string;
  scene_note?: string;
  render_mode?: RenderMode;
  clip_start?: number | null;
  clip_end?: number | null;
}

const enc = (key: string) => key.split("/").map(encodeURIComponent).join("/");
const stripCache = new Map<string, Promise<string>>();

async function ownerSend<T>(path: string, method: "POST" | "PATCH" | "PUT", body?: unknown): Promise<T> {
  const res = await ownerFetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorDetail(res, path));
  return res.json();
}

export const filmApi = {
  // With the key, rows carry the owner's clip status (locally the API trusts the request anyway).
  watches: () => (hasWriteKey() ? ownerGet<FilmWatch[]>("/film/watches") : get<FilmWatch[]>("/film/watches")),
  library: async (): Promise<FilmLibrary> => {
    // With the key, the owner also sees plex_clip GIFs; without it, ask nothing.
    if (!hasWriteKey()) return get<FilmLibrary>("/film/library");
    return ownerGet<FilmLibrary>("/film/library");
  },
  scene: () => (hasWriteKey() ? ownerGet<FilmScene | null>("/film/scene") : get<FilmScene | null>("/film/scene")),
  queue: () => ownerGet<CatalogRow[]>("/film/queue"),
  approve: (key: string, edits: CatalogEdit = {}) => ownerSend<CatalogRow>(`/film/queue/${enc(key)}/approve`, "POST", edits),
  edit: (key: string, edits: CatalogEdit) => ownerSend<CatalogRow>(`/film/queue/${enc(key)}`, "PATCH", edits),
  reject: (key: string) => ownerSend<CatalogRow>(`/film/queue/${enc(key)}/reject`, "POST"),
  /** Point the film's GIF at 5 s of a YouTube video; the API renders it straight away. */
  setClip: (key: string, youtube_url: string, start: number) =>
    ownerSend<ClipStatus>(`/film/clip/${enc(key)}`, "PUT", { youtube_url, start }),
  clipStatus: (key: string) => ownerGet<ClipStatus>(`/film/clip/${enc(key)}`),
  /** An object URL for the film's 40-frame strip; cached per film, theme and version. */
  strip: (key: string, theme: "light" | "dark", opts: { motif?: boolean; version?: string | null } = {}): Promise<string> => {
    const q = new URLSearchParams({ theme });
    if (opts.motif) q.set("fallback", "motif");
    if (opts.version) q.set("v", opts.version);
    const path = `/film/strip/${enc(key)}?${q}`;
    let hit = stripCache.get(path);
    if (!hit) {
      hit = (async () => {
        const headers = new Headers();
        const t = storedToken();
        if (t) headers.set("X-ONS-Write-Token", t);
        const res = await fetch(`${API_BASE}${path}`, { headers });
        if (!res.ok) throw new Error(`strip ${res.status}`);
        return URL.createObjectURL(await res.blob());
      })();
      hit.catch(() => stripCache.delete(path));
      stripCache.set(path, hit);
    }
    return hit;
  },
};

// ── Progeny (owner-only, reads included) ─────────────────────────────────────
// Kids' data never goes over the public tunnel without the write key (api/routers/progeny.py).

export interface ProgenyKidConfig {
  kid_id: string;
  display_name: string;
  birthdate: string | null;
  due_date: string | null;
  kindergarten_start: string | null;
}

export interface ProgenyKid {
  kid_id: string;
  display_name: string;
  birthdate: string | null;
  due_date: string | null;
  is_born: boolean;
  age_days: number | null;
  age_months: number | null;
  age_years: number | null;
  age_label: string | null;
  next_birthday: string | null;
  days_to_birthday: number | null;
  turning_age: number | null;
  days_to_due: number | null;
  kindergarten_target: string | null;
}

export interface ProgenyPath {
  kid_id: string;
  display_name: string;
  path_key: string;
  path_name: string;
  path_order: number;
  total_levels: number;
  reached_level: number | null;
  reached_level_name: string | null;
  pct_complete: number;
  is_complete: boolean;
  focus_level: number;
  focus_level_key: string;
  focus_level_name: string;
  focus_description: string | null;
  activities: string[];
  evidence_count: number;
  latest_evidence_date: string | null;
  latest_evidence_level: string | null;
  latest_evidence_notes: string | null;
}

export interface ProgenyOverview {
  configured: boolean;
  config_error: string | null;
  config_kids: ProgenyKidConfig[];
  kids: ProgenyKid[];
  focus: ProgenyPath[];
  today: string;
}

export type ProgenyEventType = "quote" | "first" | "milestone" | "path";

export interface ProgenyEvent {
  event_id: string;
  kid_id: string;
  display_name: string;
  event_date: string;
  event_type: ProgenyEventType;
  title: string;
  detail: string | null;
  age_months_at_event: number | null;
  age_at_event: string | null;
  logged_at: string | null;
}

export interface ProgenyMilestone {
  kid_id: string;
  display_name: string;
  age_months: number;
  band_role: "current" | "next";
  band_months: number;
  band_label: string;
  domain: string;
  domain_label: string;
  sort_order: number;
  milestone_id: string;
  milestone: string;
  is_observed: boolean;
  observed_date: string | null;
  notes: string | null;
  source_url: string | null;
}

export interface ProgenyReading {
  kid_id: string;
  display_name: string;
  goal_reads: number;
  total_reads: number;
  unique_titles: number;
  repeat_reads: number;
  pct_to_goal: number;
  reads_remaining: number;
  reads_last_30d: number;
  pace_per_day_30d: number;
  kindergarten_target: string | null;
  days_to_kindergarten: number | null;
  needed_per_day: number | null;
  first_read_date: string | null;
  last_read_date: string | null;
  most_read_title: string | null;
  most_read_count: number | null;
}

export interface ProgenyTitle {
  kid_id: string;
  title_key: string;
  title: string;
  author: string | null;
  times_read: number;
  first_read: string | null;
  last_read: string | null;
  rank_by_reads: number;
}

export interface ProgenyTask {
  task_id: string;
  task: string;
  category: string | null;
  due_date: string | null;
  done_date: string | null;
  created_date: string | null;
  status: "open" | "overdue" | "done";
  days_until_due: number | null;
}

export interface ProgenyBurnDay {
  day: string;
  baby_due_date: string | null;
  is_future: boolean;
  total_tasks: number;
  done_tasks: number;
  open_tasks: number;
  ideal_open: number | null;
}

export interface ProgenyOptions {
  kids: ProgenyKidConfig[];
  config_error: string | null;
  milestones: { milestone_id: string; band_months: number; band_label: string; domain: string; domain_label: string; milestone: string }[];
  levels: { path_key: string; path_name: string; level_num: number; level_key: string; level_name: string; min_age_months: number }[];
  prep_categories: string[];
  known_titles: string[];
}

export type ProgenyKind = "quotes" | "firsts" | "books" | "milestones" | "path_evidence" | "prep_tasks";

export const progenyApi = {
  /** First read of the page: never prompts; throws LockedError when the key is needed. */
  overview: (prompt = false) => ownerGet<ProgenyOverview>("/progeny/overview", prompt),
  timeline: () => ownerGet<ProgenyEvent[]>("/progeny/timeline", false),
  paths: () => ownerGet<ProgenyPath[]>("/progeny/paths", false),
  milestones: () => ownerGet<ProgenyMilestone[]>("/progeny/milestones", false),
  reading: () => ownerGet<{ kids: ProgenyReading[]; titles: ProgenyTitle[] }>("/progeny/reading", false),
  prep: () => ownerGet<{ tasks: ProgenyTask[]; burndown: ProgenyBurnDay[] }>("/progeny/prep", false),
  options: () => ownerGet<ProgenyOptions>("/progeny/options", false),
  log: (kind: ProgenyKind, fields: Record<string, unknown>, entry_id?: string) =>
    post<Record<string, unknown>>(`/progeny/${kind}`, { fields, entry_id }),
};

// ── Secretary (owner-only, reads included) ───────────────────────────────────
// Birthdays and family names: never over the public tunnel without the write key (api/routers/secretary.py).

export type SecretaryTier = "critical" | "important" | "nice_to_know" | "trivia";
export type HeadsupStatus = "open" | "done" | "dismissed";

export interface Headsup {
  headsup_id: string;
  event_key: string;
  source: "calendar" | "template" | "project";
  title: string;
  tier: SecretaryTier;
  event_date: string;
  days_before: number;
  due_date: string;
  surfaces: ("paper" | "paper_lead" | "checkin")[];
  text: string;
  status: HeadsupStatus;
  /** Clicked on the site; the 4am sync hasn't written it to the warehouse yet. */
  queued: boolean;
  shown_count: number;
  first_shown_on: string | null;
  last_shown_on: string | null;
  shown_today: boolean;
  days_to_go: number;
}

export interface SecretaryEvent {
  event_key: string;
  title: string;
  tier: SecretaryTier;
  event_date: string;
  start_at: string | null;
  all_day: boolean;
  is_birthday: boolean;
  time: string | null;
  days_to_go: number;
}

export interface SecretaryOverview {
  today: string;
  nag_limit: number;
  /** Critical heads-ups show daily from this many days out through the day (default 3). */
  critical_daily_days?: number;
  configured: boolean;
  placeholders: string[];
  problems: string[];
  /** Proposed by check-in RECAPs, not yet reviewed (data/secretary/*.proposed.yaml). */
  proposals?: { projects: string[]; people: string[] };
  calendar: { ok: boolean; message: string | null; last_ok_at: string | null };
  headsups: Headsup[];
  upcoming: SecretaryEvent[];
  /** Active life projects (data/secretary/projects.yaml), as the packet summarizes them. */
  projects?: SecretaryProject[];
}

export interface ProjectMilestone {
  key: string;
  title: string;
  deadline: boolean;
  date: string;
  label: string;
  rel: string;
  done_on?: string;
}

export interface SecretaryProject {
  key: string;
  name: string;
  tier: SecretaryTier;
  notes: string;
  overdue: ProjectMilestone[];
  due: ProjectMilestone[];
  done: ProjectMilestone[];
  next: ProjectMilestone | null;
  open_count: number;
  done_count: number;
}

export const secretaryApi = {
  /** First read of the page: never prompts; throws LockedError when the key is needed. */
  overview: (prompt = false) => ownerGet<SecretaryOverview>("/secretary/overview", prompt),
  act: (headsup_id: string, action: "done" | "dismiss" | "reopen") =>
    post<{ headsup_id: string; status: HeadsupStatus; queued: boolean }>("/secretary/headsups/action", { headsup_id, action }),
};
