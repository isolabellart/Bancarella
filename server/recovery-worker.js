import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import { backup, restore } from "./recovery.js";

// SQLite integrity checks and inventory scans can run for seconds on large stores.
// Keep them off the request event loop and never import the application entry point.
const { action, source, work, root, studio, password } = workerData;
try {
  let file = source;
  if (action === "backup") {
    const db = new Database(source, { readonly: true, fileMustExist: true });
    try {
      file = await backup(db, work, password, studio);
    } finally {
      db.close();
    }
  }
  const result = await restore(file, root, password, {
    studio,
    stage: action === "stage",
  });
  parentPort.postMessage({ result, file });
} catch {
  parentPort.postMessage(null);
}
