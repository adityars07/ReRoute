/**
 * Zero-dependency CLI argument parser handling flags, booleans, repeated flags, and `--`.
 */

export interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
  rest: string[];
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();
  const rest: string[] = [];

  const dashDashIndex = argv.indexOf("--");
  const mainArgs = dashDashIndex === -1 ? argv : argv.slice(0, dashDashIndex);
  if (dashDashIndex !== -1) {
    rest.push(...argv.slice(dashDashIndex + 1));
  }

  for (let i = 0; i < mainArgs.length; i += 1) {
    const arg = mainArgs[i];
    if (arg === undefined) {
      continue;
    }

    if (arg.startsWith("--") && arg.length > 2) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const value = arg.slice(eqIdx + 1);
        pushFlag(flags, key, value);
        continue;
      }

      const key = arg.slice(2);
      const next = mainArgs[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        pushFlag(flags, key, next);
        i += 1;
      } else {
        pushFlag(flags, key, "true");
      }
      continue;
    }

    if (arg === "-h") {
      pushFlag(flags, "help", "true");
      continue;
    }
    if (arg === "-v") {
      pushFlag(flags, "version", "true");
      continue;
    }

    positionals.push(arg);
  }

  return { positionals, flags, rest };
}

function pushFlag(flags: Map<string, string[]>, key: string, value: string): void {
  const existing = flags.get(key);
  if (existing) {
    existing.push(value);
  } else {
    flags.set(key, [value]);
  }
}

export function hasFlag(args: ParsedArgs, name: string): boolean {
  const vals = args.flags.get(name);
  if (!vals || vals.length === 0) {
    return false;
  }
  return vals[vals.length - 1] !== "false";
}

export function getFlag(args: ParsedArgs, name: string): string | undefined {
  const vals = args.flags.get(name);
  if (!vals || vals.length === 0) {
    return undefined;
  }
  return vals[vals.length - 1];
}

export function getFlags(args: ParsedArgs, name: string): string[] {
  return args.flags.get(name) ?? [];
}

export function getNumberFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = getFlag(args, name);
  if (raw === undefined) {
    return undefined;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}
