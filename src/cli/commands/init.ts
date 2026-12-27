import path from "node:path";
import { toPortableCommandPath } from "../../adapters/config-merge.js";
import { detectInstalledAdapters, getAdapter, listAdapters } from "../../adapters/registry.js";
import type { AgentAdapter } from "../../adapters/types.js";
import { ReRouteError } from "../../core/errors.js";
import { getFlag, hasFlag, type ParsedArgs } from "../args.js";
import { printJson } from "../output.js";

function resolveCommandPrefix(): string {
  const entry = process.argv[1];
  if (entry && path.basename(entry).toLowerCase() === "index.js") {
    return `node "${toPortableCommandPath(path.resolve(entry))}"`;
  }
  return "reroute";
}

export function runInitCommand(args: ParsedArgs): number {
  const cwd = process.cwd();
  const isGlobal = hasFlag(args, "global");
  const dryRun = hasFlag(args, "dry-run");
  const asJson = hasFlag(args, "json");
  const agentArg = getFlag(args, "agent");

  let targets: AgentAdapter[];
  if (!agentArg || agentArg === "auto") {
    const detected = detectInstalledAdapters(cwd);
    targets = detected.length > 0 ? detected : [...listAdapters()];
  } else if (agentArg === "all") {
    targets = [...listAdapters()];
  } else {
    const found = getAdapter(agentArg);
    if (!found) {
      const valid = listAdapters()
        .map((a) => a.id)
        .join(", ");
      throw new ReRouteError("UNKNOWN_AGENT", `Unknown agent '${agentArg}'. Available: ${valid}, all`);
    }
    targets = [found];
  }

  const commandPrefix = resolveCommandPrefix();
  const results = targets.map((adapter) =>
    adapter.install({
      cwd,
      global: isGlobal,
      dryRun,
      commandPrefix,
    }),
  );

  if (asJson) {
    printJson({ scope: isGlobal ? "global" : "local", dryRun, results });
    return 0;
  }

  for (const res of results) {
    process.stdout.write(`Configured ${res.adapter} (${isGlobal ? "global" : "local"}):\n`);
    for (const file of res.filesModified) {
      process.stdout.write(`  wrote: ${file}\n`);
    }
    for (const change of res.changes) {
      process.stdout.write(`  - ${change}\n`);
    }
    for (const note of res.notes) {
      process.stdout.write(`  note: ${note}\n`);
    }
  }
  process.stdout.write(
    "Existing config entries were preserved. Run `reroute doctor` to verify.\n",
  );
  return 0;
}
