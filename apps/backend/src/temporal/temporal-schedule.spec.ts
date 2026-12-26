import { ConfigService } from "@nestjs/config";
import type { Client, ScheduleSpec } from "@temporalio/client";
import { encodeScheduleSpec } from "@temporalio/client/lib/schedule-helpers";
import { TemporalService } from "./temporal.service";

function fixture() {
  const service = new TemporalService(new ConfigService());
  const update = jest.fn().mockRejectedValue(new Error("not found"));
  const create = jest.fn();
  const client = jest.spyOn(service, "getClient").mockResolvedValue({
    schedule: { getHandle: jest.fn().mockReturnValue({ update }), create },
  } as unknown as Client);
  const createdSpec = (): ScheduleSpec => create.mock.calls[0][0].spec;
  return { service, client, create, createdSpec };
}

describe("Temporal calendar encoding (no Temporal server)", () => {
  it("marks only the explicit Run Now workflow input as manual", async () => {
    const { service, client, create } = fixture();
    const start = jest.fn();
    const existing = await service.getClient();
    client.mockResolvedValue({
      ...existing,
      workflow: { start },
    } as unknown as Client);

    await service.triggerTaskNow(1, 2);
    expect(start).toHaveBeenCalledWith(
      "ScheduledTaskWorkflow",
      expect.objectContaining({
        args: [
          {
            taskId: 1,
            userId: 2,
            scheduleId: "genyxo-task-1",
            triggeredAt: expect.any(String),
            triggerMode: "manual",
          },
        ],
      }),
    );

    await service.upsertTaskSchedule(
      1,
      2,
      { repeat: "daily", date: "2026-12-24", time: "08:00" },
      "Europe/Kyiv",
      "active",
    );
    expect(create.mock.calls[0][0].action.args).toEqual([
      { taskId: 1, userId: 2, scheduleId: "genyxo-task-1" },
    ]);
  });

  it.each([
    ["2026-01-15", 1],
    ["2026-12-15", 12],
  ])("encodes one-off %s with the public month enum", async (date, month) => {
    const { service, create, createdSpec } = fixture();
    await service.upsertTaskSchedule(
      1,
      2,
      { repeat: "once", date, time: "08:00" },
      "Europe/Kyiv",
      "active",
    );
    const encoded = encodeScheduleSpec(createdSpec());
    expect(encoded.structuredCalendar?.[0].month).toEqual([
      { start: month, end: month, step: 1 },
    ]);
    expect(create.mock.calls[0][0].state.remainingActions).toBe(1);
  });

  it.each([
    ["daily", "2026-12-24", "2026-12-24T06:00:00.000Z"],
    ["weekly", "2026-12-24", "2026-12-24T06:00:00.000Z"],
    ["monthly", "2026-12-24", "2026-12-24T06:00:00.000Z"],
    ["weekdays", "2026-12-26", "2026-12-28T06:00:00.000Z"],
    ["daily", "2026-07-24", "2026-07-24T05:00:00.000Z"],
  ] as const)(
    "puts the first eligible %s slot at %s or later",
    async (repeat, date, boundary) => {
      const { service, createdSpec } = fixture();
      await service.upsertTaskSchedule(
        1,
        2,
        { repeat, date, time: "08:00" },
        "Europe/Kyiv",
        "active",
      );
      const spec = createdSpec();
      const expected = new Date(boundary);
      expect(spec.startAt).toEqual(expected);
      expect(encodeScheduleSpec(spec).startTime).toEqual(
        encodeScheduleSpec({ startAt: expected }).startTime,
      );
    },
  );

  it.each([
    ["2026-03-29", "03:30", "Europe/Kyiv", "daily"],
    ["2026-10-25", "03:30", "Europe/Kyiv", "once"],
    ["2026-11-01", "01:30", "America/New_York", "weekly"],
    ["2026-10-04", "02:10", "Australia/Lord_Howe", "once"],
  ] as const)(
    "rejects a nonexistent or ambiguous initial slot %s %s %s before client access",
    async (date, time, zone, repeat) => {
      const { service, client, create } = fixture();
      await expect(
        service.upsertTaskSchedule(
          1,
          2,
          { repeat, date, time },
          zone,
          "active",
        ),
      ).rejects.toThrow(/missing or ambiguous/);
      expect(client).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
});
