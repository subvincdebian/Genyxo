import { ScheduledTaskWorkflow } from "./scheduled-task.workflow";

const mockExecute = jest.fn(async (input: { taskId: number }) => ({
  taskId: input.taskId,
  status: "completed",
}));
jest.mock("@temporalio/workflow", () => ({
  proxyActivities: () => ({
    executeScheduledTaskRun: (input: { taskId: number }) => mockExecute(input),
  }),
}));

const oldInput = {
  taskId: 1,
  userId: 2,
  scheduleId: "genyxo-task-1",
};
const triggeredAt = "2026-12-22T14:31:00.000Z";

describe("scheduled workflow inputs without a Temporal server", () => {
  beforeEach(() => {
    mockExecute.mockClear();
    jest.useFakeTimers({ now: new Date(triggeredAt) });
  });
  afterEach(() => jest.useRealTimers());

  it.each([oldInput, { ...oldInput, triggeredAt }])(
    "preserves the old activity command fields for %j",
    async (input) => {
      await expect(ScheduledTaskWorkflow(input)).resolves.toEqual({
        taskId: 1,
        status: "completed",
      });
      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(mockExecute.mock.calls[0][0]).toStrictEqual({
        ...oldInput,
        triggeredAt,
      });
      expect(mockExecute.mock.calls[0][0]).not.toHaveProperty("triggerMode");
    },
  );

  it("forwards the marker only for a newly authorized manual input", async () => {
    const input = { ...oldInput, triggeredAt, triggerMode: "manual" } as const;
    await ScheduledTaskWorkflow(input);
    expect(mockExecute.mock.calls[0][0]).toStrictEqual(input);
  });
});
