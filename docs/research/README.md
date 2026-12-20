# TakeoffPro kutatás és audit: vezetői összefoglaló (2026-12-19)

> Csak elemzés és terv, termékkód nem változott. Az OpenTakeoff kódjából semmi nem került át (clean-room). Fizetős szolgáltatást nem indítottam.

| Fájl | Tartalom |
|---|---|
| [`01_eszkozok.md`](01_eszkozok.md) | 35 ellenőrzött repó (licenc, utolsó commit, kipróbálás) |
| [`02_opentakeoff_audit.md`](02_opentakeoff_audit.md) | Licenc, architektúra (Mermaid), adatmodell, algoritmusok, MCP, üzleti modell |
| [`03_takeoffpro_gap.md`](03_takeoffpro_gap.md) | Funkció-összevetés, miért megbízhatatlan a szimbólumfelismerés |
| [`04_fejlesztesi_terv.md`](04_fejlesztesi_terv.md) | MVP, saját felismerő, sprintek, árazás, ami nem kell |

## Lényeg

**Pontosítás:** a TakeoffPro **Vite + React SPA** Supabase-szel és Python serverless függvényekkel, nem Next.js.

**OpenTakeoff:**
- **AGPL-3.0** 2026-10-10 óta. Tanulmányozható, de zárt SaaS-ba nem vehető át.
- A Plan Indexer és a CV-modellek zártak (felhőben futnak).
- Ezt érdemes megtanulni tőle:
  - **vektoros**, szavazásos szimbólumszámlálás „visszatartva” sávval;
  - CAD-blokkok pontos számlálása a PDF belső szerkezetéből;
  - lépték-javaslat a címmezőből, forrásmegjelöléssel;
  - szigorú **javaslat → emberi jóváhagyás** (pencil/ink).

**A teszted hibáinak oka (kódból visszavezetve):**
- **Mérőeszközök nem látszottak:** az MCP „measure” fázisa induláskor zárva van, és sok kliens nem olvassa újra az eszközlistát.
- **30 mp-es időtúllépés:** az első kérés a teljes PDF hideg beolvasására vár, és ez nem fér bele a 30 mp-es alapkorlátba.
- **$2 díj:** ha van kártya a fiókon, a feltöltés automatikusan elindítja a fizetős Plan Indexert.

**TakeoffPro:**
- **Erős:** HU villamos katalógus és BOM, kábelbecslés, DWG, árazás, ügyfélportál.
- **Megbízhatatlan a PDF-szimbólumfelismerés.**
  - Ok: a vektoros tervet képpé rendereli, és képhasonlítással keres, egy méretben, minden találatot előre elfogadva.
  - Ehhez jön 10 dokumentált hiba (`PDF_AUDIT_2026-12.md`).
  - Valódi terveken még nem mért.
- **Hiányzik:** lépték-olvasás, terület, áramkörök, Billingo/számlázz.hu, német felület, előfizetés.

**Terv:** 7 kéthetes sprint az MVP-ig, kb. 65–70 fejlesztőnap (egy fő + AI, ±30%).
- **Cél:** egy lakásterv legfeljebb 15 perc alatt eljusson elfogadható ajánlatig.
- Az ajánlatból egy kattintással díjbekérő vagy számla legyen.
- A NAV-adatszolgáltatást a számlázó végzi, közvetlen NAV-integráció nem kell.

## A 3 legfontosabb döntési pont

1. **Mérési alap valódi tervekkel (az S1 előfeltétele).**
   - Kell 5–10 valódi HU/AT terv (PDF és DXF) kézi darabszámokkal.
   - Enélkül a felismerő javítása nem mérhető, és a sprintbecslés sem tartható.
   - Döntés: ki adja a terveket, és mikorra?
2. **Felismerési stratégia: vektor először, ML később, szigorú jóváhagyással.**
   - A raszteres képhasonlítás csak tartalék marad.
   - Minden automatikus találat javaslat; a darabszámba és a tanuló memóriába csak emberi megerősítés kerül.
   - Ez megváltoztatja a mostani „minden találat elfogadva” viselkedést.
   - Döntés: elfogadod-e ezt a UX-változást?
3. **Monetizáció és számlázás.**
   - Javaslat: havi/éves HUF-előfizetés, nem oldalankénti díj. Ár-horgonyok: TERC-ETALON online ~120 e Ft/év, TERC V.I.P. 175–240 e Ft/év, CégemOne 9 990 Ft/hó.
   - Ezek az árak még hipotézisek, a fizetős bétán kell validálni őket.
   - Döntés: Billingo vagy számlázz.hu legyen az első integráció, és Stripe vagy Barion a fizetéshez?

## Döntések és állapot (2026-12-20)

| Kérdés | Döntés | Ki döntött | Megjegyzés |
|---|---|---|---|
| Első számlázó-integráció | **Billingo** | Te | S6-ban; a számlázz.hu később, ugyanarra az absztrakcióra |
| Automatikus találat = javaslat | **Igen**, az S3-ban, az átnéző felülettel együtt | Én (a „legjobb megoldás” felhatalmazás alapján) | Addig nem kapcsolom át az alapértelmezést: átnéző felület nélkül csak lassítana |
| Fizetési szolgáltató | **Stripe** | Én | Ok: a kódban már van előfizetés-tábla és Stripe-csonk. S7-ig költség nélkül megfordítható |
| Pull request a main felé | **Még nem** | Én | A main-be merge élesre deployol, és az új portálkód olyan adatbázis-függvényeket hív, amelyek csak a migráció után léteznek. Előbb migráció, utána merge |
| `quote_shares` migráció élesben | **Rád vár** | – | A TakeoffPro Supabase-projektje nem látszik a csatolt fiókban |
| Valódi tervek a méréshez | **Rád vár** | – | Könnyítés: a `?gt=1` kapcsolóval az appból exportálható a `ground_truth.json` |
| DXF-motor újraírása | **Tesztfájlokra vár** | – | Mérési alap nélkül nem bizonyítható a pontosság |

**Az S1-ből elkészült (lokális commitok):**
- A marker a szimbólum közepére kerül (H4): az átlagos eltolás 3,4–3,9 pt-ról 1,7–2,6 pt-ra csökkent a szintetikus mérésen.
- Az ismételt keresés nem számol duplán (H6).
- Gépelés közben nem vált eszközt a néző (B3).
- Fejlesztői „GT export” gomb a mérési alaphoz.
- A repó egyetlen lint errorja megszűnt (`TakeoffRow.jsx`).
- A 0 Ft-os óradíj már nem válik csendben 9000 Ft-tá (`numberOr`).

**Az S1-ből még hátravan:** H1 (jelöltrégiók a pdf.js 5 formátumával), H5 (néma 0 darab), B1 (mentett minták újrahasználata).
