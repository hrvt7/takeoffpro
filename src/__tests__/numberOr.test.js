import { describe, it, expect } from 'vitest'
import { numberOr } from '../utils/numberOr.js'

describe('numberOr', () => {
  it('a 0 érvényes érték, nem esik vissza az alapértékre', () => {
    expect(numberOr(0, 9000)).toBe(0)
    expect(numberOr('0', 9000)).toBe(0)
  })
  it('hiányzó érték esetén alapérték', () => {
    expect(numberOr(null, 9000)).toBe(9000)
    expect(numberOr(undefined, 9000)).toBe(9000)
    expect(numberOr('', 9000)).toBe(9000)
  })
  it('nem szám esetén alapérték', () => {
    expect(numberOr('abc', 9000)).toBe(9000)
    expect(numberOr(NaN, 9000)).toBe(9000)
    expect(numberOr(Infinity, 9000)).toBe(9000)
  })
  it('szám és numerikus string átalakítva', () => {
    expect(numberOr(12000, 9000)).toBe(12000)
    expect(numberOr('12500', 9000)).toBe(12500)
  })
})
