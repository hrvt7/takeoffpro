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
