/**
 * Parses simple duration strings like "15m", "7d", "1h", "30s" into milliseconds.
 * Falls back to treating a bare number string as milliseconds.
 */
export function parseDurationMs(input: string): number {
  const match = /^(\d+)\s*(ms|s|m|h|d)?$/i.exec(input.trim());
  if (!match) {
    throw new Error(`Invalid duration string: ${input}`);
  }
  const value = Number(match[1]);
  const unit = (match[2] || 'ms').toLowerCase();
  const multipliers: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * multipliers[unit];
}
