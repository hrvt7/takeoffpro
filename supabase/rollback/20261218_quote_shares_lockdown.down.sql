-- ── ROLLBACK: 20261218_quote_shares_lockdown ────────────────────────────────
-- FIGYELEM: ez VISSZAÁLLÍTJA a sérülékeny állapotot (anon mindent olvas és
-- bármely pending sort átírhat). Csak vészhelyzetben, és csak a frontend
-- visszaállításával együtt futtasd (a régi portál közvetlen table-hozzáférést vár).
--
-- Az új oszlopokat (quote_public, notified_at) szándékosan NEM dobjuk el:
-- adatvesztés nélkül marad visszaállítható, a régi kód figyelmen kívül hagyja őket.
-- Ha mégis el kell dobni, a fájl végén lévő két sort kell kikommentezni.

BEGIN;

DROP FUNCTION IF EXISTS public.accept_quote_share(text, text);
DROP FUNCTION IF EXISTS public.get_quote_share(text);

-- Supabase alapértelmezett anon grant visszaadása
GRANT ALL ON TABLE public.quote_shares TO anon;

CREATE POLICY "public_read_by_token" ON public.quote_shares
  FOR SELECT
  TO anon
  USING (true);

CREATE POLICY "public_accept" ON public.quote_shares
  FOR UPDATE
  TO anon
  USING  (status = 'pending')
  WITH CHECK (status = 'accepted');

-- ALTER TABLE public.quote_shares DROP COLUMN IF EXISTS notified_at;
-- ALTER TABLE public.quote_shares DROP COLUMN IF EXISTS quote_public;

COMMIT;
