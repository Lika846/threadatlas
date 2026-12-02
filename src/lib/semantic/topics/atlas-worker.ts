/**
 * Worker-thread entry for preparing the atlas (D4.1c.1, `atlas-host.ts`).
 *
 * Opens its own **read-only** connection to the database file it is given (as the diagnostics
 * do, `openReadOnly`), runs `prepareAtlas` (the same code the server ran on its main thread
 * before) with the trees computed inline (this thread is already off the main one), posts the
 * result and exits. Nothing is written, logged or kept: the connection is closed and the
 * thread ends with its memory.
 *
 * Messages to the host: `{ type: "started" }` once the code has loaded, then
 * `{ type: "done", result }`. Node loads this file directly (type stripping), as it does the
 * diagnostics' scripts: everything it imports uses erasable TypeScript syntax and relative
 * `.ts` imports.
 */
import { parentPort, workerData } from "node:worker_threads";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../../generated/prisma/client.ts";
import type { DbClient } from "../../db/client";
import { toDatabaseUrl } from "../../db/path.ts";
import { buildSectionTrees } from "../sections/tree.ts";
import { prepareAtlas, type Trees } from "./atlas.ts";
import type { PrepareRequest } from "./atlas-host.ts";
import { buildHierarchy } from "./themes.ts";

if (!parentPort) throw new Error("atlas-worker.ts must run in a worker thread");
const port = parentPort;
port.postMessage({ type: "started" });

const request = workerData as PrepareRequest;
const inline: Trees = { hierarchy: async (c) => buildHierarchy(c), sectionTrees: async (c, cuts) => buildSectionTrees(c, cuts) };
// The same client options as the app's readers (`db/client.ts`), on a read-only connection.
const adapter = new PrismaBetterSqlite3({ url: toDatabaseUrl(request.dbPath), readonly: true, fileMustExist: true, timeout: 5_000 });
const db = new PrismaClient({ adapter, omit: { message: { rawContentJson: true } }, errorFormat: "minimal", log: [] }) as unknown as DbClient;
try {
  const result = await prepareAtlas(db, { method: request.method, sectionLimit: request.sectionLimit, trees: inline, configs: request.configs, labels: request.labels });
  port.postMessage({ type: "done", result });
} finally {
  await db.$disconnect();
}
