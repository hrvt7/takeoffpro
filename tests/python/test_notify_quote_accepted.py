"""
Tesztek: api/notify-quote-accepted.py
Futtatás: python3 -m unittest discover -s tests/python -v
"""
import importlib.util
import os
import threading
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TOKEN = 'a' * 64
NOW = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)


def load_module():
    path = os.path.join(ROOT, 'api', 'notify-quote-accepted.py')
    spec = importlib.util.spec_from_file_location('notify_quote_accepted', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.SUPABASE_URL = 'https://example.supabase.co'
    mod.SUPABASE_SERVICE_KEY = 'service'
    mod.RESEND_API_KEY = 'resend'
    return mod


def share_row(**overrides):
    row = {
        'quote_data': {'projectName': 'Lakás <b>felújítás</b>', 'gross': 100000, 'vatPercent': 27},
        'company_data': {'name': 'Villany & Társa <Kft>', 'email': 'vallalkozo@example.hu'},
        'accepted_by_name': '<a href="https://evil.example">Kattints</a><script>alert(1)</script>',
        'accepted_at': '2026-12-18T11:58:00.000Z',
        'user_id': '11111111-1111-1111-1111-111111111111',
    }
    row.update(overrides)
    return row


class EscapeTests(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()

    def test_html_injection_is_escaped(self):
        row = share_row()
        html = self.mod.build_email_html(row['quote_data'], row['company_data'], row['accepted_by_name'], row['accepted_at'])
        self.assertNotIn('<script>', html)
        self.assertNotIn('<a href', html)
        self.assertNotIn('<b>', html)
        self.assertNotIn('<Kft>', html)
        self.assertIn('&lt;script&gt;', html)
        self.assertIn('&lt;a href=&quot;https://evil.example&quot;&gt;', html)
        self.assertIn('Villany &amp; Társa &lt;Kft&gt;', html)
        self.assertIn('Lakás &lt;b&gt;felújítás&lt;/b&gt;', html)

    def test_subject_has_no_line_breaks(self):
        subject = self.mod.build_subject('Projekt\r\nBcc: x@y.z', 'Név\nInjekció')
        self.assertNotIn('\n', subject)
        self.assertNotIn('\r', subject)

    def test_non_dict_and_garbage_values_do_not_crash(self):
        html = self.mod.build_email_html(None, 'nem-dict', None, None)
        self.assertIn('Ismeretlen ügyfél', html)
        html = self.mod.build_email_html({'gross': 'abc', 'vatPercent': 'x'}, {}, 'Név', '')
        self.assertIn('>0 Ft<', html)

    def test_zero_vat_is_respected(self):
        html = self.mod.build_email_html({'gross': 1000, 'vatPercent': 0}, {}, 'Név', '')
        self.assertIn('ÁFA (0%)', html)


class ProcessNotificationTests(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()
        self.sent = []
        self.mod.send_resend_email = lambda to, subject, html: self.sent.append((to, subject, html)) or {'id': 'em_1'}
        self.mod.lookup_profile_email = mock.Mock(return_value='')
        self.mod.release_notification = mock.Mock()

    def test_invalid_token_rejected_before_any_io(self):
        self.mod.claim_notification = mock.Mock()
        for bad in ['', 'abc', 'A' * 64, 'g' * 64, "a' or 1=1", None, 123]:
            status, _ = self.mod.process_notification(bad, NOW)
            self.assertEqual(status, 400, bad)
        self.mod.claim_notification.assert_not_called()

    def test_sends_once_when_claim_succeeds(self):
        self.mod.claim_notification = mock.Mock(return_value=[share_row()])
        status, payload = self.mod.process_notification(TOKEN, NOW)
        self.assertEqual((status, payload.get('sent')), (200, True))
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0][0], 'vallalkozo@example.hu')
        self.assertNotIn('<script>', self.sent[0][2])

    def test_duplicate_call_does_not_send_again(self):
        # Az atomikus PATCH csak az első hívásnak ad vissza sort.
        claimed = {'done': False}
        lock = threading.Lock()

        def claim(token, now):
            with lock:
                if claimed['done']:
                    return []
                claimed['done'] = True
                return [share_row()]

        self.mod.claim_notification = claim
        results = [self.mod.process_notification(TOKEN, NOW) for _ in range(5)]
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(sum(1 for _, p in results if p.get('sent')), 1)
        self.assertTrue(all(p.get('reason') == 'not_eligible' for _, p in results[1:]))

    def test_not_eligible_is_skipped_without_leaking_reason(self):
        self.mod.claim_notification = mock.Mock(return_value=[])
        status, payload = self.mod.process_notification(TOKEN, NOW)
        self.assertEqual(status, 200)
        self.assertEqual(payload, {'skipped': True, 'reason': 'not_eligible'})
        self.assertEqual(self.sent, [])

    def test_send_failure_releases_claim_and_hides_error(self):
        self.mod.claim_notification = mock.Mock(return_value=[share_row()])

        def boom(*a):
            raise RuntimeError('resend 500: secret internals')
        self.mod.send_resend_email = boom
        status, payload = self.mod.process_notification(TOKEN, NOW)
        self.assertEqual((status, payload), (200, {'sent': False}))
        self.mod.release_notification.assert_called_once_with(TOKEN, NOW)

    def test_claim_failure_hides_internal_error(self):
        self.mod.claim_notification = mock.Mock(side_effect=RuntimeError('db password=...'))
        status, payload = self.mod.process_notification(TOKEN, NOW)
        self.assertEqual(status, 502)
        self.assertNotIn('password', str(payload))

    def test_falls_back_to_profile_email(self):
        self.mod.claim_notification = mock.Mock(return_value=[share_row(company_data={'name': 'X'})])
        self.mod.lookup_profile_email = mock.Mock(return_value='profil@example.hu')
        self.mod.process_notification(TOKEN, NOW)
        self.assertEqual(self.sent[0][0], 'profil@example.hu')

    def test_no_email_configured_is_soft_skip(self):
        self.mod.RESEND_API_KEY = ''
        self.mod.claim_notification = mock.Mock()
        status, payload = self.mod.process_notification(TOKEN, NOW)
        self.assertEqual((status, payload.get('skipped')), (200, True))
        self.mod.claim_notification.assert_not_called()


class ClaimQueryTests(unittest.TestCase):
    """A foglaló PATCH szűrői: ezek adják az atomicitást és a 15 perces ablakot."""

    def setUp(self):
        self.mod = load_module()
        self.calls = []
        self.mod._supabase_request = lambda method, path, body=None, prefer=None: self.calls.append((method, path, body, prefer)) or []

    def test_claim_filters(self):
        self.mod.claim_notification(TOKEN, NOW)
        method, path, body, prefer = self.calls[0]
        self.assertEqual(method, 'PATCH')
        self.assertIn(f'token=eq.{TOKEN}', path)
        self.assertIn('status=eq.accepted', path)
        self.assertIn('notified_at=is.null', path)
        self.assertIn('accepted_at=gte.2026-12-18T11%3A45%3A00.000000Z', path)
        self.assertEqual(body, {'notified_at': '2026-12-18T12:00:00.000000Z'})
        self.assertEqual(prefer, 'return=representation')

    def test_release_only_clears_own_claim(self):
        self.mod.release_notification(TOKEN, NOW)
        method, path, body, _ = self.calls[0]
        self.assertEqual(method, 'PATCH')
        self.assertIn('notified_at=eq.2026-12-18T12%3A00%3A00.000000Z', path)
        self.assertEqual(body, {'notified_at': None})


if __name__ == '__main__':
    unittest.main()
