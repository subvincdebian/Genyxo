import type { UserLimit } from "../common/limits/user-limits.service";

export const AI_LIMIT: UserLimit = { name: "ai", minute: 30, day: 1_500 };

export const AI_HELP_LIMIT: UserLimit = {
  name: "ai-help",
  minute: 40,
  day: 2_000,
};

export const MEETING_LIMIT: UserLimit = {
  name: "meeting-notes",
  minute: 4,
  day: 30,
};

export const OPEN_ANSWERS = 6;
export const OPEN_ANSWER_SECONDS = 10 * 60;
