import { showToast } from "../../common/Toast";

/**
 * Inline rich-text renderer for sticky / text / shape labels. Detects
 * artist-relevant tokens and replaces them with interactive elements:
 *
 *   - `#aabbcc` / `#abc` hex colors           → swatch chip + click-to-copy
 *   - `rgb(...)` / `rgba(...)` / `hsl(...)`   → swatch chip
 *   - `**bold**`, `*italic*`                   → emphasis (markdown-lite)
 *   - `[ ]`, `[x]`                              → checkboxes (toggleable later)
 *
 * Splitting / regex is naive — these are short labels, not prose, so the
 * O(n) cost is fine. Keeps the artist's notes visually rich without
 * dragging in a markdown engine.
 */
const TOKEN_REGEX =
  /(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]+\)|hsla?\([^)]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[ xX]\])/g;

export function renderRichText(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  if (!text) return out;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  TOKEN_REGEX.lastIndex = 0;
  while ((m = TOKEN_REGEX.exec(text)) !== null) {
    if (m.index > lastIdx) {
      out.push(text.slice(lastIdx, m.index));
    }
    const tok = m[0];
    out.push(renderToken(tok, key++));
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < text.length) out.push(text.slice(lastIdx));
  return out;
}

function renderToken(tok: string, key: number): React.ReactNode {
  // Color tokens — render swatch + label, click copies the value.
  if (
    tok.startsWith("#") ||
    tok.startsWith("rgb") ||
    tok.startsWith("hsl")
  ) {
    return (
      <span
        key={`tok-${key}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard.writeText(tok);
          showToast(`${tok} をコピー`);
        }}
        className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-0.5 transition hover:bg-white/15"
        title="クリックでコピー"
      >
        <span
          aria-hidden
          className="inline-block size-[0.9em] rounded-[3px] border border-black/30 align-[-0.1em] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]"
          style={{ background: tok }}
        />
        <span className="font-mono text-[0.92em]">{tok}</span>
      </span>
    );
  }
  // **bold** — strip the markers and render bold.
  if (tok.startsWith("**") && tok.endsWith("**")) {
    return (
      <strong key={`tok-${key}`} className="font-bold">
        {tok.slice(2, -2)}
      </strong>
    );
  }
  // *italic* — same, italic.
  if (tok.startsWith("*") && tok.endsWith("*")) {
    return (
      <em key={`tok-${key}`} className="italic">
        {tok.slice(1, -1)}
      </em>
    );
  }
  // [ ] / [x] checkboxes — visual only for now; clicking doesn't toggle
  // because we don't have access to the annotation's mutator from here.
  if (tok === "[ ]") {
    return (
      <span
        key={`tok-${key}`}
        className="mr-0.5 inline-block size-[0.9em] rounded-[2px] border border-current align-[-0.1em] opacity-70"
        aria-hidden
      />
    );
  }
  if (tok === "[x]" || tok === "[X]") {
    return (
      <span
        key={`tok-${key}`}
        className="mr-0.5 inline-flex size-[0.9em] items-center justify-center rounded-[2px] border border-current align-[-0.1em] text-[0.8em]"
        aria-hidden
      >
        ✓
      </span>
    );
  }
  return tok;
}
