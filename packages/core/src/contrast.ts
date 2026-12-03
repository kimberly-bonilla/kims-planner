/** WCAG 2.1 contrast helpers, used to keep DES-2 / NFR-8 honest. */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) throw new Error(`Invalid hex colour: ${hex}`);
  const n = parseInt(match[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [light, dark] = a > b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG AA: 4.5:1 for normal text, 3:1 for large (>= 24px, or >= 18.66px bold). */
export function passesAA(foreground: string, background: string, largeText = false): boolean {
  return contrastRatio(foreground, background) >= (largeText ? 3 : 4.5);
}

/**
 * The solid colour you see when `top` is drawn at `alpha` opacity over `bottom`
 * (e.g. Tailwind's bg-chablis/40 over an ivory page). Returns uppercase "#RRGGBB".
 */
export function blendOver(top: string, bottom: string, alpha: number): string {
  const rgb = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m?.[1]) throw new Error(`Invalid hex colour: ${hex}`);
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  };
  const [t, b] = [rgb(top), rgb(bottom)];
  return (
    "#" +
    t
      .map((c, i) => Math.round(c * alpha + (b[i] ?? 0) * (1 - alpha)))
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}
