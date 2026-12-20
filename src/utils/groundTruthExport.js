/**
 * Ground truth export a `npm run bench:pdf` számára.
 *
 * A felhasználó egy valódi terven kézzel (vagy Auto szimbólummal + átnézéssel)
 * felveszi a markereket, majd ez a függvény a bench formátumára alakítja őket:
 *   files[fileName].pages[p].categories[key] = { count, template?, points }
 * Koordináták: PDF pt, a 0°-os oldal bal-felső sarkától (= marker x/y).
 *
 * key = asmId, ha van; különben a marker kategóriája. A `templates` map a
 * kijelölt Auto szimbólum minták téglalapja ugyanerre a kulcsra és oldalra.
 * Template nélküli kategóriát a bench kihagy (figyelmeztetéssel).
 */

const round2 = (n) => Math.round(n * 100) / 100

export function markerGroundTruthKey(m) {
  return m.asmId || m.category || 'ismeretlen'
}

/**
 * @param {Array<object>} markers
 * @param {Record<string, Record<string, {x:number,y:number,w:number,h:number}>>} templates — key → pageNum → rect
 * @param {string} fileName
 */
export function buildGroundTruth(markers, templates, fileName) {
  const pages = {}
  for (const m of markers || []) {
    if (!Number.isFinite(m?.x) || !Number.isFinite(m?.y)) continue
    const page = String(m.pageNum ?? 1)
    const key = markerGroundTruthKey(m)
    const cats = (pages[page] ??= { categories: {} }).categories
    const entry = (cats[key] ??= { count: 0, points: [] })
    entry.count++
    entry.points.push([round2(m.x), round2(m.y)])
  }
  for (const [page, { categories }] of Object.entries(pages)) {
    for (const [key, entry] of Object.entries(categories)) {
      const rect = templates?.[key]?.[page]
      if (rect) entry.template = { x: round2(rect.x), y: round2(rect.y), w: round2(rect.w), h: round2(rect.h) }
    }
  }
  return {
    _leiras: 'TakeoffPro ground truth export. Ellenőrizd a darabszámokat, majd tedd a tests/fixtures/real/ mappába ground_truth.json néven (több tervnél a files objektumokat fésüld össze).',
    files: { [fileName || 'terv.pdf']: { pages } },
  }
}

/** Fejlesztői kapcsoló: ?gt=1 az URL-ben vagy localStorage tp_gt_export=1 */
export function isGroundTruthExportEnabled() {
  try {
    if (typeof window === 'undefined') return false
    if (new URLSearchParams(window.location.search).get('gt') === '1') return true
    return window.localStorage?.getItem('tp_gt_export') === '1'
  } catch {
    return false
  }
}
