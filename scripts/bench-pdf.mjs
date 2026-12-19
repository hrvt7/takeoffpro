#!/usr/bin/env node
// ─── PDF szimbólumkeresés — benchmark a mostani motorral ─────────────────────
//
// Használat:
//   npm run bench:pdf                       # tests/fixtures/real/ground_truth.json
//   npm run bench:pdf -- --dir <mappa>      # más mappa (pl. teszt-adat)
//   npm run bench:pdf -- --threshold 0.6    # UI-küszöb (alapértelmezett: 0.50, mint a PdfViewerben)
//   npm run bench:pdf -- --json out.json    # gépi kimenet is
//
// Mit mér: a mostani "Auto szimbólum" keresést (useAutoSymbolSearch.runAutoSymbolSearch)
// egy kategóriára, egy oldalon, a felhasználó által kijelölt minta-téglalapból indulva.
// A futás a valódi templateMatch.worker.js-t és generateCandidateRegions()-t hívja;
// a hook ~40 sornyi vezérlő logikája (régiók → worker → NMS → küszöb) itt le van
// másolva — ha a hook változik, ezt is frissíteni kell (lásd runCurrentEngine).
//
// Ground truth formátum: tests/fixtures/real/ground_truth.template.json
//   Koordináták PDF-pontban (1/72"), a 0°-os, 1.0-s skálájú viewport bal-felső
//   sarkához képest — ugyanaz a "doc" koordináta, amit az app használ.
//   - template: a kijelölt minta téglalapja {x,y,w,h}  (kötelező)
//   - count:    kézzel számolt darabszám              (kötelező)
//   - points:   [[x,y],...] a példányok középpontjai   (opcionális; ha megvan,
//               valódi precision/recall számolható, különben csak darabszám-eltérés)
//
// A tervek ügyféladatok: a mappa .gitignore-ban van, soha ne commitold.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ANALYSIS_SCALE = 300 / 72          // = useAutoSymbolSearch ANALYSIS_SCALE
const WORKER_THRESHOLD = 0.30            // = runWorkerSearch threshold
const DEFAULT_UI_THRESHOLD = 0.50        // = PdfViewer autoSymbolThreshold alapérték

// ── CLI ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const argVal = (name, dflt) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt
}
const DIR = path.resolve(ROOT, argVal('--dir', 'tests/fixtures/real'))
const UI_THRESHOLD = Number(argVal('--threshold', DEFAULT_UI_THRESHOLD))
const JSON_OUT = argVal('--json', null)
const GT_PATH = path.join(DIR, 'ground_truth.json')

if (!fs.existsSync(GT_PATH)) {
  console.error(`Nincs ground truth: ${path.relative(ROOT, GT_PATH)}`)
  console.error(`Másold a ${path.relative(ROOT, path.join(ROOT, 'tests/fixtures/real/ground_truth.template.json'))} mintát`)
  console.error('ground_truth.json néven, és tedd mellé a PDF-eket.')
  process.exit(2)
}
const GT = JSON.parse(fs.readFileSync(GT_PATH, 'utf8'))

// ── Böngésző-shimek a valódi app-kódhoz ──────────────────────────────────────
// templateMatch.worker.js: self.onmessage / self.postMessage
// pdfVectorAnalysis.js: performance.now (Node-ban van)
const origLog = console.log
const quiet = (fn) => async (...a) => { console.log = () => {}; try { return await fn(...a) } finally { console.log = origLog } }

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const { generateCandidateRegions } = await import(pathToFileURL(path.join(ROOT, 'src/utils/pdfVectorAnalysis.js')).href)
// A shim a pdf.js import UTÁN kell: a pdf.js Node-ban saját globális self-et állít be.
let workerResolve = null
const SELF_SHIM = {
  postMessage: (msg) => { if (workerResolve) { const r = workerResolve; workerResolve = null; r(msg) } },
}
globalThis.self = SELF_SHIM
await import(pathToFileURL(path.join(ROOT, 'src/workers/templateMatch.worker.js')).href)
const workerOnMessage = globalThis.self.onmessage
if (typeof workerOnMessage !== 'function') throw new Error('templateMatch.worker.js nem állított be self.onmessage-et')

function runWorker(payload) {
  return new Promise((resolve, reject) => {
    workerResolve = (msg) => msg.type === 'result' ? resolve(msg.hits) : reject(new Error(msg.message))
    // A pdf.js futás közben is átírhatja a globális self-et → hívás előtt visszaállítjuk.
    // (A worker onmessage szinkron, így a shim a teljes futás alatt érvényes.)
    globalThis.self = SELF_SHIM
    workerOnMessage({ data: payload })
  })
}

// ── Renderelés (renderPageImageData megfelelője, Node canvas-szal) ──────────
async function renderPage(doc, page, scale) {
  const viewport = page.getViewport({ scale, rotation: 0 })
  const w = Math.round(viewport.width), h = Math.round(viewport.height)
  const { canvas, context } = doc.canvasFactory.create(w, h)
  await page.render({ canvasContext: context, canvas, viewport }).promise
  const img = context.getImageData(0, 0, w, h)
  return { data: img.data, width: w, height: h }
}

function cropRgba(img, area) {
  const x0 = Math.max(0, Math.round(area.x * ANALYSIS_SCALE))
  const y0 = Math.max(0, Math.round(area.y * ANALYSIS_SCALE))
  const w = Math.min(img.width - x0, Math.round(area.w * ANALYSIS_SCALE))
  const h = Math.min(img.height - y0, Math.round(area.h * ANALYSIS_SCALE))
  const out = new Uint8ClampedArray(w * h * 4)
  for (let row = 0; row < h; row++) {
    const src = ((y0 + row) * img.width + x0) * 4
    out.set(img.data.subarray(src, src + w * 4), row * w * 4)
  }
  return { cropData: out, w, h }
}

// ── A mostani motor (useAutoSymbolSearch.runAutoSymbolSearch tükörképe) ─────
async function runCurrentEngine(page, img, tpl, uiThreshold) {
  const { cropData, w: tW, h: tH } = tpl
  const call = (area) => runWorker({
    imgData: img.data, imgW: img.width, imgH: img.height,
    tplData: cropData, tplW: tW, tplH: tH,
    threshold: WORKER_THRESHOLD,
    searchArea: area ? {
      x: Math.round(area.x * ANALYSIS_SCALE), y: Math.round(area.y * ANALYSIS_SCALE),
      w: Math.round(area.w * ANALYSIS_SCALE), h: Math.round(area.h * ANALYSIS_SCALE),
    } : null,
  })

  let allHits = []
  let usedCandidates = false, regionCount = 0
  try {
    const candidates = await generateCandidateRegions(page, Math.max(tW, tH) / ANALYSIS_SCALE)
    if (candidates && candidates.regions.length > 0) {
      usedCandidates = true
      regionCount = candidates.regions.length
      for (const region of candidates.regions) allHits.push(...await call(region))
    }
  } catch { /* a hook is full-page fallbackre vált */ }
  if (!usedCandidates || allHits.length === 0) allHits = await call(null)

  const nmsMinDist = Math.max(tW, tH) * 0.6
  allHits.sort((a, b) => b.score - a.score)
  const nms = []
  for (const h of allHits) {
    if (!nms.some(k => Math.hypot(h.x - k.x, h.y - k.y) < nmsMinDist)) nms.push(h)
  }
  const hits = nms
    .filter(h => h.score >= uiThreshold)
    .map(h => ({ x: h.x / ANALYSIS_SCALE, y: h.y / ANALYSIS_SCALE, score: h.score }))
  return { hits, regionCount, mode: usedCandidates ? 'candidates' : 'full-page' }
}

// ── Kiértékelés ─────────────────────────────────────────────────────────────
// A worker a találat KÖZÉPPONTJÁT adja (templateMatch.worker.js: x + sW/2).
// Párosítás: mohó, legközelebbi középpont, tűrés = a minta átlója (nagyvonalú,
// hogy egy elcsúszott marker még találatnak számítson). A marker pontosságát
// külön mérjük: átlagos eltolás (dx, dy) és átlagos távolság PDF-pontban.
function evaluate(hits, gt) {
  const res = { expected: gt.count, found: hits.length }
  res.countErrorPct = gt.count ? Math.round(((hits.length - gt.count) / gt.count) * 1000) / 10 : null
  if (!Array.isArray(gt.points) || gt.points.length === 0) return res
  const tol = Math.hypot(gt.template.w, gt.template.h)
  const used = new Set()
  let tp = 0, sdx = 0, sdy = 0, sd = 0
  for (const h of hits) {
    let best = -1, bestD = Infinity
    gt.points.forEach(([px, py], i) => {
      if (used.has(i)) return
      const d = Math.hypot(h.x - px, h.y - py)
      if (d < bestD) { bestD = d; best = i }
    })
    if (best >= 0 && bestD <= tol) {
      used.add(best); tp++
      sdx += h.x - gt.points[best][0]; sdy += h.y - gt.points[best][1]; sd += bestD
    }
  }
  res.tp = tp
  res.fp = hits.length - tp
  res.fn = gt.points.length - tp
  res.precision = hits.length ? tp / hits.length : null
  res.recall = gt.points.length ? tp / gt.points.length : null
  if (tp) res.markerOffsetPt = { dx: +(sdx / tp).toFixed(2), dy: +(sdy / tp).toFixed(2), dist: +(sd / tp).toFixed(2) }
  return res
}

const pct = (v) => v == null ? '   –  ' : `${(v * 100).toFixed(1).padStart(5)}%`

// ── Futtatás ────────────────────────────────────────────────────────────────
const rows = []
const byCategory = {}
const files = GT.files || {}
if (!Object.keys(files).length) {
  console.error('A ground_truth.json "files" mezője üres.')
  process.exit(2)
}

for (const [fileName, fileGt] of Object.entries(files)) {
  const pdfPath = path.join(DIR, fileName)
  if (!fs.existsSync(pdfPath)) { console.warn(`⚠ Hiányzik: ${fileName} — kihagyva`); continue }
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(fs.readFileSync(pdfPath)),
    verbosity: 0,
    standardFontDataUrl: path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/'),
  }).promise

  for (const [pageStr, pageGt] of Object.entries(fileGt.pages || {})) {
    const page = await doc.getPage(Number(pageStr))
    const tRender = performance.now()
    const img = await renderPage(doc, page, ANALYSIS_SCALE)
    const renderMs = performance.now() - tRender

    for (const [cat, gt] of Object.entries(pageGt.categories || {})) {
      if (!gt.template) { console.warn(`⚠ ${fileName} p${pageStr} ${cat}: nincs template — kihagyva`); continue }
      const tpl = cropRgba(img, gt.template)
      const t0 = performance.now()
      const out = await quiet(runCurrentEngine)(page, img, tpl, UI_THRESHOLD)
      const searchMs = performance.now() - t0
      const ev = evaluate(out.hits, gt)
      const row = { file: fileName, page: Number(pageStr), category: cat, ...ev,
        mode: out.mode, regions: out.regionCount,
        renderMs: Math.round(renderMs), searchMs: Math.round(searchMs),
        imagePx: `${img.width}×${img.height}` }
      rows.push(row)
      const agg = (byCategory[cat] ||= { expected: 0, found: 0, tp: 0, fp: 0, fn: 0, withPoints: 0, n: 0 })
      agg.n++; agg.expected += ev.expected; agg.found += ev.found
      if (ev.tp != null) { agg.withPoints++; agg.tp += ev.tp; agg.fp += ev.fp; agg.fn += ev.fn }
    }
    page.cleanup()
  }
  await doc.destroy()
}

console.log(`\nPDF benchmark — mostani motor (NCC, 300 DPI, UI-küszöb ${UI_THRESHOLD})\n`)
console.log('Fájl / oldal / kategória'.padEnd(46), 'elvárt  kapott  eltérés  precision  recall   mód          idő')
for (const r of rows) {
  console.log(
    `${r.file} p${r.page} ${r.category}`.slice(0, 45).padEnd(46),
    String(r.expected).padStart(6), String(r.found).padStart(7),
    `${r.countErrorPct == null ? '–' : (r.countErrorPct > 0 ? '+' : '') + r.countErrorPct + '%'}`.padStart(8),
    pct(r.precision).padStart(10), pct(r.recall).padStart(8),
    `${r.mode}${r.regions ? `(${r.regions})` : ''}`.padEnd(13),
    `${r.searchMs} ms`,
    r.markerOffsetPt ? `  marker-eltolás ${r.markerOffsetPt.dist} pt (dx ${r.markerOffsetPt.dx}, dy ${r.markerOffsetPt.dy})` : '',
  )
}
console.log('\nKategóriánként:')
for (const [cat, a] of Object.entries(byCategory)) {
  const prec = a.withPoints ? a.tp / Math.max(a.tp + a.fp, 1) : null
  const rec = a.withPoints ? a.tp / Math.max(a.tp + a.fn, 1) : null
  const err = a.expected ? ((a.found - a.expected) / a.expected) * 100 : null
  console.log(`  ${cat.padEnd(24)} elvárt ${String(a.expected).padStart(5)}  kapott ${String(a.found).padStart(5)}  eltérés ${err == null ? '–' : err.toFixed(1) + '%'}  precision ${pct(prec)}  recall ${pct(rec)}${a.withPoints < a.n ? `  (pontok csak ${a.withPoints}/${a.n} mintán)` : ''}`)
}
if (JSON_OUT) {
  fs.writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify({ threshold: UI_THRESHOLD, rows, byCategory }, null, 2))
  console.log(`\nJSON: ${JSON_OUT}`)
}
