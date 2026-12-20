import { describe, it, expect } from 'vitest'
import { buildGroundTruth, markerGroundTruthKey } from '../utils/groundTruthExport.js'

describe('buildGroundTruth', () => {
  const markers = [
    { x: 10.123, y: 20.456, pageNum: 1, category: 'socket', asmId: 'ASM-001' },
    { x: 30, y: 40, pageNum: 1, category: 'socket', asmId: 'ASM-001' },
    { x: 50, y: 60, pageNum: 1, category: 'light', asmId: null },
    { x: 70, y: 80, pageNum: 2, category: 'socket', asmId: 'ASM-001' },
    { x: NaN, y: 1, pageNum: 1, category: 'x' },
  ]

  it('oldalanként és tételenként számol, pontokkal', () => {
    const gt = buildGroundTruth(markers, {}, 'lakas.pdf')
    const p1 = gt.files['lakas.pdf'].pages['1'].categories
    expect(p1['ASM-001'].count).toBe(2)
    expect(p1['ASM-001'].points).toEqual([[10.12, 20.46], [30, 40]])
    expect(p1.light.count).toBe(1)
    expect(gt.files['lakas.pdf'].pages['2'].categories['ASM-001'].count).toBe(1)
    expect(p1.x).toBeUndefined()
  })

  it('a mintát az azonos kulcsú és oldalú kategóriához teszi', () => {
    const gt = buildGroundTruth(markers, { 'ASM-001': { 1: { x: 1, y: 2, w: 14.004, h: 14 } } }, 'lakas.pdf')
    const pages = gt.files['lakas.pdf'].pages
    expect(pages['1'].categories['ASM-001'].template).toEqual({ x: 1, y: 2, w: 14, h: 14 })
    expect(pages['2'].categories['ASM-001'].template).toBeUndefined()
    expect(pages['1'].categories.light.template).toBeUndefined()
  })

  it('oldalszám nélküli marker az 1. oldalra kerül', () => {
    const gt = buildGroundTruth([{ x: 1, y: 1, category: 'socket' }], {}, 'a.pdf')
    expect(gt.files['a.pdf'].pages['1'].categories.socket.count).toBe(1)
  })

  it('kulcs: asmId, különben kategória', () => {
    expect(markerGroundTruthKey({ asmId: 'A', category: 'c' })).toBe('A')
    expect(markerGroundTruthKey({ asmId: null, category: 'c' })).toBe('c')
  })
})
