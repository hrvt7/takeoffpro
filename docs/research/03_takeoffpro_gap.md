# 3. lépés: TakeoffPro audit és összevetés

### 3.0 Korrekciók a kiinduló feltevésekhez (kódból ellenőrizve)

| Feltevés | Valóság |
|---|---|
| "TakeoffPro: Next.js + Supabase + Vercel" | **Vite 4 + React 18 SPA**, hash-routing, Python serverless (`api/*.py`). Nincs Next.js. |
| "~85% kész" | A takeoff → ajánlat mag működik. **Hiányzik:** terület, PDF-lépték, áramkörök, NAV/Billingo, i18n, multi-user, Stripe (csak csonk). A százalékot nem tudom ellenőrizni, mert nincs rögzített célhatókör, amihez mérni lehetne. |
| CLAUDE.md: "75+ E2E spec" | **34** Playwright spec; 71 Vitest fájl. |
| CLAUDE.md: `DxfBlockOverlay.jsx` él | Az importja ki van kommentezve (`TakeoffWorkspace.jsx:67-68`), a fájlt semmi nem importálja. |
| CLAUDE.md: "Client portal frontend hiányzik" | A portál létezik (`src/pages/QuotePortal.jsx`). |
| README: Stripe endpointok | Ilyen endpoint nincs a repóban. |

### 3.1 Funkció-összevetés

Prioritás: **P0** = a fizetőképes MVP-hez kell. **P1** = erős differenciátor. **P2** = később.

| Funkció | OpenTakeoff | TakeoffPro | Rés | Prioritás |
|---|---|---|---|---|
| PDF betöltés, render | ✅ csempés, worker-pool | ✅ pdf.js 5, 300 DPI-s teljes oldal | Nagy lapon (A1/A0) memória (H7) | P1 |
| Lépték olvasása a címmezőből | ✅ javaslat idézettel | ❌ (csak kézi kalibráció; DXF-nél `$INSUNITS`) | Teljes | **P0** |
| Kalibráció provenance-szel | ✅ ki/mikor/megerősítve | ⚠️ kézi, provenance nélkül | Közepes | P1 |
| Vektoros szimbólumszámlálás | ✅ Sweep, 8 transzformáció, visszatartás, negatívok | ⚠️ raszteres NCC, 1 méret, 6 orientáció, előre elfogadva (H1–H10) | **Nagy** | **P0** |
| Form XObject / blokk-hash számlálás | ✅ | ❌ PDF-nél; ✅ DXF-nél (INSERT) | Közepes | **P0** |
| Javaslat → jóváhagyás (pencil/ink) | ✅ szerveren kikényszerítve | ❌ minden találat elfogadott; az auto_high a memóriát is tanítja | Nagy | **P0** |
| Jelmagyarázat-olvasás | ✅ (EN) | ❌ | Teljes; HU/DE kell | P1 |
| Szövegkeresés a terven | ✅ | ❌ | Teljes | P1 |
| Hosszmérés | ✅ + függőleges szakaszok | ✅ mérőeszköz | Függőleges szakaszok hiányoznak | P1 |
| Területmérés | ✅ lyukakkal | ❌ | Teljes | P1 |
| Kábelbecslés | ❌ (csak kézi vonal) | ✅ 3-szintű (MST) | **TakeoffPro előny** | – |
| Áramkör-csoportosítás | ❌ | ❌ (`clusterIntoCircuits` csak tesztben) | Teljes, mindkettőnél | **P0** |
| DXF import, blokkszámlálás | ❓ importot nem láttam **(bizonytalan)**; DXF export van | ✅ (újraírás tervezve, fixture-re vár) | TakeoffPro előny | P0 (újraírás) |
| DWG | ❌ | ✅ CloudConvert | TakeoffPro előny | – |
| Raszter / szkennelt terv | ⚠️ OCR + terület; szimbólum csak fizetős modellel | ⚠️ NCC raszteren is fut | Mindkettő gyenge | P2 |
| Szerelvény/BOM katalógus | ⚠️ általános költségkönyv | ✅ 139 munkatétel, 101 szerelvény, 164 anyag (HU) | **TakeoffPro előny** | – |
| Árazás, árrés, ÁFA | ✅ USD | ✅ HUF, 27% ÁFA, manuális mód | TakeoffPro előny | – |
| Ajánlat PDF | ✅ DOCX/PDF | ⚠️ html2canvas+jsPDF | Minőség (redesign) | **P0** |
| Ügyfélportál / elfogadás | ❌ | ✅ (biztonsági javítás lokálisan kész) | TakeoffPro előny | – |
| HU számlázás (Billingo / számlázz.hu, NAV) | ❌ | ❌ | Teljes | **P0** (Billingo) |
| Nyelv | 17 locale, nincs HU | csak HU, nincs i18n | DE kell az AT piachoz | P1 (DE) |
| Multi-user, szerepkörök | ✅ (fizetős Team) | ❌ | Teljes | P2 |
| Revízió-összevetés | ✅ | ❌ | Teljes | P2 |
| Agent / MCP felület | ✅ (kiforratlan) | ❌ | Nem MVP | P2 |
| Előfizetés, fizetés | ✅ (Kentucky AI) | ❌ (Stripe csonk) | Teljes | **P0** (indulás előtt) |
| Tesztlefedés | ~7,3k pytest, 191 e2e, 1 workflow-bench | ~1560 Vitest, 34 e2e, `bench:pdf` | Pontossági benchmark mindkettőnél gyenge | P0 (fixture-ök) |

### 3.2 Miért megbízhatatlan ma a szimbólumfelismerés, és hogyan javítható

**A gyökérok:**
- A PDF-ág **raszteres** template matchinget (NCC) használ: 300 DPI-s render, szürke és telítettség csatorna, 6 orientáció, egyetlen méret.
- Pedig a villamos tervek 90%+-a CAD-ből exportált **vektoros** PDF, amelyben a szimbólum geometriája és sokszor blokk-identitása (form XObject) is benne van.
- A raszterizálás eldobja a legpontosabb információt, majd statisztikai hasonlósággal próbálja visszanyerni.

**A konkrét hibák** (részletesen: `PDF_AUDIT_2026-12.md`):

| # | Hiba | Hatás |
|---|---|---|
| H1 | A jelöltrégió-lépés halott a pdf.js 5 `constructPath` formátuma miatt | Mindig teljes oldalas keresés; lassú, szövegkizárás nélkül |
| H2 | Egyetlen méretarány | Más léptékű lapon kimarad |
| H3 | Minden találat előre elfogadott | A hamis pozitív bekerül a darabszámba |
| H4 | Marker-eltolás (3,4–3,9 pt) | Rossz helyen látszik |
| H5 | Szerelvény nélkül néma 0 db | A felhasználó 40 jelet lát, a lista 0 |
| H6 | Ismételt keresés duplán számol | Kétszeres darabszám |
| H7 | A1/A0 memória (~280 MB RGBA) | Tab-összeomlás |
| H8 | A szürke minta nem vágódik | Falat vagy szöveget is illeszt |
| H9 | NMS a vágatlan méretből | Szomszédos valódi jel kiesik |
| H10 | Csak az aktuális oldal; tükrözés és 180/270° hiányzik | Többoldalas tervnél kézi ismétlés |
| B1 | A mentett mintát semmi nem használja újra (a gomb `{false && …}`) | Minden projekt nulláról indul |
| (DXF) | Az `acceptAllHighConf` és a mentéskori tanítás a nem megerősített találatokat is „confirmed”-ként tanítja a memóriába | Memória-mérgezés, önerősítő hiba |

**Mérés (`npm run bench:pdf`, szintetikus vektoros PDF-eken):**
- Ideális esetben 100% / 100%.
- Ha a dugaljak fele 1,25× méretű, a recall a 0,50-es küszöbön **50%**.
- Ha a küszöb 0,30-ra csökken, a recall 94%, de a valódi terveken várhatóan nő a hamis pozitívok száma.
- Valódi tervekkel **még nem mértünk**: hiányzik a `tests/fixtures/real/` tartalma.

**A javítás útja** (clean-room, saját implementáció; részletek: `04_fejlesztesi_terv.md`, 4.2):
1. **Mérhetőség:** valódi tervek + `ground_truth.json`, valamint egy „markerek exportja ground truth-ként” dev-gomb. Enélkül minden további lépés vakrepülés.
2. **Gyorsjavítások a meglévő motoron:** H3, H4, H5, H6, B1, B3. Kicsi kockázat, azonnali bizalomnövekedés.
3. **Vektoros út elsődlegesen:**
   - form XObject hash-számlálás (egzakt);
   - vektoros ujjlenyomat-szavazás 8 transzformációval;
   - visszatartás-sáv.
   - Az NCC csak tartalék raszteres lapra.
4. **Javaslat → jóváhagyás:**
   - minden automatikus találat „javaslat” állapotban indul;
   - a memóriát csak emberi megerősítés tanítja;
   - billentyűs átnézés (J/K/Enter/Del).
5. **Lépték-alapú méretarány** a lapok között (megoldja a H2-t), és jelmagyarázatból automatikus mintakészlet.
