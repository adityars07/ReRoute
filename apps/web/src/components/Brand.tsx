export function ReRouteLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M5 17C5 10.5 10 10.5 12 10.5C14 10.5 17 10.5 19 6.5"
          stroke="#5eead4"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="5" cy="17.5" r="2.7" fill="#f59e0b" />
        <circle cx="19" cy="6.5" r="2.4" fill="#5eead4" />
      </svg>
      <span
        className={`font-semibold tracking-tight text-[#5eead4] ${compact ? "text-lg" : "text-[17px]"}`}
      >
        ReRoute
      </span>
    </span>
  );
}

export function RouteFlowDiagram() {
  return (
    <div className="mx-auto w-full max-w-4xl px-2 py-8">
      <svg
        viewBox="0 0 920 260"
        className="h-auto w-full"
        role="img"
        aria-label="Comparison showing a winding failed path without memory versus a direct teal path with ReRoute from task to open file to fix to tests pass"
      >
        {/* Winding dashed "without memory" path */}
        <path
          d="M 55 132 L 155 132 L 155 58 L 285 58 L 285 112 L 385 112 L 385 84"
          fill="none"
          stroke="rgba(161, 161, 170, 0.35)"
          strokeWidth="1.6"
          strokeDasharray="6 6"
        />
        <path
          d="M 420 132 L 470 132 L 470 198 L 575 198 L 575 132"
          fill="none"
          stroke="rgba(161, 161, 170, 0.35)"
          strokeWidth="1.6"
          strokeDasharray="6 6"
        />
        <path
          d="M 575 132 L 665 132 L 665 96 L 760 96 L 760 132"
          fill="none"
          stroke="rgba(161, 161, 170, 0.35)"
          strokeWidth="1.6"
          strokeDasharray="6 6"
        />

        {/* Small dead-end X markers */}
        {[
          [285, 36],
          [385, 76],
          [495, 222],
        ].map(([cx, cy]) => (
          <g key={`${cx}-${cy}`} transform={`translate(${cx}, ${cy})`} stroke="rgba(161, 161, 170, 0.55)" strokeWidth="1.8" strokeLinecap="round">
            <line x1="-6" y1="-6" x2="6" y2="6" />
            <line x1="6" y1="-6" x2="-6" y2="6" />
          </g>
        ))}

        <text
          x="164"
          y="46"
          fill="rgba(161, 161, 170, 0.65)"
          fontFamily="JetBrains Mono, monospace"
          fontSize="13"
        >
          without memory
        </text>
        <text
          x="448"
          y="116"
          textAnchor="middle"
          fill="rgba(94, 234, 212, 0.78)"
          fontFamily="JetBrains Mono, monospace"
          fontSize="12"
        >
          with ReRoute
        </text>

        {/* Direct glowing teal "with ReRoute" line */}
        <line
          x1="55"
          y1="132"
          x2="865"
          y2="132"
          stroke="#5eead4"
          strokeWidth="4.5"
          strokeLinecap="round"
          style={{ filter: "drop-shadow(0 0 12px rgba(94, 234, 212, 0.45))" }}
        />

        {/* Nodes */}
        <circle cx="55" cy="132" r="9.5" fill="#f59e0b" />
        <circle cx="310" cy="132" r="9" fill="#000000" stroke="#5eead4" strokeWidth="4" />
        <circle cx="585" cy="132" r="9" fill="#000000" stroke="#5eead4" strokeWidth="4" />
        <circle cx="865" cy="132" r="9.5" fill="#4ade80" />

        {/* Labels */}
        <text x="55" y="168" textAnchor="middle" fill="#a1a1aa" fontFamily="JetBrains Mono, monospace" fontSize="13">
          task
        </text>
        <text x="310" y="168" textAnchor="middle" fill="#a1a1aa" fontFamily="JetBrains Mono, monospace" fontSize="13">
          open file
        </text>
        <text x="585" y="110" textAnchor="middle" fill="#a1a1aa" fontFamily="JetBrains Mono, monospace" fontSize="13">
          fix
        </text>
        <text x="865" y="168" textAnchor="middle" fill="#a1a1aa" fontFamily="JetBrains Mono, monospace" fontSize="13">
          tests pass
        </text>
      </svg>
    </div>
  );
}
