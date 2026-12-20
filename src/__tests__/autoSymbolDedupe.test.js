import { describe, it, expect } from 'vitest'
import { filterDuplicateHits, dedupeRadiusFromTemplate } from '../utils/autoSymbolDedupe.js'

const mk = (x, y, extra = {}) => ({ x, y, pageNum: 1, category: 'socket', asmId: null, ...extra })

describe('filterDuplicateHits', () => {
  it('kiszűri a meglévő marker közelébe eső találatot (ismételt keresés)', () => {
    const markers = [mk(100, 100), mk(200, 200)]
    const hits = [{ x: 101, y: 99 }, { x: 199, y: 202 }, { x: 300, y: 300 }]
    const r = filterDuplicateHits(hits, markers, { pageNum: 1, asmId: null, category: 'socket', minDist: 5 })
    expect(r.kept).toEqual([{ x: 300, y: 300 }])
    expect(r.skipped).toBe(2)
  })

  it('másik oldal markere nem számít duplikátumnak', () => {
    const r = filterDuplicateHits([{ x: 100, y: 100 }], [mk(100, 100, { pageNum: 2 })],
      { pageNum: 1, asmId: null, category: 'socket', minDist: 5 })
    expect(r.kept).toHaveLength(1)
  })

  it('más tétel (asmId) markere nem számít duplikátumnak', () => {
    const markers = [mk(100, 100, { asmId: 'ASM-002' })]
    const r = filterDuplicateHits([{ x: 100, y: 100 }], markers,
      { pageNum: 1, asmId: 'ASM-001', category: 'socket', minDist: 5 })
    expect(r.kept).toHaveLength(1)
    const r2 = filterDuplicateHits([{ x: 100, y: 100 }], markers,
      { pageNum: 1, asmId: 'ASM-002', category: 'socket', minDist: 5 })
    expect(r2.kept).toHaveLength(0)
  })

  it('assembly nélkül a kategória dönt, assembly-s marker nem ütközik', () => {
    const markers = [mk(100, 100, { asmId: 'ASM-001' }), mk(50, 50, { category: 'light' })]
    const r = filterDuplicateHits([{ x: 100, y: 100 }, { x: 50, y: 50 }], markers,
      { pageNum: 1, asmId: null, category: 'socket', minDist: 5 })
    expect(r.kept).toHaveLength(2)
  })

  it('a sugáron kívüli találat megmarad', () => {
    const r = filterDuplicateHits([{ x: 106, y: 100 }], [mk(100, 100)],
      { pageNum: 1, asmId: null, category: 'socket', minDist: 5 })
    expect(r.kept).toHaveLength(1)
  })
})

describe('dedupeRadiusFromTemplate', () => {
  it('a minta nagyobbik oldalának fele PDF pt-ben', () => {
    expect(dedupeRadiusFromTemplate({ w: 100, h: 50 }, 300 / 72)).toBeCloseTo(12, 5)
  })
  it('hiányzó minta esetén biztonságos alapérték', () => {
    expect(dedupeRadiusFromTemplate(null, 300 / 72)).toBe(6)
  })
})
