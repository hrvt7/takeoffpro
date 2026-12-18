// ─── Public Quote Snapshot ──────────────────────────────────────────────────
// Az ügyfélportálra (/q/:token) kerülő, megtisztított ajánlat-pillanatkép.
//
// WHITELIST alapú: csak az kerülhet bele, amit a kliensnek szánt PDF is mutat
// (generatePdf.buildQuoteHtml a referencia). Belső árazási paraméter
// (óradíj, felár %, felár típus), nyers anyag-/munkaköltség, tételenkénti
// belső költség, belső azonosító és `_from*` mező SOHA nem kerülhet bele.
//
// A számok a PDF-fel azonos módon számolódnak:
//   - quoteDisplayTotals → nettó / ÁFA / bruttó (outputMode-érzékeny)
//   - anyag (nettó) = nyers anyagköltség (labor_only módban nincs)
//   - szerelési díj (nettó) = nettó − anyag  → a felár ebbe olvad bele,
//     így a felár mértéke a kimenetből nem fejthető vissza.
//
// Pure modul (nincs böngésző-függés) — a backfill script Node-ból is hívja.

import { quoteDisplayTotals } from './quoteDisplayTotals.js'
import { OUTPUT_MODE_NOTES } from '../data/quoteDefaults.js'

export const PUBLIC_QUOTE_SNAPSHOT_VERSION = 1

const OUTPUT_MODES = ['combined', 'labor_only', 'split_material_labor']
// Régi (generateQuoteNumber előtti) ajánlatoknál az id volt a sorszám.
const LEGACY_NUMBER_RE = /^QT-\d{4}-\d{3,}$/

const SHORT_TEXT_MAX = 300
const LONG_TEXT_MAX = 5000

function text(v, max) {
  if (v == null) return ''
  const s = String(v).trim()
  return s.length > max ? s.slice(0, max) : s
}

function money(v) {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? n : 0
}

function isoDate(v) {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * @param {object} quote — teljes belső ajánlat-objektum
 * @returns {object} az ügyfél számára publikálható pillanatkép
 */
export function buildPublicQuoteSnapshot(quote) {
  const q = quote && typeof quote === 'object' ? quote : {}

  const outputMode = OUTPUT_MODES.includes(q.outputMode) ? q.outputMode : 'combined'
  const isLaborOnly = outputMode === 'labor_only'
  // nullish-safe: a 0% ÁFA érvényes
  const vatPercent = q.vatPercent != null && Number.isFinite(Number(q.vatPercent)) ? Number(q.vatPercent) : 27

  const { displayNet, displayVat, displayGross } = quoteDisplayTotals({
    outputMode,
    totalLabor: Number(q.totalLabor) || 0,
    totalMaterials: Number(q.totalMaterials) || 0,
    cableCost: Number(q.cableCost) || 0,
    markupPct: Number(q.pricingData?.markup_pct) || 0,
    markupType: q.pricingData?.markup_type || 'markup',
    vatPct: vatPercent,
  })

  const materialsNet = isLaborOnly ? null : money(q.totalMaterials)
  const laborNet = isLaborOnly ? money(displayNet) : money(displayNet) - materialsNet
  const hours = Number(q.totalHours)

  const quoteNumber = q.quoteNumber
    ? text(q.quoteNumber, 64)
    : (typeof q.id === 'string' && LEGACY_NUMBER_RE.test(q.id) ? q.id : '')

  return {
    v: PUBLIC_QUOTE_SNAPSHOT_VERSION,
    quoteNumber,
    projectName: text(q.projectName || q.project_name, SHORT_TEXT_MAX),
    clientName: text(q.clientName || q.client_name, SHORT_TEXT_MAX),
    createdAt: isoDate(q.createdAt || q.created_at),
    outputMode,
    modeNote: OUTPUT_MODE_NOTES[outputMode] || '',
    vatPercent,
    totals: {
      net: money(displayNet),
      vat: money(displayVat),
      gross: money(displayGross),
      materialsNet,
      laborNet,
      hours: Number.isFinite(hours) && hours > 0 ? Math.round(hours * 10) / 10 : 0,
    },
    inclusions: text(q.inclusions, LONG_TEXT_MAX),
    exclusions: text(q.exclusions, LONG_TEXT_MAX),
    validityText: text(q.validityText, LONG_TEXT_MAX),
    paymentTermsText: text(q.paymentTermsText, LONG_TEXT_MAX),
  }
}
