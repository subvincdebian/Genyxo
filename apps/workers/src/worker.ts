import http from "http";
import path from "path";
import { NativeConnection, Worker } from "@temporalio/worker";
import * as activities from "./activities";
import { TEMPORAL_TASK_QUEUE } from "./shared/types";

const TEMPORAL_ADDRESS = process.env.TEMPORAL_ADDRESS || "localhost:7233";
const TEMPORAL_NAMESPACE = process.env.TEMPORAL_NAMESPACE || "default";
const HEALTH_PORT = Number(process.env.WORKER_HEALTH_PORT || 9091);

let ready = false;

function startHealthServer() {
  const server = http.createServer((req, res) => {
    if (req.url === "/health/liveness") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    if (req.url === "/health/readiness") {
      res.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: ready ? "ready" : "starting" }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(HEALTH_PORT, "0.0.0.0", () => {
    console.log(`[workers] Health server listening on :${HEALTH_PORT}`);
  });
  return server;
}

async function run() {
  const healthServer = startHealthServer();

  const connection = await NativeConnection.connect({
    address: TEMPORAL_ADDRESS,
  });

  const worker = await Worker.create({
    connection,
    namespace: TEMPORAL_NAMESPACE,
    taskQueue: TEMPORAL_TASK_QUEUE,
    workflowsPath: path.join(__dirname, "workflows"),
    activities,
    maxConcurrentActivityTaskExecutions: Number(
      process.env.WORKER_MAX_CONCURRENT_ACTIVITIES || 20,
    ),
    maxConcurrentWorkflowTaskExecutions: Number(
      process.env.WORKER_MAX_CONCURRENT_WORKFLOWS || 20,
    ),
  });

  ready = true;
  console.log(
    `[workers] Temporal worker connected to ${TEMPORAL_ADDRESS} (namespace=${TEMPORAL_NAMESPACE}, queue=${TEMPORAL_TASK_QUEUE})`,
  );

  const shutdown = () => {
    ready = false;
    worker.shutdown();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  try {
    await worker.run();
  } finally {
    await connection.close();
    healthServer.close();
  }
}

run().catch((err) => {
  console.error("[workers] Fatal worker error:", err);
  process.exit(1);
});
