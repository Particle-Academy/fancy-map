const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** A colour as hex or rgba(), or null when the browser cannot read it. */
function toPaintable(value: string): string | null {
  if (HEX.test(value)) return value;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  } catch {
    return null;
  }
  if (!ctx) return null;
  // An invalid value leaves fillStyle alone, so it shows as two different answers.
  ctx.fillStyle = "black";
  ctx.fillStyle = value;
  const first = ctx.fillStyle;
  ctx.fillStyle = "white";
  ctx.fillStyle = value;
  if (ctx.fillStyle !== first) return null;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgba(${r},${g},${b},${Number((a! / 255).toFixed(3))})`;
}

/**
 * The first of `names` that is set at `el`, as a colour a canvas can paint.
 * `fallback` when none is set, so an unthemed host sees no change.
 */
export function tokenColor(el: Element, names: readonly string[], fallback: string): string {
  const style = getComputedStyle(el);
  for (const name of names) {
    const raw = style.getPropertyValue(name).trim();
    const color = raw ? toPaintable(raw) : null;
    if (color) return color;
  }
  return fallback;
}
