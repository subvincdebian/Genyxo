import { startFakeBackend } from "./fake-backend";

/** Runs the fake backend for the whole run; tests that need it skip when it could not start. */
export default async function globalSetup() {
  const server = await startFakeBackend();
  return async () => {
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
