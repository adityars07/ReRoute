import { useState } from "react";
import { Check, Copy } from "lucide-react";

const DOC_SECTIONS = [
  {
    title: "Install",
    caption: "Add the command to your machine.",
    command: "npm install -g @adityars/reroute",
  },
  {
    title: "Connect your agent",
    caption: "Run this inside your project.",
    command: "reroute init",
  },
  {
    title: "Find a route",
    caption: "Search from any terminal.",
    command: 'reroute search "auth test"',
  },
  {
    title: "Remove a route",
    caption: "Delete one you no longer trust.",
    command: "reroute forget <id>",
  },
  {
    title: "Run and record tests",
    caption: "Wrap any real test command without altering its exit code.",
    command: "reroute run -- npm test",
  },
  {
    title: "MCP server",
    caption: "Expose recall_route, save_route, and record_outcome over stdio.",
    command: "reroute mcp",
  },
] as const;

export function DocsPage() {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  function copy(cmd: string) {
    void navigator.clipboard.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 1500);
  }

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight text-white">Get started</h1>

      <div className="space-y-7">
        {DOC_SECTIONS.map((sec) => (
          <section key={sec.title} className="space-y-2">
            <h2 className="text-[15px] font-semibold text-white">{sec.title}</h2>
            <p className="text-xs text-zinc-400">{sec.caption}</p>
            <button
              type="button"
              onClick={() => copy(sec.command)}
              aria-label={`Copy ${sec.command}`}
              className="group flex w-full items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-4 py-3.5 text-left font-mono text-sm text-zinc-200 transition hover:border-[#5eead4]/50"
            >
              <span className="truncate">{sec.command}</span>
              {copiedCmd === sec.command ? (
                <Check className="h-4 w-4 shrink-0 text-[#5eead4]" />
              ) : (
                <Copy className="h-4 w-4 shrink-0 text-zinc-600 transition group-hover:text-zinc-300" />
              )}
            </button>
          </section>
        ))}
      </div>
    </div>
  );
}
