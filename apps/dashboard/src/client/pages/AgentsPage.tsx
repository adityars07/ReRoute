import { useEffect, useState } from "react";
import { fetchAgents, type AgentCheck } from "../lib/api.js";

export function AgentsPage() {
  const [agents, setAgents] = useState<AgentCheck[]>([]);

  useEffect(() => {
    void fetchAgents().then(setAgents).catch(() => setAgents([]));
  }, []);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-semibold tracking-tight text-white">Agents</h1>
        <p className="text-sm text-zinc-400">
          Real connection status for this directory. Adapters are fixture-tested against documented schemas; live binary testing is pending.
        </p>
      </div>

      <div className="space-y-3">
        {agents.map((agent) => {
          const connected = agent.hooksInstalled;
          return (
            <section
              key={agent.adapter}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4"
            >
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-[15px] font-medium text-white">{agent.displayName}</h2>
                <p className="text-xs text-zinc-400">
                  {connected
                    ? "Connected through hooks"
                    : agent.mcpConfigured
                      ? "MCP configured · hooks not installed"
                      : `${agent.supportMode === "automatic" ? "Automatic adapter ready" : "Manual"} · ${agent.initCommand}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-mono text-[11px] text-zinc-500">
                  {agent.liveTested ? "live-tested" : "fixture-tested"}
                </span>
                <span
                  className={`font-mono text-xs font-medium ${
                    connected ? "text-[#5eead4]" : "text-zinc-400"
                  }`}
                >
                  {connected ? "Connected" : "Not connected"}
                </span>
              </div>
            </section>
          );
        })}

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-[15px] font-medium text-white">MCP clients</h2>
            <p className="text-xs text-zinc-400">
              The agent calls ReRoute itself via <code className="text-zinc-300">reroute mcp</code>
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-[#5eead4]">Available</span>
        </section>
      </div>
    </div>
  );
}
