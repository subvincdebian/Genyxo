export type SkillView = "popular" | "trending" | "official";
export type SkillSafety = "safe" | "caution" | "danger" | "unchecked";
export type SkillListing = { id: string; name: string; source: string; installs: number | null; installed: boolean };
export type SkillPage = { items: SkillListing[]; hasMore: boolean };
export type InstalledSkill = { id: string; name: string; description: string; source: string; url: string; partial: boolean; safety: SkillSafety; enabled: boolean };
export type SkillDetail = InstalledSkill & {
  installs: number | null;
  hash: string;
  audits: { provider: string; status: "pass" | "warn" | "fail"; summary: string }[];
  text: string;
  files: { path: string; size: number }[];
  installed: boolean;
  updateAvailable: boolean;
};
export type SkillChoices = { choices: { id: string; name: string }[] };
export const DIRECTORY_OFF = "The skill directory is not enabled";
const SKILL_QUERY = 100;
export const skillQuery = (text: string) =>
  text.trim().slice(0, SKILL_QUERY).replace(/\p{Cs}$/u, "").trim();
export const skillBody = (text: string) => text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
