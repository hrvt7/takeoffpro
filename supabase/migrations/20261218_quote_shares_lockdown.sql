-- ── quote_shares lockdown ────────────────────────────────────────────────────
-- Biztonsági javítás (audit 2026-12-18):
--   1. `public_read_by_token` USING (true) → bárki az anon kulccsal az ÖSSZES
--      megosztást (ügyfél-, cégadat, token) ki tudta listázni.
--   2. `public_accept` oszlopkorlát nélkül → anon bármely pending sor
--      quote_data / company_data / user_id mezőjét átírhatta.
--   3. A portál a teljes belső quote_data-t kapta (óradíj, felár, nyers költségek).
--
-- Új modell:
--   - anon NEM fér hozzá a táblához közvetlenül (policy + grant visszavonva).
--   - Olvasás: get_quote_share(token)  — csak pontos, nem lejárt tokenre,
--     csak a kliensnek szánt mezők (quote_public + cég név/email/telefon).
--   - Elfogadás: accept_quote_share(token, name) — csak pending + nem lejárt,
--     csak status / accepted_at / accepted_by_name módosul.
--   - A tulajdonos (owner_all) szabálya változatlan.
--
-- Telepítési sorrend:
--   1) ez a migráció
--   2) scripts/backfill-quote-public.mjs  (quote_public kitöltése a meglévő sorokra)
--   3) frontend deploy (RPC-alapú portál + createQuoteShare tölti a quote_public-ot)
--   4) backfill script újrafuttatása (a 1–3 között létrehozott megosztásokra; idempotens)
-- A 1) és 3) között a régi portál nem tud betölteni (szándékos: inkább álljon,
-- mint szivárogjon) — ezt az ablakot érdemes perceken belül tartani.
--
-- Rollback: supabase/rollback/20261218_quote_shares_lockdown.down.sql

BEGIN;

-- ── 1. Nyilvános szabályok és anon jogok megvonása ───────────────────────────
DROP POLICY IF EXISTS "public_read_by_token" ON public.quote_shares;
DROP POLICY IF EXISTS "public_accept"        ON public.quote_shares;

REVOKE ALL ON TABLE public.quote_shares FROM anon;

-- ── 2. Új oszlopok ───────────────────────────────────────────────────────────
-- quote_public: a kliensnek szánt, megtisztított pillanatkép (buildPublicQuoteSnapshot)
ALTER TABLE public.quote_shares ADD COLUMN IF NOT EXISTS quote_public jsonb;
-- notified_at: a vállalkozói e-mail kiküldésének időpontja (duplikált küldés ellen)
ALTER TABLE public.quote_shares ADD COLUMN IF NOT EXISTS notified_at  timestamptz;

-- ── 3. Olvasás token alapján ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_quote_share(p_token text)
RETURNS TABLE (
  quote_public     jsonb,
  company_data     jsonb,
  status           text,
  expires_at       timestamptz,
  accepted_by_name text,
  accepted_at      timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.quote_public,
         jsonb_strip_nulls(jsonb_build_object(
           'name',  s.company_data ->> 'name',
           'email', s.company_data ->> 'email',
           'phone', s.company_data ->> 'phone'
         )),
         s.status,
         s.expires_at,
         s.accepted_by_name,
         s.accepted_at
    FROM public.quote_shares s
   WHERE p_token ~ '^[a-f0-9]{64}$'
     AND s.token = p_token
     AND s.status <> 'expired'
     AND (s.expires_at IS NULL OR s.expires_at > now())
   LIMIT 1;
$$;

-- ── 4. Elfogadás token alapján ───────────────────────────────────────────────
-- true  = most fogadtuk el
-- false = érvénytelen token / név, nem pending (pl. már elfogadva), vagy lejárt
CREATE OR REPLACE FUNCTION public.accept_quote_share(p_token text, p_name text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name  text;
  v_count integer;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[a-f0-9]{64}$' THEN
    RETURN false;
  END IF;

  -- Trim (minden whitespace, nem csak szóköz)
  v_name := regexp_replace(coalesce(p_name, ''), '^\s+|\s+$', '', 'g');

  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RETURN false;
  END IF;
  IF v_name ~ '[[:cntrl:]]' THEN
    RETURN false;
  END IF;

  UPDATE public.quote_shares
     SET status           = 'accepted',
         accepted_at      = now(),
         accepted_by_name = v_name
   WHERE token  = p_token
     AND status = 'pending'
     AND (expires_at IS NULL OR expires_at > now());

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

-- ── 5. Függvény-jogosultságok ────────────────────────────────────────────────
-- Alapból PUBLIC kap EXECUTE-ot; ezt szűkítjük a két API szerepre.
REVOKE ALL ON FUNCTION public.get_quote_share(text)          FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_quote_share(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_quote_share(text)          TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_quote_share(text, text) TO anon, authenticated;

COMMIT;
