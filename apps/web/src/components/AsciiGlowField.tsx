import { useMemo } from "react";

const GLYPHS = ["·", "+", "-", "/", "\\", "→", "↗", "↘", "_", "."];

function hash(n: number): number {
  let x = n | 0;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = (x >>> 16) ^ x;
  return Math.abs(x);
}

export function AsciiGlowField({
  rows = 24,
  cols = 112,
  className = "",
}: {
  rows?: number;
  cols?: number;
  className?: string;
}) {
  const lines = useMemo(() => {
    const out: string[] = [];
    for (let r = 0; r < rows; r += 1) {
      let line = "";
      for (let c = 0; c < cols; c += 1) {
        const h = hash(r * 131 + c * 977 + 17);
        line += h % 10 < 2 ? " " : (GLYPHS[h % GLYPHS.length] ?? "·");
      }
      out.push(line);
    }
    return out;
  }, [rows, cols]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden ${className}`}
    >
      {/* Subtle teal + amber ambient glow behind the glyph matrix */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 46% 52% at 24% 38%, rgba(245, 158, 11, 0.14), transparent 70%), radial-gradient(ellipse 48% 54% at 76% 40%, rgba(94, 234, 212, 0.14), transparent 70%)",
        }}
      />
      <pre
        className="relative m-0 w-full overflow-hidden whitespace-pre text-center font-mono text-[11px] leading-[1.35] tracking-[0.08em]"
        style={{
          backgroundImage:
            "linear-gradient(96deg, rgba(245, 158, 11, 0.42) 0%, rgba(255, 255, 255, 0.28) 44%, rgba(94, 234, 212, 0.44) 100%)",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
        }}
      >
        {lines.join("\n")}
      </pre>
    </div>
  );
}
