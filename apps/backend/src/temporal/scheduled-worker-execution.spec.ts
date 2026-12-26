import { BadRequestException } from "@nestjs/common";
import type { Repository } from "typeorm";
import type { ScheduledService } from "../chat/scheduled/scheduled.service";
import type { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { executeScheduledWorkerDelivery } from "./scheduled-worker-execution";

const body = {
  taskId: 19,
  userId: 71,
  scheduleId: "genyxo-task-19",
  triggeredAt: "2026-12-22T13:00:00.000Z",
};
const key = (input: typeof body) =>
  `scheduled:${input.taskId}:${input.triggeredAt}`;
type Records = Pick<Repository<WorkspaceRecord>, "findOne" | "insert">;

function double(uniqueCode = "ER_DUP_ENTRY") {
  const rows = new Map<string, WorkspaceRecord>();
  const findOne = jest.fn(
    async ({ where }: { where: Partial<WorkspaceRecord> }) => {
      if (where.kind === "task") {
        return where.id === body.taskId && where.userId === body.userId
          ? { id: body.taskId, userId: body.userId, kind: "task" }
          : null;
      }
      return rows.get(JSON.stringify(where)) ?? null;
    },
  );
  const insert = jest.fn(async (record: WorkspaceRecord) => {
    const { userId, kind, recordKey } = record;
    const identity = JSON.stringify({ userId, kind, recordKey });
    if (rows.has(identity))
      throw Object.assign(new Error("unique"), { code: uniqueCode });
    // Test double of the unique committed insert: no provider, DB or production jobs.
    rows.set(identity, record);
  });
  return {
    records: { findOne, insert } as unknown as Records,
    rows,
    findOne,
    insert,
  };
}

const runner = () => ({
  run: jest
    .fn<
      ReturnType<ScheduledService["run"]>,
      Parameters<ScheduledService["run"]>
    >()
    .mockResolvedValue("recorded"),
});

describe("Temporal scheduled worker delivery claim", () => {
  it.each(["ER_DUP_ENTRY", "23505"])(
    "replayed/concurrent duplicate acquires one start (%s)",
    async (code) => {
      const { records, rows } = double(code);
      const first = runner(),
        laterProcess = runner();
      const [a, b] = await Promise.all([
        executeScheduledWorkerDelivery(records, first, body, key(body)),
        executeScheduledWorkerDelivery(records, laterProcess, body, key(body)),
      ]);
      expect([a.status, b.status].sort()).toEqual(["completed", "skipped"]);
      expect(
        first.run.mock.calls.length + laterProcess.run.mock.calls.length,
      ).toBe(1);
      expect(rows.size).toBe(1);
      const restarted = runner();
      await expect(
        executeScheduledWorkerDelivery(records, restarted, body, key(body)),
      ).resolves.toMatchObject({ status: "skipped" });
      expect(restarted.run).not.toHaveBeenCalled();
      const differentSlot = {
        ...body,
        triggeredAt: "2026-12-23T13:00:00.000Z",
      };
      await expect(
        executeScheduledWorkerDelivery(
          records,
          restarted,
          differentSlot,
          key(differentSlot),
        ),
      ).resolves.toMatchObject({ status: "completed" });
      expect(restarted.run).toHaveBeenCalledTimes(1);
    },
  );

  it("does not retry a claim if execution rejected or its result was lost", async () => {
    const { records, rows } = double();
    const scheduled = runner();
    scheduled.run.mockRejectedValueOnce(
      new Error("simulated loss after claim"),
    );
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
    ).resolves.toMatchObject({
      status: "failed",
      error: "Task result unconfirmed",
    });
    expect(rows.size).toBe(1);
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
    ).resolves.toMatchObject({ status: "skipped" });
    expect(scheduled.run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["not-admitted", "skipped", "Task not admitted"],
    ["recorded-failure", "failed", "Task recorded a failure"],
    ["unconfirmed", "failed", "Task result unconfirmed"],
  ] as const)(
    "maps a %s lease outcome without inviting retry",
    async (outcome, status, error) => {
      const { records } = double();
      const scheduled = runner();
      scheduled.run.mockResolvedValueOnce(outcome);
      await expect(
        executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
      ).resolves.toMatchObject({ status, error });
      await expect(
        executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
      ).resolves.toMatchObject({
        status: "skipped",
        error: "Scheduled delivery already claimed",
      });
      expect(scheduled.run).toHaveBeenCalledTimes(1);
    },
  );

  it("passes only an explicit manual delivery as manual, never a legacy replay", async () => {
    const { records, insert } = double();
    const scheduled = runner();
    const manual = { ...body, triggerMode: "manual" };
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, manual, key(body)),
    ).resolves.toMatchObject({ status: "completed" });
    expect(scheduled.run).toHaveBeenCalledWith(expect.any(Object), false);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        recordKey: key(body),
        data: expect.objectContaining({ triggerMode: "manual" }),
      }),
    );
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
    ).resolves.toMatchObject({ status: "skipped" });
    expect(scheduled.run).toHaveBeenCalledTimes(1);
  });

  it("validates canonical worker identity, calendar time and header before touching data", async () => {
    const { records, findOne, insert } = double();
    const scheduled = runner();
    const invalidDate = { ...body, triggeredAt: "2026-02-30T00:00:00.000Z" };
    for (const [payload, header] of [
      [body, undefined],
      [body, [key(body)]],
      [body, key(body) + " "],
      [body, "scheduled:20:2026-12-22T13:00:00.000Z"],
      [invalidDate, key(invalidDate)],
      [{ ...body, triggeredAt: "2026-12-22T13:00:00Z" }, key(body)],
      [{ ...body, scheduleId: "genyxo-task-99" }, key(body)],
      [{ ...body, taskId: "19" }, key(body)],
      [{ ...body, userId: 0 }, key(body)],
      [{ ...body, triggerMode: null }, key(body)],
      [{ ...body, triggerMode: "scheduled" }, key(body)],
      [null, key(body)],
    ])
      await expect(
        executeScheduledWorkerDelivery(records, scheduled, payload, header),
      ).rejects.toBeInstanceOf(BadRequestException);
    expect(findOne).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(scheduled.run).not.toHaveBeenCalled();
  });

  it("does not reserve a key for a missing/foreign task or run if the durable write cannot be proven", async () => {
    const { records, insert, rows } = double();
    const scheduled = runner();
    await expect(
      executeScheduledWorkerDelivery(
        records,
        scheduled,
        { ...body, userId: 72 },
        key(body),
      ),
    ).resolves.toMatchObject({ status: "skipped", error: "Task not found" });
    expect(insert).not.toHaveBeenCalled();
    const failed = new Error("storage unavailable");
    insert.mockRejectedValueOnce(failed);
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
    ).rejects.toBe(failed);
    const unrelated = Object.assign(new Error("wrong constraint"), {
      code: "23505",
    });
    insert.mockRejectedValueOnce(unrelated);
    await expect(
      executeScheduledWorkerDelivery(records, scheduled, body, key(body)),
    ).rejects.toBe(unrelated);
    expect(rows.size).toBe(0);
    expect(scheduled.run).not.toHaveBeenCalled();
  });

  it("stores only a namespaced, owner-bound claim before invoking the scheduled service", async () => {
    const { records, rows, insert } = double();
    const scheduled = runner();
    scheduled.run.mockImplementation(async () => {
      expect(rows.size).toBe(1);
      return "recorded";
    });
    await executeScheduledWorkerDelivery(records, scheduled, body, key(body));
    expect(insert).toHaveBeenCalledWith({
      userId: 71,
      kind: "scheduled-run",
      recordKey: key(body),
      data: {
        taskId: 19,
        scheduleId: body.scheduleId,
        triggeredAt: body.triggeredAt,
      },
    });
    expect(scheduled.run).toHaveBeenCalledWith(
      { id: 19, userId: 71, kind: "task" },
      true,
    );
  });
});
