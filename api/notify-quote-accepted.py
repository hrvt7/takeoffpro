import sys, os; sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
"""
api/notify-quote-accepted.py
Értesítési endpoint — kliens elfogadta az ajánlatot → email a vállalkozónak.

Hívás módja (client-side, elfogadás után):
  POST /api/notify-quote-accepted
  Body: { "token": "<64-hex-token>" }

Biztonság (2026-12-18):
  - Egy megosztásra legfeljebb EGY e-mail megy ki: a küldés előtt atomikusan
    "lefoglaljuk" a sort (PATCH ... WHERE notified_at IS NULL → notified_at = now()).
    Csak az a hívás küld, amelyik a foglalást megkapta.
  - Csak `status = 'accepted'` és 15 percen belüli `accepted_at` esetén küld,
    így egy régi token nem használható e-mail-spamre.
  - Minden felhasználótól / ajánlatból származó szöveg html.escape-elve kerül az
    e-mailbe (ügyfél neve, projektnév, cégnév).
  - Belső hibaüzenet nem kerül a válaszba (csak a szerver logba).

Szükséges Vercel environment variables:
  SUPABASE_URL / VITE_SUPABASE_URL  — Supabase projekt URL
  SUPABASE_SERVICE_ROLE_KEY          — service role kulcs (quote_shares olvasás/írás)
  RESEND_API_KEY                     — Resend.com API kulcs (email küldéshez)
  NOTIFY_FROM_EMAIL                  — Feladó email (pl. no-reply@rajnlat.hu)
"""

from http.server import BaseHTTPRequestHandler
from datetime import datetime, timedelta, timezone
from html import escape
import json, os, re, urllib.parse, urllib.request
from security_helpers import send_cors_headers, check_origin, check_rate_limit, rate_limit_response

SUPABASE_URL         = os.environ.get('SUPABASE_URL') or os.environ.get('VITE_SUPABASE_URL', '')
SUPABASE_SERVICE_KEY = os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '')
RESEND_API_KEY       = os.environ.get('RESEND_API_KEY', '')
NOTIFY_FROM_EMAIL    = os.environ.get('NOTIFY_FROM_EMAIL', 'no-reply@takeoffpro.app')

TOKEN_RE       = re.compile(r'^[a-f0-9]{64}$')
CONTROL_RE     = re.compile(r'[\x00-\x1f\x7f-\x9f]')
NOTIFY_WINDOW  = timedelta(minutes=15)
MAX_BODY_BYTES = 4096
SHARE_FIELDS   = 'quote_data,company_data,accepted_by_name,accepted_at,user_id'


def _log(msg):
    print(f'[notify-quote-accepted] {msg}', file=sys.stderr)


def _supabase_request(method, path, body=None, prefer=None):
    """Supabase REST hívás service role kulccsal."""
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    headers = {
        'apikey':        SUPABASE_SERVICE_KEY,
        'Authorization': f'Bearer {SUPABASE_SERVICE_KEY}',
        'Accept':        'application/json',
    }
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    if prefer:
        headers['Prefer'] = prefer
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=8) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def _iso(dt):
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ')


def claim_notification(token, now):
    """
    Atomikus foglalás: csak akkor ad vissza sort, ha EZ a hívás állította be a
    notified_at-et (status=accepted, notified_at IS NULL, accepted_at az ablakon belül).
    Üres lista → nincs mit küldeni (már értesítve, nem elfogadott, vagy túl régi).
    """
    q = urllib.parse.quote
    path = (
        f"quote_shares?token=eq.{token}"
        f"&status=eq.accepted"
        f"&notified_at=is.null"
        f"&accepted_at=gte.{q(_iso(now - NOTIFY_WINDOW))}"
        f"&select={SHARE_FIELDS}"
    )
    return _supabase_request('PATCH', path, body={'notified_at': _iso(now)}, prefer='return=representation') or []


def release_notification(token, claimed_at):
    """Sikertelen küldés után visszaadja a foglalást (csak ha még a miénk)."""
    q = urllib.parse.quote
    path = f"quote_shares?token=eq.{token}&notified_at=eq.{q(_iso(claimed_at))}"
    _supabase_request('PATCH', path, body={'notified_at': None}, prefer='return=minimal')


def lookup_profile_email(user_id):
    rows = _supabase_request('GET', f"profiles?id=eq.{urllib.parse.quote(str(user_id))}&select=email") or []
    return (rows[0].get('email') or '').strip() if rows else ''


def send_resend_email(to, subject, html):
    """Resend.com API-n keresztül küld emailt."""
    payload = json.dumps({
        'from':    NOTIFY_FROM_EMAIL,
        'to':      [to],
        'subject': subject,
        'html':    html,
    }).encode()
    req = urllib.request.Request(
        'https://api.resend.com/emails',
        data=payload,
        headers={
            'Authorization': f'Bearer {RESEND_API_KEY}',
            'Content-Type':  'application/json',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def _plain(value, fallback=''):
    """Egysoros, vezérlőkarakter-mentes szöveg (subject / HTML előtt)."""
    s = CONTROL_RE.sub(' ', str(value if value is not None else '')).strip()
    return s or fallback


def _number(value, default=0.0):
    try:
        n = float(value)
        return n if n == n and abs(n) != float('inf') else default
    except (TypeError, ValueError):
        return default


def build_email_html(quote_data, company_data, accepted_by_name, accepted_at):
    """Generates a simple but professional HTML email body. Minden szöveg escape-elve."""
    quote_data   = quote_data if isinstance(quote_data, dict) else {}
    company_data = company_data if isinstance(company_data, dict) else {}

    project = escape(_plain(quote_data.get('projectName') or quote_data.get('project_name'), 'Ismeretlen projekt'))
    gross   = _number(quote_data.get('gross'), 0)
    vat_pct = _number(quote_data.get('vatPercent'), 27)  # nullish-safe: 0% ÁFA érvényes
    brutto  = int(gross * (1 + vat_pct / 100))

    def fmt(n):
        return f"{int(n):,}".replace(',', '\u00a0') + ' Ft'

    company_name = escape(_plain(company_data.get('name'), 'TakeoffPro'))
    name         = escape(_plain(accepted_by_name, 'Ismeretlen ügyfél'))
    accepted_ts  = _plain(accepted_at)
    if 'T' in accepted_ts:
        accepted_ts = accepted_ts.replace('T', ' ').split('.')[0]
    accepted_ts  = escape(accepted_ts)
    vat_label    = escape(f"{vat_pct:g}")

    return f"""
<!DOCTYPE html>
<html lang="hu">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F9FAFB;font-family:Inter,Arial,sans-serif">
  <div style="max-width:520px;margin:40px auto;background:#fff;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden">
    <!-- Header -->
    <div style="background:#059669;padding:24px 28px">
      <div style="color:#fff;font-size:22px;font-weight:800">✓ Ajánlat elfogadva</div>
      <div style="color:#D1FAE5;font-size:13px;margin-top:4px">{company_name}</div>
    </div>
    <!-- Body -->
    <div style="padding:28px">
      <p style="margin:0 0 16px;font-size:15px;color:#111827">
        <strong>{name}</strong> elfogadta az árajánlatot:
      </p>
      <!-- Quote card -->
      <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;padding:18px 20px;margin-bottom:20px">
        <div style="font-size:16px;font-weight:700;color:#111827;margin-bottom:12px">{project}</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <tr>
            <td style="color:#6B7280;padding:4px 0">Nettó összeg</td>
            <td style="text-align:right;color:#111827;font-weight:600">{fmt(gross)}</td>
          </tr>
          <tr>
            <td style="color:#6B7280;padding:4px 0">ÁFA ({vat_label}%)</td>
            <td style="text-align:right;color:#6B7280">{fmt(gross * vat_pct / 100)}</td>
          </tr>
          <tr style="border-top:1px solid #E5E7EB">
            <td style="color:#111827;font-weight:700;padding:8px 0 4px">Bruttó végösszeg</td>
            <td style="text-align:right;color:#059669;font-weight:800;font-size:16px">{fmt(brutto)}</td>
          </tr>
        </table>
      </div>
      <p style="margin:0;font-size:12px;color:#9CA3AF">
        Elfogadás időpontja: {accepted_ts}<br>
        Elfogadó neve: {name}
      </p>
    </div>
    <!-- Footer -->
    <div style="border-top:1px solid #E5E7EB;padding:14px 28px;text-align:center;font-size:11px;color:#9CA3AF">
      TakeoffPro — Elektromos felmérés és árajánlat-készítő
    </div>
  </div>
</body>
</html>
""".strip()


def build_subject(project_name, accepted_name):
    return f"✓ Elfogadva: {_plain(project_name, 'Árajánlat')[:120]} — {_plain(accepted_name, 'Ismeretlen ügyfél')[:120]}"


def process_notification(token, now=None):
    """
    A teljes üzleti logika, HTTP-tól függetlenül (tesztelhető).
    Visszatérés: (http_status, payload_dict)
    """
    now = now or datetime.now(timezone.utc)

    if not isinstance(token, str) or not TOKEN_RE.match(token):
        return 400, {'error': 'Érvénytelen token.'}

    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        return 503, {'error': 'Supabase nincs konfigurálva.'}
    if not RESEND_API_KEY:
        # Soft-skip: notify is optional; don't block the acceptance flow
        return 200, {'skipped': True, 'reason': 'email_not_configured'}

    # ── Atomikus foglalás ────────────────────────────────────────────────────
    try:
        rows = claim_notification(token, now)
    except Exception as e:
        _log(f'claim failed: {e!r}')
        return 502, {'error': 'Átmeneti hiba, próbáld újra később.'}

    if not rows:
        # Már értesítve / nem elfogadott / ablakon kívül / ismeretlen token — szándékosan nem különböztetjük meg.
        return 200, {'skipped': True, 'reason': 'not_eligible'}

    share        = rows[0]
    company_data = share.get('company_data') if isinstance(share.get('company_data'), dict) else {}
    contractor_email = _plain(company_data.get('email'))

    if not contractor_email and share.get('user_id'):
        try:
            contractor_email = _plain(lookup_profile_email(share['user_id']))
        except Exception as e:
            _log(f'profile lookup failed: {e!r}')

    if not contractor_email:
        # Nincs kinek küldeni — a foglalás marad, nincs értelme újrapróbálni.
        return 200, {'skipped': True, 'reason': 'no_contractor_email'}

    quote_data    = share.get('quote_data') if isinstance(share.get('quote_data'), dict) else {}
    accepted_name = share.get('accepted_by_name') or ''
    project_name  = quote_data.get('projectName') or quote_data.get('project_name') or 'Árajánlat'

    subject = build_subject(project_name, accepted_name)
    html    = build_email_html(quote_data, company_data, accepted_name, share.get('accepted_at') or '')

    try:
        result = send_resend_email(contractor_email, subject, html)
        return 200, {'sent': True, 'id': (result or {}).get('id')}
    except Exception as e:
        _log(f'send failed: {e!r}')
        # Foglalás visszaadása, hogy az ablakon belül egy újabb hívás még küldhessen.
        try:
            release_notification(token, now)
        except Exception as e2:
            _log(f'release failed: {e2!r}')
        return 200, {'sent': False}


class handler(BaseHTTPRequestHandler):

    def do_OPTIONS(self):
        self.send_response(204)
        send_cors_headers(self)
        self.end_headers()

    def _respond(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        send_cors_headers(self)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', len(data))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if not check_origin(self): return
        if not check_rate_limit(self, limit=10): return rate_limit_response(self)

        # ── Parse body ────────────────────────────────────────────────────────
        try:
            length = int(self.headers.get('Content-Length', 0) or 0)
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY_BYTES:
            return self._respond(400, {'error': 'Érvénytelen kérés.'})
        try:
            body = json.loads(self.rfile.read(length) or b'{}') if length else {}
        except (ValueError, UnicodeDecodeError):
            return self._respond(400, {'error': 'Érvénytelen kérés.'})
        raw   = body.get('token') if isinstance(body, dict) else None
        token = raw.strip() if isinstance(raw, str) else ''

        status, payload = process_notification(token)
        return self._respond(status, payload)
