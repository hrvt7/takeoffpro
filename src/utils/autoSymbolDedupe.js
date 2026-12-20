/**
 * Auto Symbol — ismételt keresés dupla számolásának kiszűrése (H6).
 *
 * Ha ugyanarra az oldalra, ugyanarra a tételre (asmId vagy category) már van
 * marker egy találat közelében, a találat nem kerül be újra.
 *
 * @param {Array<{x:number,y:number}>} hits     — elfogadott találatok (PDF pt)
 * @param {Array<object>} markers               — meglévő markerek
 * @param {object} opts
 * @param {number|null} opts.pageNum
 * @param {string|null} opts.asmId
 * @param {string} opts.category
 * @param {number} opts.minDist                 — PDF pt; ennél közelebb = duplikátum
 * @returns {{ kept: Array, skipped: number }}
 */
export function filterDuplicateHits(hits, markers, { pageNum, asmId, category, minDist }) {
  const same = (markers || []).filter(m =>
    (m.pageNum ?? null) === (pageNum ?? null) &&
    (asmId ? m.asmId === asmId : (!m.asmId && m.category === category))
  )
  const d2 = minDist * minDist
  const kept = []
  let skipped = 0
  for (const h of hits || []) {
    const dup = same.some(m => (m.x - h.x) ** 2 + (m.y - h.y) ** 2 < d2)
    if (dup) skipped++
    else kept.push(h)
  }
  return { kept, skipped }
}

/**
 * Duplikátum-sugár a minta méretéből: a minta nagyobbik oldalának fele, PDF pt-ben.
 * @param {{w:number,h:number}|null} template — elemzési (300 DPI) pixelben
 * @param {number} analysisScale              — pl. 300/72
 */
export function dedupeRadiusFromTemplate(template, analysisScale) {
  if (!template || !template.w || !template.h || !analysisScale) return 6
  return Math.max(template.w, template.h) / analysisScale / 2
}
