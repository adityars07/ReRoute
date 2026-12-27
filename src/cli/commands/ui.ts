import { loadConfig } from "../../core/config.js";
import { openDatabase } from "../../core/storage/db.js";
import { startDashboardServer } from "../../dashboard/server.js";
import { getNumberFlag, type ParsedArgs } from "../args.js";

export async function runUiCommand(args: ParsedArgs): Promise<number> {
  const port = getNumberFlag(args, "port") ?? 4141;
  const config = loadConfig();
  const handle = openDatabase();
  const dash = await startDashboardServer({ db: handle.db, config, port });

  process.stdout.write(`ReRoute dashboard running locally at ${dash.url} (127.0.0.1 only)\n`);
  process.stdout.write("Press Ctrl+C to stop.\n");

  await new Promise<void>((resolve) => {
    const stop = (): void => {
      void dash.close().finally(() => {
        handle.close();
        resolve();
      });
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });

  return 0;
}
