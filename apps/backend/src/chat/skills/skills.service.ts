import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { createHash } from "node:crypto";
import { In, Repository } from "typeorm";
import type { QueryDeepPartialEntity } from "typeorm/query-builder/QueryPartialEntity";
import { WorkspaceRecord } from "../workspace/workspace-record.entity";
import {
  browseDirectory,
  directoryAudits,
  directorySkill,
  githubSkill,
  isGithubId,
  safetyOf,
  searchDirectory,
  type SkillAudit,
  type SkillFile,
  type SkillPackage,
  type SkillSafety,
  type SkillView,
} from "./skill-source";

const PAGE = 24;
const SEARCH_LIMIT = 48;
const MAX_INSTALLED = 50;
const CACHE_MS = 10 * 60_000;
const CACHE_ENTRIES = 200;

export interface InstalledSkill {
  id: string;
  name: string;
  description: string;
  source: string;
  url: string;
  hash: string;
  partial: boolean;
  safety: SkillSafety;
  enabled: boolean;
}

const recordKey = (id: string) => createHash("sha256").update(id).digest("hex");

@Injectable()
export class SkillsService {
  private readonly cache = new Map<string, { until: number; value: unknown }>();

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
  ) {}

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value as T;
    const value = await load();
    this.cache.delete(key);
    if (this.cache.size >= CACHE_ENTRIES)
      this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { until: Date.now() + CACHE_MS, value });
    return value;
  }

  async catalog(userId: number, input: Record<string, unknown>) {
    const query = typeof input.query === "string" ? input.query.trim() : "";
    const view = typeof input.view === "string" ? input.view : "popular";
    const page = Number(input.page ?? 0);
    if (
      query.length > 100 ||
      !["popular", "trending", "official"].includes(view) ||
      !Number.isInteger(page) ||
      page < 0 ||
      page > 400
    )
      throw new BadRequestException("Invalid skill search");
    const [found, installed] = await Promise.all([
      query.length > 1
        ? this.cached(`search:${query.toLowerCase()}`, () =>
            searchDirectory(query, SEARCH_LIMIT),
          )
        : this.cached(`view:${view}:${page}`, () =>
            browseDirectory(view as SkillView, page, PAGE),
          ),
      this.installed(userId),
    ]);
    const mine = new Set(installed.map((skill) => skill.id));
    return {
      items: found.items.map((item) => ({
        ...item,
        installed: mine.has(item.id),
      })),
      hasMore: found.hasMore,
    };
  }

  async installed(userId: number): Promise<InstalledSkill[]> {
    const rows = await this.records.find({
      where: { userId, kind: "skill" },
      order: { id: "DESC" },
    });
    return rows.map((row) => row.data as InstalledSkill);
  }

  private async stored(userId: number, id: string) {
    const rows = await this.records.find({
      where: {
        userId,
        kind: In(["skill", "skill-files"]),
        recordKey: recordKey(id),
      },
    });
    const skill = rows.find((row) => row.kind === "skill");
    if (!skill) return null;
    return {
      row: skill,
      skill: skill.data as InstalledSkill,
      files: (rows.find((row) => row.kind === "skill-files")?.data.files ||
        []) as SkillFile[],
    };
  }

  private githubBasic() {
    const id = this.config.get<string>("GITHUB_INTEGRATION_CLIENT_ID");
    const secret = this.config.get<string>("GITHUB_INTEGRATION_CLIENT_SECRET");
    return id && secret
      ? Buffer.from(`${id}:${secret}`).toString("base64")
      : "";
  }

  private async fetchPackage(id: string): Promise<SkillPackage> {
    if (!isGithubId(id)) return directorySkill(id);
    const found = await githubSkill({ id }, this.githubBasic());
    if ("choices" in found) throw new NotFoundException("Skill not found");
    return found;
  }

  private async audits(skill: SkillPackage): Promise<SkillAudit[] | null> {
    if (!isGithubId(skill.id)) return directoryAudits(skill.id);
    return directoryAudits(
      `${skill.source}/${skill.name.replace(/[^\w.-]+/g, "-")}`,
    ).catch(() => null);
  }

  async detail(userId: number, input: { id?: unknown; link?: unknown }) {
    let found: SkillPackage;
    if (input.link !== undefined) {
      const linked = await githubSkill(
        { link: input.link },
        this.githubBasic(),
      );
      if ("choices" in linked) return linked;
      found = linked;
    } else {
      if (typeof input.id !== "string" || !input.id)
        throw new BadRequestException("Unknown skill");
      const own = await this.stored(userId, input.id);
      try {
        found = await this.fetchPackage(input.id);
      } catch (error) {
        if (!own) throw error;
        return this.present(
          { ...own.skill, installs: null, files: own.files },
          own.skill.safety,
          [],
          own.skill,
        );
      }
    }
    const [own, audits] = await Promise.all([
      this.stored(userId, found.id),
      this.audits(found),
    ]);
    return this.present(found, safetyOf(audits), audits || [], own?.skill);
  }

  private present(
    skill: SkillPackage,
    safety: SkillSafety,
    audits: SkillAudit[],
    own?: InstalledSkill,
  ) {
    const { files, ...rest } = skill;
    return {
      id: rest.id,
      name: rest.name,
      description: rest.description,
      source: rest.source,
      url: rest.url,
      installs: rest.installs,
      hash: rest.hash,
      partial: rest.partial,
      safety,
      audits,
      text: files.find((file) => file.path === "SKILL.md")?.contents || "",
      files: files.map(({ path, contents }) => ({
        path,
        size: contents.length,
      })),
      installed: Boolean(own),
      enabled: own?.enabled ?? false,
      updateAvailable: Boolean(own && own.hash !== rest.hash),
    };
  }

  async install(
    userId: number,
    input: { id?: unknown; hash?: unknown; accepted?: unknown },
  ) {
    if (typeof input.id !== "string" || typeof input.hash !== "string")
      throw new BadRequestException("Unknown skill");
    const found = await this.fetchPackage(input.id);
    if (found.hash !== input.hash)
      throw new ConflictException(
        "The skill changed while you were reading it. Open it again.",
      );
    const safety = safetyOf(await this.audits(found));
    if (safety === "danger")
      throw new ForbiddenException(
        "Security checks found this skill dangerous, so it cannot be added",
      );
    if (safety !== "safe" && input.accepted !== true)
      throw new ConflictException("Confirm that you trust this skill");
    const installed = await this.installed(userId);
    const prior = installed.find((skill) => skill.id === found.id);
    if (!prior && installed.length >= MAX_INSTALLED)
      throw new BadRequestException(
        `You can add up to ${MAX_INSTALLED} skills. Remove one first.`,
      );
    const data: InstalledSkill = {
      id: found.id,
      name: found.name,
      description: found.description,
      source: found.source,
      url: found.url,
      hash: found.hash,
      partial: found.partial,
      safety,
      enabled: prior?.enabled ?? true,
    };
    const key = recordKey(found.id);
    const rows = [
      { userId, kind: "skill", recordKey: key, data },
      {
        userId,
        kind: "skill-files",
        recordKey: key,
        data: { files: found.files },
      },
    ];
    await this.records.upsert(
      rows as QueryDeepPartialEntity<WorkspaceRecord>[],
      ["userId", "kind", "recordKey"],
    );
    return data;
  }

  async setEnabled(userId: number, id: unknown, enabled: unknown) {
    if (typeof id !== "string" || typeof enabled !== "boolean")
      throw new BadRequestException("Invalid skill setting");
    const own = await this.stored(userId, id);
    if (!own) throw new NotFoundException("Skill not found");
    own.row.data = { ...own.skill, enabled };
    await this.records.save(own.row);
    return own.row.data as InstalledSkill;
  }

  async remove(userId: number, id: unknown) {
    if (typeof id !== "string") throw new BadRequestException("Unknown skill");
    await this.records.delete({
      userId,
      kind: In(["skill", "skill-files"]),
      recordKey: recordKey(id),
    });
    return { success: true };
  }

  async active(userId: number) {
    return (await this.installed(userId)).filter((skill) => skill.enabled);
  }

  async open(userId: number, id: string) {
    const own = await this.stored(userId, id);
    return own?.skill.enabled ? own : null;
  }
}
