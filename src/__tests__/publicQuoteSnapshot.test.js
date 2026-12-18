import { describe, it, expect } from 'vitest'
import { buildPublicQuoteSnapshot } from '../utils/publicQuoteSnapshot.js'
import { buildQuoteHtml } from '../utils/generatePdf.js'

// Kulcsok, amelyek SEMMILYEN mélységben nem jelenhetnek meg a publikus pillanatképben.
const FORBIDDEN_KEYS = [
  'pricingParams', 'pricingData', 'hourlyRate', 'markup_pct', 'markupPct', 'markup_type', 'markupType',
  'totalMaterials', 'totalLabor', 'materialCost', 'laborCost', 'unitPrice', 'cableCost',
  'items', 'assemblySummary', 'manualRows', 'id', 'planId', 'projectId', 'source', 'fileName', 'user_id',
  'clientEmail', 'clientTaxNumber', 'clientAddress', 'projectAddress', 'summary',
]
// (A belső top-level `gross` mezőt a pontos kulcskészlet-teszt zárja ki — a `totals.gross` publikus.)

function collectKeys(value, out = []) {
  if (Array.isArray(value)) value.forEach(v => collectKeys(v, out))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) { out.push(k); collectKeys(v, out) }
  }
  return out
}

// Egy "mindent tartalmazó" belső ajánlat, tele szivárogtatható mezővel.
function fullInternalQuote(overrides = {}) {
  return {
    id: 'QT-2026-a1b2c3',
    quoteNumber: 'QT-2026-007',
    projectName: 'Lakásfelújítás',
    project_name: 'Lakásfelújítás',
    clientName: 'Minta Kft.',
    clientEmail: 'ugyfel@minta.hu',
    clientTaxNumber: '12345678-1-42',
    clientAddress: '1111 Budapest',
    projectAddress: '2222 Budapest',
    createdAt: '2026-03-10T10:00:00Z',
    status: 'sent',
    outputMode: 'combined',
    vatPercent: 27,
    gross: 230000,
    totalMaterials: 100000,
    totalLabor: 100000,
    totalHours: 10,
    cableCost: 0,
    summary: { grandTotal: 230000, totalWorkHours: 10 },
    pricingData: { hourlyRate: 10000, markup_pct: 0.15, markup_type: 'markup' },
    pricingParams: { hourlyRate: 10000, markupPct: 0.15 },
    pricingMode: 'manual',
    manualRows: [{ id: 'r1', name: 'Dugalj', unitPrice: 1234, _fromTakeoff: true }],
    assemblySummary: [{ id: 'ASM-001', name: 'Dugalj', qty: 2, totalPrice: 100000, materialCost: 50000, laborCost: 50000 }],
    items: [{ name: 'Schneider', type: 'material', qty: 4, unitPrice: 12500, _fromCustom: true, _fromAssembly: 'ASM-001' }],
    inclusions: 'Szerelés',
    exclusions: 'Festés',
    validityText: '30 nap',
    paymentTermsText: '8 nap',
    _fromPlan: 'PLAN-1',
    planId: 'PLAN-1',
    ...overrides,
  }
}

describe('buildPublicQuoteSnapshot — whitelist', () => {
  for (const outputMode of ['combined', 'labor_only', 'split_material_labor']) {
    it(`${outputMode}: no forbidden key at any depth`, () => {
      const snap = buildPublicQuoteSnapshot(fullInternalQuote({ outputMode }))
      const keys = collectKeys(snap)
      for (const k of FORBIDDEN_KEYS) expect(keys, `forbidden key "${k}"`).not.toContain(k)
      expect(keys.filter(k => k.startsWith('_'))).toEqual([])
    })
  }

  it('output key set is exactly the whitelist', () => {
    const snap = buildPublicQuoteSnapshot(fullInternalQuote())
    expect(Object.keys(snap).sort()).toEqual([
      'clientName', 'createdAt', 'exclusions', 'inclusions', 'modeNote', 'outputMode', 'paymentTermsText',
      'projectName', 'quoteNumber', 'totals', 'v', 'validityText', 'vatPercent',
    ])
    expect(Object.keys(snap.totals).sort()).toEqual(['gross', 'hours', 'laborNet', 'materialsNet', 'net', 'vat'])
  })

  it('no internal numeric value leaks through (hourly rate, markup %, raw labor)', () => {
    const snap = buildPublicQuoteSnapshot(fullInternalQuote({ totalLabor: 123457, pricingData: { hourlyRate: 9871, markup_pct: 0.173 } }))
    const json = JSON.stringify(snap)
    expect(json).not.toContain('9871')
    expect(json).not.toContain('0.173')
    expect(json).not.toContain('123457')
  })

  it('does not expose the random internal id; legacy sequential id is kept as number', () => {
    expect(buildPublicQuoteSnapshot(fullInternalQuote({ quoteNumber: undefined })).quoteNumber).toBe('')
    expect(buildPublicQuoteSnapshot(fullInternalQuote({ quoteNumber: undefined, id: 'QT-2025-014' })).quoteNumber).toBe('QT-2025-014')
  })

  it('handles empty / garbage input without throwing', () => {
    expect(() => buildPublicQuoteSnapshot(null)).not.toThrow()
    const snap = buildPublicQuoteSnapshot({ totalMaterials: 'abc', vatPercent: 'x', createdAt: 'nope' })
    expect(snap.totals.net).toBe(0)
    expect(snap.vatPercent).toBe(27)
    expect(snap.createdAt).toBeNull()
  })

  it('VAT 0% is respected (nullish-safe)', () => {
    const snap = buildPublicQuoteSnapshot(fullInternalQuote({ vatPercent: 0 }))
    expect(snap.vatPercent).toBe(0)
    expect(snap.totals.vat).toBe(0)
    expect(snap.totals.gross).toBe(snap.totals.net)
  })
})

describe('buildPublicQuoteSnapshot — numbers match the client PDF', () => {
  const fmt = n => Number(n).toLocaleString('hu-HU')

  it('combined: materials + absorbed labor = net, and PDF shows the same figures', () => {
    const quote = fullInternalQuote()
    const snap = buildPublicQuoteSnapshot(quote)
    // 200 000 × 1.15 = 230 000 nettó; anyag 100 000; szerelési díj (felárral) 130 000
    expect(snap.totals).toMatchObject({ net: 230000, vat: 62100, gross: 292100, materialsNet: 100000, laborNet: 130000, hours: 10 })
    expect(snap.totals.materialsNet + snap.totals.laborNet).toBe(snap.totals.net)
    const html = buildQuoteHtml(quote, {}, 'compact', 'combined')
    for (const v of [snap.totals.materialsNet, snap.totals.laborNet, snap.totals.net, snap.totals.gross]) {
      expect(html).toContain(fmt(v))
    }
  })

  it('labor_only: materials are hidden and totals cover labor + markup only', () => {
    const snap = buildPublicQuoteSnapshot(fullInternalQuote({ outputMode: 'labor_only' }))
    expect(snap.totals).toMatchObject({ net: 115000, materialsNet: null, laborNet: 115000 })
    expect(snap.modeNote).toMatch(/munkadíj/)
  })
})
