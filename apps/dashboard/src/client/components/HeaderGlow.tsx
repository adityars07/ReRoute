import { useMemo } from "react";

const GLYPHS = ["·", "+", "-", "/", "\\", "→", "↗", "↘", "_", "."];

function hash(n: number): number {
  let x = n | 0;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = (x >>> 16) ^ x;
  return Math.abs(x);
}

/**
 * Subtle teal and amber ASCII character glow banner for the dashboard header,
 * fading cleanly into pure black so headings remain crisp and readable.
 */
export function HeaderGlow() {
  const lines = useMemo(() => {
    const rows = 9;
    const cols = 128;
    const out: string[] = [];
    for (let r = 0; r < rows; r += 1) {
      let line = "";
      for (let c = 0; c < cols; c += 1) {
        const h = hash(r * 197 + c * 919 + 41);
        line += h % 10 < 3 ? " " : (GLYPHS[h % GLYPHS.length] ?? "·");
      }
      out.push(line);
    }
    return out;
  }, []);

  return (
    <div
      aria-hidden="true"
      className="ascii-mask-header pointer-events-none relative h-28 w-full select-none overflow-hidden sm:h-32"
    >
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 42% 85% at 18% 18%, rgba(245, 158, 11, 0.14), transparent 72%), radial-gradient(ellipse 48% 85% at 72% 18%, rgba(94, 234, 212, 0.14), transparent 72%)",
        }}
      />
      <pre
        className="relative m-0 h-full w-full overflow-hidden whitespace-pre font-mono text-[11px] leading-[1.42] tracking-[0.06em]"
        style={{
          backgroundImage:
            "linear-gradient(92deg, rgba(245, 158, 11, 0.44) 0%, rgba(255, 255, 255, 0.24) 44%, rgba(94, 234, 212, 0.44) 100%)",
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
