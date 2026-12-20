/**
 * Nullish-biztos szám-fallback.
 *
 * `Number(x) || 9000` a 0-t is hiányzónak veszi (ld. CLAUDE.md: VAT=0 csapda).
 * Ez csak akkor ad fallbacket, ha az érték hiányzik (null/undefined/''),
 * vagy nem véges számmá alakítható. A 0 érvényes érték marad.
 *
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function numberOr(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}
