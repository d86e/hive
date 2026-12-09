import { charWidth, sanitize, width } from "./text.js";

/** A cell grid; wide characters own their cell plus a continuation marker. */
export class Canvas {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.grid = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => ({ ch: " ", style: "text", cont: false })));
  }

  set(x, y, ch, style = "text") {
    if (y < 0 || y >= this.rows || x < 0 || x >= this.cols) return;
    const row = this.grid[y];
    const cell = row[x];
    // Overwriting half of a wide character corrupts the cell accounting: emit
    // would start one cell early and the line overflows. Clear the orphan half.
    if (cell.cont && x > 0 && row[x - 1].ch) {
      row[x - 1].ch = " ";
      row[x - 1].cont = false;
    }
    if (charWidth(cell.ch) === 2 && x + 1 < this.cols && row[x + 1].cont) {
      row[x + 1].ch = " ";
      row[x + 1].cont = false;
    }
    cell.ch = ch;
    cell.style = style;
    cell.cont = false;
    if (charWidth(ch) === 2 && x + 1 < this.cols) {
      const next = row[x + 1];
      if (charWidth(next.ch) === 2 && x + 2 < this.cols && row[x + 2].cont) {
        row[x + 2].ch = " ";
        row[x + 2].cont = false;
      }
      next.ch = "";
      next.style = style;
      next.cont = true;
    }
  }

  text(x, y, value, style = "text", max = Infinity) {
    let cx = x;
    for (const ch of sanitize(value)) {
      const w = charWidth(ch);
      if (w === 0) continue;
      if (cx + w > x + max) break;
      this.set(cx, y, ch, style);
      cx += w;
    }
    return cx;
  }

  fill(x, y, count, ch, style = "text") {
    for (let i = 0; i < count; i++) this.set(x + i, y, ch, style);
  }

  hline(x, y, w, ch = "─", style = "border") {
    this.fill(x, y, w, ch, style);
  }

  /** Render rows to strings; runs of one style share a single SGR pair. */
  toLines(theme, { color = true } = {}) {
    return this.grid.map((row) => {
      let out = "";
      let current = null;
      for (const cell of row) {
        if (cell.cont) continue;
        if (color && cell.style !== current) {
          if (current !== null) out += "\u001b[0m";
          const code = theme.sgr(cell.style);
          if (code) out += "\u001b[" + code + "m";
          current = cell.style;
        }
        out += cell.ch;
      }
      if (color && current !== null) out += "\u001b[0m";
      return out;
    });
  }
}

/** Draw a titled rule line: ├─ Title ─────┤ */
export function titledRule(canvas, y, cols, title, { focused = false, left = "├", right = "┤", h = "─" } = {}) {
  const style = focused ? "accent" : "border";
  const label = title ? " " + title + " " : "";
  const labelWidth = width(label);
  canvas.set(0, y, left, style);
  let x = 1;
  if (labelWidth + 2 <= cols - 2) {
    x = canvas.text(1, y, label, focused ? "boldAccent" : "dim", cols - 2);
  }
  for (; x < cols - 1; x++) canvas.set(x, y, h, style);
  canvas.set(cols - 1, y, right, style);
}
