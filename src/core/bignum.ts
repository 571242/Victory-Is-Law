export const MAX_SAFE_MAGNITUDE = 1e300;
export const MIN_POSITIVE_MAGNITUDE = 1e-6;

export function safeNum(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  if (value > MAX_SAFE_MAGNITUDE) return MAX_SAFE_MAGNITUDE;
  if (value < -MAX_SAFE_MAGNITUDE) return -MAX_SAFE_MAGNITUDE;
  return value;
}

export function safePositive(value: number, fallback = 1): number {
  const n = safeNum(value, fallback);
  return n > 0 ? n : fallback;
}

export function safeAdd(a: number, b: number): number {
  return safeNum(safeNum(a) + safeNum(b));
}

export function safeMul(a: number, b: number): number {
  const sa = safeNum(a);
  const sb = safeNum(b);
  if (sa === 0 || sb === 0) return 0;
  const result = sa * sb;
  if (!Number.isFinite(result)) {
    return (sa > 0) === (sb > 0) ? MAX_SAFE_MAGNITUDE : -MAX_SAFE_MAGNITUDE;
  }
  return safeNum(result);
}

export function safePow(base: number, exp: number): number {
  const sb = safeNum(base);
  const se = safeNum(exp);
  if (sb <= 0 && !Number.isInteger(se)) return 0;
  const result = Math.pow(sb, se);
  if (!Number.isFinite(result)) {
    return result > 0 ? MAX_SAFE_MAGNITUDE : 0;
  }
  return safeNum(result);
}

export function formatBigNumber(raw: number): string {
  const n = safeNum(raw, 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);

  if (abs < 1000) {
    return `${sign}${Math.round(abs)}`;
  }
  if (abs < 1e6) {
    return `${sign}${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  if (abs < 1e9) {
    return `${sign}${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : 1).replace(/\.0$/, '')}M`;
  }
  if (abs < 1e12) {
    return `${sign}${(abs / 1e9).toFixed(abs >= 1e11 ? 0 : 1).replace(/\.0$/, '')}B`;
  }
  if (abs < 1e15) {
    return `${sign}${(abs / 1e12).toFixed(abs >= 1e14 ? 0 : 1).replace(/\.0$/, '')}T`;
  }
  const exp = Math.floor(Math.log10(abs));
  const mantissa = abs / Math.pow(10, exp);
  return `${sign}${mantissa.toFixed(1)}e${exp}`;
}

export function getDamageTier(
  damage: number,
  isCrit: boolean
): 'normal' | 'crit' | 'overlimit' {
  if (damage >= 1000 || (isCrit && damage >= 300)) {
    return 'overlimit';
  }
  if (isCrit) {
    return 'crit';
  }
  return 'normal';
}
