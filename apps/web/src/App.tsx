import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { AsciiGlowField } from "./components/AsciiGlowField.js";
import { ReRouteLogo, RouteFlowDiagram } from "./components/Brand.js";

const INSTALL_GLOBAL = "npm install -g @adityars/reroute";
const INSTALL_SHORT = "npm i -g @adityars/reroute";
const INIT_CMD = "reroute init";

function CommandBox({ command, label }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={label ?? `Copy command: ${command}`}
      className="group flex w-full items-center justify-between gap-4 rounded-xl border border-[#222226] bg-[#0a0a0c] px-5 py-4 text-left font-mono text-sm text-zinc-200 transition hover:border-[#5eead4]/50 hover:bg-[#0f1214]"
    >
      <span className="truncate">{command}</span>
      {copied ? (
        <Check className="h-4 w-4 shrink-0 text-[#5eead4]" />
      ) : (
        <Copy className="h-4 w-4 shrink-0 text-zinc-600 transition group-hover:text-zinc-300" />
      )}
    </button>
  );
}

export function App() {
  const [copiedHero, setCopiedHero] = useState(false);

  function copyHeroCmd() {
    void navigator.clipboard.writeText(INSTALL_SHORT);
    setCopiedHero(true);
    setTimeout(() => setCopiedHero(false), 1500);
  }

  return (
    <div className="min-h-screen bg-black text-zinc-100">
      {/* Top nav */}
      <header className="relative z-20 border-b border-transparent">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <a href="#top" className="focus:outline-none">
            <ReRouteLogo />
          </a>

          <nav aria-label="Primary navigation" className="flex items-center gap-7 font-mono text-[11px] tracking-[0.12em] text-zinc-400">
            <a href="#how-it-works" className="transition hover:text-white">
              HOW IT WORKS
            </a>
            <a href="#agents" className="transition hover:text-white">
              AGENTS
            </a>
            <a href="#install" className="transition hover:text-white">
              INSTALL
            </a>
          </nav>
        </div>
      </header>

      <main id="top">
        {/* Hero with subtle teal + amber ASCII flow glow */}
        <section className="relative overflow-hidden pb-12 pt-16 sm:pt-24">
          <AsciiGlowField
            rows={26}
            cols={132}
            className="ascii-mask-hero absolute inset-x-0 -top-12 h-[460px] opacity-90 sm:h-[520px]"
          />

          <div className="relative z-10 mx-auto flex max-w-4xl flex-col items-center px-6 text-center">
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-white sm:text-6xl md:text-[64px]">
              Your agent shouldn&rsquo;t solve the same bug twice.
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              ReRoute remembers the steps that made your tests pass, and hands them back when a similar task comes along.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <a
                href="#install"
                className="inline-flex items-center justify-center rounded-xl bg-white px-6 py-3 text-sm font-medium text-black transition hover:bg-zinc-200"
              >
                Get started
              </a>

              <button
                type="button"
                onClick={copyHeroCmd}
                aria-label={`Copy ${INSTALL_SHORT}`}
                className="inline-flex items-center gap-2.5 rounded-xl border border-[#27272a] bg-black/80 px-5 py-3 font-mono text-sm text-zinc-300 backdrop-blur transition hover:border-[#5eead4]/50 hover:text-white"
              >
                <span>{INSTALL_SHORT}</span>
                {copiedHero ? (
                  <Check className="h-3.5 w-3.5 text-[#5eead4]" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-zinc-500" />
                )}
              </button>
            </div>

            {/* Example session terminal card */}
            <div className="mt-10 w-full max-w-xl overflow-hidden rounded-xl border border-[#232327] bg-[#070709]/95 text-left shadow-2xl shadow-black/60 backdrop-blur">
              <div className="border-b border-[#1c1c20] px-5 py-2.5 font-mono text-[11px] text-zinc-500">
                example session
              </div>
              <div className="space-y-2 px-5 py-4 font-mono text-[13px] leading-relaxed">
                <p className="text-zinc-300">&gt; fix the failing auth test</p>
                <p className="text-[#5eead4]">reroute: similar route found</p>
                <p className="pl-4 text-zinc-400">1. npm test -- auth</p>
                <p className="pl-4 text-zinc-400">2. check src/auth/session.ts</p>
                <p className="text-[#5eead4]">&#10003; tests passed</p>
              </div>
            </div>
          </div>
        </section>

        {/* Flow diagram: without memory vs with ReRoute */}
        <section className="mx-auto max-w-5xl px-6 pb-20 pt-2">
          <RouteFlowDiagram />
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mx-auto max-w-5xl px-6 py-16">
          <h2 className="text-3xl font-semibold tracking-tight text-white">How it works</h2>
          <div className="mt-8 grid gap-10 md:grid-cols-3">
            {[
              {
                title: "1. Record",
                body: "While your agent works, ReRoute notes the files it edits and the commands it runs. File contents are never stored.",
              },
              {
                title: "2. Save",
                body: "When real tests pass after the last edit, those steps become a verified route. Secrets are redacted first.",
              },
              {
                title: "3. Recall",
                body: "On a similar task, the agent gets the route as a hint to check against your code. Weak matches return nothing.",
              },
            ].map((item) => (
              <article key={item.title} className="border-t border-[#222226] pt-5">
                <h3 className="text-base font-semibold text-white">{item.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Built for the tools you use */}
        <section id="agents" className="mx-auto max-w-5xl px-6 py-16">
          <h2 className="text-3xl font-semibold tracking-tight text-white">Built for the tools you use</h2>
          <div className="mt-8 grid gap-10 md:grid-cols-3">
            <article className="border-t border-[#222226] pt-5">
              <h3 className="text-base font-semibold text-white">Automatic adapters</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, and OpenCode. Currently fixture-tested against documented schemas; not yet live-tested against agent binaries.
              </p>
            </article>
            <article className="border-t border-[#222226] pt-5">
              <h3 className="text-base font-semibold text-white">MCP &amp; any terminal</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                Works with any MCP client via <code className="text-zinc-200">reroute mcp</code> or from any shell with <code className="text-zinc-200">reroute run -- &lt;cmd&gt;</code>.
              </p>
            </article>
            <article className="border-t border-[#222226] pt-5">
              <h3 className="text-base font-semibold text-white">Your data</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                Stored locally in <code className="text-zinc-200">.reroute/</code> using SQLite and FTS5. No account, no cloud, no telemetry.
              </p>
            </article>
          </div>
        </section>

        {/* Install */}
        <section id="install" className="mx-auto max-w-5xl px-6 pb-20 pt-16">
          <h2 className="text-3xl font-semibold tracking-tight text-white">Install</h2>
          <div className="mt-8 max-w-2xl space-y-3">
            <CommandBox command={INSTALL_GLOBAL} label="Copy global install command" />
            <CommandBox command={INIT_CMD} label="Copy init command" />
          </div>
        </section>
      </main>

      <footer className="border-t border-[#18181b] py-10">
        <div className="mx-auto max-w-5xl px-6 text-sm text-zinc-500">
          ReRoute, procedural memory for coding agents.
        </div>
      </footer>
    </div>
  );
}
