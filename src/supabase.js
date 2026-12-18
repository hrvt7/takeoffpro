import { createClient } from '@supabase/supabase-js'
import { buildQuoteRow } from './utils/quoteMapping.js'
import { buildPublicQuoteSnapshot } from './utils/publicQuoteSnapshot.js'

// ── Env validation ──────────────────────────────────────────────────────────
const SUPABASE_URL  = import.meta.env.VITE_SUPABASE_URL
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON_KEY

/** @type {boolean} true when both required env vars are present */
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON)

if (!supabaseConfigured) {
  console.error(
    '[TakeoffPro] Hiányzó Supabase konfiguráció!\n' +
    '  VITE_SUPABASE_URL:      ' + (SUPABASE_URL  ? '✓' : '✗ HIÁNYZIK') + '\n' +
    '  VITE_SUPABASE_ANON_KEY: ' + (SUPABASE_ANON ? '✓' : '✗ HIÁNYZIK') + '\n' +
    '  → A .env fájlból hiányzik. Lásd: .env.example\n' +
    '  → Az app offline módban működik (localStorage only).'
  )
}

// Safe client init — pass dummy values if unconfigured to avoid createClient crash.
// All remote operations guard on supabaseConfigured before calling.
export const supabase = createClient(
  SUPABASE_URL  || 'https://placeholder.supabase.co',
  SUPABASE_ANON || 'eyJ_placeholder',
  { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } },
)

// ── Guard helper ────────────────────────────────────────────────────────────
function requireConfig(op) {
  if (!supabaseConfigured) {
    throw new Error(`[TakeoffPro] ${op}: Supabase nincs konfigurálva. Ellenőrizd a .env fájlt.`)
  }
}

// ── Auth helpers ───────────────────────────────────────────────────────────────
export async function signUp(email, password, fullName) {
  requireConfig('signUp')
  const { data, error } = await supabase.auth.signUp({
    email, password, options: { data: { full_name: fullName } },
  })
  if (error) throw error
  return data
}
export async function signIn(email, password) {
  requireConfig('signIn')
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data
}
export async function resetPassword(email) {
  requireConfig('resetPassword')
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + '/',
  })
  if (error) throw error
}
export async function updatePassword(newPassword) {
  requireConfig('updatePassword')
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw error
}
export async function resendConfirmation(email) {
  requireConfig('resendConfirmation')
  const { error } = await supabase.auth.resend({ type: 'signup', email })
  if (error) throw error
}
export async function signOut() {
  requireConfig('signOut')
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}
export async function getSession() {
  if (!supabaseConfigured) return null
  const { data: { session } } = await supabase.auth.getSession()
  return session
}
export function onAuthChange(cb) {
  if (!supabaseConfigured) return { data: { subscription: { unsubscribe() {} } } }
  return supabase.auth.onAuthStateChange((event, session) => cb(session, event))
}

/**
 * Build headers for authenticated API calls.
 * Includes Supabase access_token as Bearer if session exists.
 */
export async function getAuthHeaders(contentType = 'application/json') {
  const headers = { 'Content-Type': contentType }
  try {
    // getSession() returns the cached session which may have an expired access_token.
    // Supabase access_tokens live ~1 hour. If the user's tab was idle, the auto-refresh
    // may not have run. We proactively check and refresh before sending API requests.
    let session = await getSession()
    if (session?.access_token) {
      const expiresAt = session.expires_at ? session.expires_at * 1000 : 0
      const isExpiredOrSoon = !expiresAt || Date.now() > expiresAt - 120000 // 2 min buffer
      if (isExpiredOrSoon) {
        try {
          const { data } = await supabase.auth.refreshSession()
          if (data?.session?.access_token) session = data.session
        } catch { /* refresh failed — use existing token as-is */ }
      }
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
  } catch { /* no session available — headers without auth */ }
  return headers
}

// ── Profile ────────────────────────────────────────────────────────────────────
export async function getProfile() {
  requireConfig('getProfile')
  const { data, error } = await supabase.from('profiles').select('*').single()
  if (error && error.code !== 'PGRST116') throw error
  return data
}

// ── Settings ───────────────────────────────────────────────────────────────────
export async function loadSettingsRemote() {
  requireConfig('loadSettingsRemote')
  const { data, error } = await supabase.from('settings').select('data').single()
  if (error && error.code !== 'PGRST116') throw error
  return data?.data || null
}
export async function saveSettingsRemote(obj) {
  requireConfig('saveSettingsRemote')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase.from('settings').upsert(
    { user_id: user.id, data: obj }, { onConflict: 'user_id' }
  )
  if (error) throw error
}

// ── Quotes ─────────────────────────────────────────────────────────────────────
export async function loadQuotesRemote() {
  requireConfig('loadQuotesRemote')
  const { data, error } = await supabase
    .from('quotes').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}
// Re-export for external consumers
export { buildQuoteRow } from './utils/quoteMapping.js'

export async function saveQuoteRemote(quote) {
  requireConfig('saveQuoteRemote')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const row = buildQuoteRow(quote, user.id)
  const { error } = await supabase.from('quotes').upsert(row, { onConflict: 'user_id,quote_number' })
  if (error) throw error
}
export async function deleteQuoteRemote(quoteNumber) {
  requireConfig('deleteQuoteRemote')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase.from('quotes').delete()
    .eq('user_id', user.id)
    .eq('quote_number', quoteNumber)
  if (error) throw error
}

// ── Work items / Materials / Assemblies ────────────────────────────────────────
async function upsertUserBlob(table, dataArray) {
  requireConfig('upsertUserBlob:' + table)
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  // Wrap data with _savedAt timestamp for cross-device freshness comparison.
  // The timestamp lives inside the JSONB data column — no schema change needed.
  const blob = { _items: dataArray, _savedAt: new Date().toISOString() }
  const { error } = await supabase.from(table).upsert(
    { user_id: user.id, data: blob }, { onConflict: 'user_id' }
  )
  if (error) throw error
}
async function loadUserBlob(table) {
  requireConfig('loadUserBlob:' + table)
  const { data, error } = await supabase.from(table).select('data').single()
  if (error && error.code !== 'PGRST116') throw error
  const blob = data?.data
  if (!blob) return null
  // Handle both new format { _items, _savedAt } and legacy raw array
  if (blob._items && blob._savedAt) return blob._items
  return blob // legacy: raw array stored directly
}
/** Load user blob WITH savedAt timestamp for merge decisions */
export async function loadUserBlobWithTime(table) {
  requireConfig('loadUserBlobWithTime:' + table)
  const { data, error } = await supabase.from(table).select('data').single()
  if (error && error.code !== 'PGRST116') throw error
  const blob = data?.data
  if (!blob) return { data: null, savedAt: null }
  if (blob._items && blob._savedAt) return { data: blob._items, savedAt: blob._savedAt }
  return { data: blob, savedAt: null } // legacy: no timestamp
}
export const loadWorkItemsRemote   = () => loadUserBlob('work_items')
export const loadWorkItemsWithTime = () => loadUserBlobWithTime('work_items')
export const saveWorkItemsRemote   = (d) => upsertUserBlob('work_items', d)
export const loadMaterialsRemote   = () => loadUserBlob('materials')
export const loadMaterialsWithTime = () => loadUserBlobWithTime('materials')
export const saveMaterialsRemote   = (d) => upsertUserBlob('materials', d)
export const loadAssembliesRemote  = () => loadUserBlob('assemblies')
export const loadAssembliesWithTime = () => loadUserBlobWithTime('assemblies')
export const saveAssembliesRemote  = (d) => upsertUserBlob('assemblies', d)
export const loadProjectsRemote    = () => loadUserBlob('projects')
export const loadProjectsWithTime  = () => loadUserBlobWithTime('projects')
export const saveProjectsRemote    = (d) => upsertUserBlob('projects', d)
export const loadPlansRemote       = () => loadUserBlob('plans_meta')
export const loadPlansWithTime     = () => loadUserBlobWithTime('plans_meta')
export const savePlansRemote       = (d) => upsertUserBlob('plans_meta', d)

// ── Plan annotations (per-plan, keyed by user_id + plan_id) ─────────────────
export async function saveAnnotationsRemote(planId, annotations) {
  requireConfig('saveAnnotationsRemote')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase.from('plan_annotations').upsert(
    { user_id: user.id, plan_id: planId, data: annotations },
    { onConflict: 'user_id,plan_id' }
  )
  if (error) throw error
}
export async function loadAnnotationsRemote(planId) {
  requireConfig('loadAnnotationsRemote')
  const { data, error } = await supabase.from('plan_annotations')
    .select('data').eq('plan_id', planId).single()
  if (error && error.code !== 'PGRST116') throw error
  return data?.data || null
}

// ── Plan annotation cleanup ─────────────────────────────────────────────────
export async function deleteAnnotationsRemote(planId) {
  requireConfig('deleteAnnotationsRemote')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase.from('plan_annotations')
    .delete()
    .eq('user_id', user.id)
    .eq('plan_id', planId)
  if (error) throw error
}

// ── Plan file/blob Storage backup ────────────────────────────────────────────
const PLAN_FILES_BUCKET = 'plan-files'

const EXT_MAP = { pdf: 'pdf', dxf: 'dxf', dwg: 'dwg' }

export async function uploadPlanBlob(planId, fileBlob, fileType) {
  requireConfig('uploadPlanBlob')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const ext = EXT_MAP[fileType?.toLowerCase()] || 'bin'
  const path = `${user.id}/${planId}.${ext}`
  const { error } = await supabase.storage
    .from(PLAN_FILES_BUCKET)
    .upload(path, fileBlob, { upsert: true, contentType: fileBlob.type || 'application/octet-stream' })
  if (error) throw error
}

export async function downloadPlanBlob(planId, fileType) {
  requireConfig('downloadPlanBlob')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const ext = EXT_MAP[fileType?.toLowerCase()] || 'bin'
  const path = `${user.id}/${planId}.${ext}`
  const { data, error } = await supabase.storage
    .from(PLAN_FILES_BUCKET)
    .download(path)
  if (error) throw error
  return data // Blob
}

export async function deletePlanBlob(planId, fileType) {
  requireConfig('deletePlanBlob')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const ext = EXT_MAP[fileType?.toLowerCase()] || 'bin'
  const path = `${user.id}/${planId}.${ext}`
  const { error } = await supabase.storage
    .from(PLAN_FILES_BUCKET)
    .remove([path])
  if (error) throw error
}

// ── Quote Shares (client-facing portal) ─────────────────────────────────────

/**
 * Creates a shareable link token for a quote.
 * Stores a snapshot of the quote + company data so the link stays valid
 * even if the original quote is edited later.
 *
 * @param {object} quote        — Full quote object
 * @param {object} companyData  — { name, email, phone } from settings
 * @returns {string} The public share token (32-char hex)
 */
export async function createQuoteShare(quote, companyData = {}) {
  requireConfig('createQuoteShare')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Nem vagy bejelentkezve.')

  // Check if a share already exists for this quote
  const { data: existing } = await supabase
    .from('quote_shares')
    .select('token, status')
    .eq('quote_id', quote.id)
    .eq('user_id', user.id)
    .neq('status', 'expired')
    .maybeSingle()

  if (existing) return existing.token

  const { data, error } = await supabase
    .from('quote_shares')
    .insert({
      quote_id: quote.id,
      user_id: user.id,
      // quote_data: teljes belső objektum — csak a tulajdonos olvashatja (RLS owner_all)
      quote_data: quote,
      // quote_public: whitelist pillanatkép — ezt kapja az ügyfél a get_quote_share RPC-n át
      quote_public: buildPublicQuoteSnapshot(quote),
      company_data: companyData,
    })
    .select('token')
    .single()

  if (error) throw error
  return data.token
}

/**
 * Loads a quote share by its public token.
 * No authentication required — used by the client portal.
 * Goes through the `get_quote_share` SECURITY DEFINER RPC: anon has no direct
 * table access, and only the sanitized `quote_public` snapshot is returned.
 *
 * @param {string} token
 * @returns {{ quote_public, company_data, status, expires_at, accepted_by_name, accepted_at } | null}
 *   null if the token is unknown, expired, or the share has no public snapshot yet.
 */
export async function loadQuoteByToken(token) {
  if (!supabaseConfigured) return null
  const { data, error } = await supabase.rpc('get_quote_share', { p_token: token })
  if (error) return null
  const row = Array.isArray(data) ? data[0] : data
  if (!row || !row.quote_public) return null
  return row
}

/** Same rule as accept_quote_share() in the DB: trimmed, 2–120 chars, no control chars. */
export function validateAcceptName(name) {
  const n = String(name ?? '').trim()
  if (n.length < 2) return 'Kérjük, add meg a teljes nevedet (legalább 2 karakter).'
  if (n.length > 120) return 'A név legfeljebb 120 karakter lehet.'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F-\u009F]/.test(n)) return 'A név nem tartalmazhat vezérlőkaraktert.'
  return null
}

/**
 * Marks a quote share as accepted by the client.
 * No authentication required — uses the `accept_quote_share` RPC, which only
 * touches status / accepted_at / accepted_by_name on a pending, non-expired share.
 * After acceptance, fires a best-effort notification to the contractor.
 *
 * @param {string} token
 * @param {string} acceptedByName — Client's name
 * @returns {boolean} true if accepted now; false if already accepted / expired / invalid
 */
export async function acceptQuoteShare(token, acceptedByName) {
  if (!supabaseConfigured) throw new Error('Supabase nincs konfigurálva.')
  const { data: accepted, error } = await supabase.rpc('accept_quote_share', {
    p_token: token,
    p_name: String(acceptedByName ?? '').trim(),
  })
  if (error) throw error
  if (accepted !== true) return false

  // Best-effort email notification to contractor — errors are silently ignored
  // so the acceptance flow is never blocked by a missing email config.
  try {
    const apiBase = import.meta.env.VITE_API_URL || window.location.origin
    await fetch(`${apiBase}/api/notify-quote-accepted`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ token }),
    })
  } catch {
    // Non-critical — acceptance already recorded above
  }
  return true
}
