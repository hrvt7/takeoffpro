#!/usr/bin/env node
// ── Egyszeri backfill: quote_shares.quote_public kitöltése ───────────────────
// A 20261218_quote_shares_lockdown migráció után a portál csak a quote_public
// oszlopot látja. Ez a script a meglévő sorokra (quote_public IS NULL) a
// kliensoldali buildPublicQuoteSnapshot()-tal állítja elő a pillanatképet —
// ugyanazzal a függvénnyel, amit a createQuoteShare használ.
//
// Futtatás (szerveroldali kulccsal, SOHA ne kerüljön a repóba):
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/backfill-quote-public.mjs            # dry-run: csak számol
//   node scripts/backfill-quote-public.mjs --apply    # ténylegesen ír
//
// Idempotens: csak quote_public IS NULL sorokat érint, újrafuttatható.
// Nem ír ki ajánlattartalmat a konzolra (csak sor-azonosítókat és darabszámot).

import { buildPublicQuoteSnapshot } from '../src/utils/publicQuoteSnapshot.js'

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const apply = process.argv.includes('--apply')
const PAGE = 200

if (!url || !key) {
  console.error('Hiányzó env: SUPABASE_URL és SUPABASE_SERVICE_ROLE_KEY kell.')
  process.exit(2)
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
}

async function rest(path, init = {}) {
  const res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } })
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path.split('?')[0]} → HTTP ${res.status}: ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

let scanned = 0, updated = 0, failed = 0
let lastId = null

// Keyset pagination id szerint (a dry-run nem módosít, így offset helyett ez stabil).
for (;;) {
  const after = lastId ? `&id=gt.${lastId}` : ''
  const rows = await rest(`quote_shares?select=id,quote_data&quote_public=is.null&order=id.asc&limit=${PAGE}${after}`)
  if (!rows.length) break
  for (const row of rows) {
    scanned++
    lastId = row.id
    if (!apply) continue
    try {
      const snapshot = buildPublicQuoteSnapshot(row.quote_data || {})
      await rest(`quote_shares?id=eq.${row.id}&quote_public=is.null`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ quote_public: snapshot }),
      })
      updated++
    } catch (err) {
      failed++
      console.error(`  ✗ ${row.id}: ${err.message}`)
    }
  }
  if (rows.length < PAGE) break
}

console.log(apply
  ? `Kész: ${updated} sor frissítve, ${failed} hiba (${scanned} vizsgálva).`
  : `Dry-run: ${scanned} sor vár backfillre. Futtasd --apply kapcsolóval az íráshoz.`)
process.exit(failed ? 1 : 0)
