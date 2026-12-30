/** A Design System status. The color of the model's rating sets its kind: red, amber or green. */
export function status(color: string, text: string): string {
  return `<span class="wb-status" data-kind="${kindOf(color)}">${text}</span>`;
}

export function kindOf(color: string): "stop" | "warn" | "ok" | "" {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!hex) return "";
  const [r, g, b] = hex.slice(1).map(part => parseInt(part, 16));
  if (g > r && g > b) return "ok";
  if (r > g && r > b) return g > 0.45 * r ? "warn" : "stop";
  return "";
}
