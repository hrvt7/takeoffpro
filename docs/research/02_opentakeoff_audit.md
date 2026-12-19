# 2. lépés: OpenTakeoff audit

### 2.0 Licenc: mit szabad

**Mi a licenc?**
- A `LICENSE` AGPL-3.0; a `NOTICE` szerint „Copyright (C) 2026 Kentucky AI”.
- Az AGPL-re váltás a `fe1f246` commitban történt (PR #530, 2026-10-10). Előtte Apache-2.0 volt (a `apache-2.0-final` tag körül).
- Az új hozzájárulásokra CLA vonatkozik.

**Mit szabad?**
- Futtatni és tanulmányozni.
- Saját magunk számára módosítani.
- **Ha a módosított változatot hálózaton keresztül szolgáltatjuk, a teljes forrást ki kell adni AGPL alatt.** Ez egy zárt SaaS-nál (a TakeoffPróé ilyen) gyakorlatilag kizárja az átvételt.

**Clean-room szabály (a te utasításod szerint, szigorúbb, mint amit a licenc megkövetelne):**
- Egyetlen sort sem másolunk, az Apache-korszakbeli kódból sem.
- A `PDF_AUDIT_2026-12.md` 7. fejezetében javasolt „Apache-korszakbeli algoritmus portolása” ezzel **érvényét veszti**. A helyette járó út: **saját újraimplementálás a viselkedés leírásából**.
- Az alábbi leírások saját szavas összefoglalók; konstans-értékeket csak mint megfigyelt paramétert idézek.
- A saját implementáció paramétereit a saját benchmarkunkon kell behangolni, nem átvenni.

**Gyakorlati folyamat:**
- Aki az OpenTakeoff kódját olvasta, az specifikációt ír (ez a dokumentum ilyen).
- Az implementáció a specifikációból és a saját tesztekből készül, az OpenTakeoff forrás megnyitása nélkül.

### 2.0b Mi nyílt, és mi zárt

| Rész | Elérhető? | Honnan elemeztem |
|---|---|---|
| Backend (FastAPI), frontend (React), MCP szerver (`mcp/`), desktop shell (Tauri), e2e, evals | ✅ nyilvános repó, klónozva | Forráskód |
| `opentakeoff-mcp` npm-csomag | ✅ a repó `mcp/` mappája | Forráskód |
| **Plan Indexer** (fizetős lap-indexelő, trade takeoff) | ❌ zárt; a fizetős olvasó kódot szándékosan eltávolították (`scripts/paid_code_removed.txt`, `scripts/check_paid_code.py` ellenőrzi) | Csak a kliensoldali hívó kód (`plan_indexer_client.py`, `plan_reading.py`) és a dokumentáció |
| CV-modellek (ajtó, ablak, fal), LLM-funkciók | ❌ zárt, Kentucky AI felhőben futnak | Kliensoldali kód + `docs/PLAN_MODELS.md` |
| Team / collab kód | ❌ privát (`collab.team`) | Csak a dokumentáció |
| A te helyi telepítésed viselkedése | ❌ ebből a felhős sessionből nem érhető el (nincs csatolt gép) | A tesztben leírt tüneteket a kódból vezettem vissza (2.4) |

### 2.1 Architektúra

**Rétegek:**

| Réteg | Technológia | Méret / megjegyzés |
|---|---|---|
| `backend/` | FastAPI, Python 3.12 | ~242k sor; `main.py` egymagában 27,7k sor, 359 route |
| `frontend/` | React 19 + Vite, pdfjs-dist 4.10, three.js, turf, jsts, onnxruntime-web, ppu-paddle-ocr | ~180k sor; `TakeoffCanvas.jsx` 17,9k sor |
| `mcp/` | Node MCP szerver (`npx opentakeoff-mcp`) | Mellette Node „engine”-ek (`engine_cli.mjs`, `os_read_cli.mjs`), amelyek a frontend `lib/*` geometriáját importálják. Így a vászon és az agent ugyanazt a kódot futtatja. |
| `desktop/` | Tauri 2 shell | A backendet lokálisan, loopbacken indítja, a titkok az OS keychainben vannak |
| Tárolás | JSON-fájlok projektenként | Atomikus írás + `.bak`; SQLite segédsorokhoz; Postgres csak a hosted csapatmódhoz |

```mermaid
flowchart TD
  U[Feltöltés<br/>POST /projects/id/upload] --> S[(source/ PDF-ek<br/>sha256-dedup + project.json)]
  U --> PI{plan_index.schedule}
  PI -->|fizetős fiók| PIC[Plan Indexer<br/>Kentucky AI felhő]
  PI -->|ingyenes| OSR[os_reading.warm<br/>Node: pdf.js szövegréteg + index]
  OSR --> OSC[(os_read cache<br/>spans, lapszám, lépték-jelölt)]
  PIC --> SR[(scale_reads cache)]
  OSC --> PS[Lépték-JAVASLAT<br/>idézettel]
  SR --> PS
  PS --> CAL[Ember megerősíti / kalibrál<br/>scale_origin.confirmed]
  S --> TC[Böngésző vászon<br/>pdf.js getOperatorList]
  TC --> VG[Vektor-szegmens kinyerés]
  VG --> SW[Symbol Sweep worker]
  VG --> OC[One-click terület / raszter maszk / SAM]
  S --> SI[Backend PDFium kinyerő]
  SI --> AG[Agent eszközök<br/>symbol_sweep / propose_symbol_count]
  SW --> ANN[(annotations.json<br/>sheets / conditions / shapes)]
  OC --> ANN
  AG -->|pencil: reviewed=false| ANN
  ANN --> RV[Ember: Keep → ink]
  RV --> EST[Költségkönyv / árazás]
  EST --> EX[Export: bid sheet XLSX, könyvelés,<br/>marked set PDF, DXF, ajánlat DOCX/PDF]
```

**Fontos architekturális tanulság:**
- Két vektorkinyerő van: pdf.js a böngészőben, PDFium a backendben. Ezeknek egyezniük kell, ami eltérési (drift) kockázat.
- A TakeoffPróban **egy kinyerő** legyen (pdf.js), és ugyanaz a modul fusson worker-ben és Node-ban (bench). Ez már ma is így van a `bench:pdf`-nél.

### 2.2 Adatmodell

| Entitás | Lényeg | Tanulság a TakeoffPróra |
|---|---|---|
| **Project** | `project.json`: név, piac, határidő, státusz (intake → won), forrásfájlok sha256-tal, addenda-rekordok | A státusz-pipeline hasznos; a TakeoffPróban ma `projects` JSON blob |
| **Sheet** | `sheet_id` = `fájl#oldal`; `units_per_px` (láb/px); `scale_origin` {actor, confirmed, ts}; opcionális régiónkénti és tengelyenkénti kalibráció | **A lépték provenance-szel** (ki állította, megerősítette-e) a legértékesebb minta. Az agent által beállított lépték alapból megerősítetlen. |
| **Condition** | „Mit mérünk”: tag, szakág, `measure_kind`, szín, magasság-alapérték, buildup-sorok, hulladék %, paraméterek | Nálunk ennek a megfelelője a **szerelvény (assembly)**, ami gazdagabb BOM-oldalon. Hiányzik viszont a mérési típus (db/fm/m²). |
| **Shape** | `measure_role` (count / linear / floor_area / surface_area / deduct), `verts_norm` (oldal-relatív koordináta), lyukak, `computed` mennyiség, `origin` {method, actor, reviewed} | A `verts_norm` (oldalarányos koordináta) renderfelbontás-független; érdemes átvenni a koncepciót |
| **Pencil vs ink** | `origin.reviewed === false` → javaslat. Böngészőből nem hamisítható: a szerver birtokolja a jóváhagyási mezőket | A TakeoffPróban ma minden találat **előre elfogadott** (H3), és memóriát is tanít (DXF-audit). Ez a legfontosabb átveendő **elv**. |
| **Revision** | Mennyiségi diff condition-azonosító szerint; rajzszintű összevetés; slip-sheet carry-forward | Később (S8+) |
| **Rev-számláló** | Optimista konkurencia: a régi író nem tudja visszaállítani | Multi-userhez kell |

### 2.3 Kulcsalgoritmusok (saját szavas leírás)

#### a) Lépték-olvasás és kalibráció
1. A szövegrétegben ismert léptékmintákat keres: 11 építészeti és 17 mérnöki láb-hüvelyk alapú, valamint 9 metrikus `1:R`.
2. **Címmező-heurisztika:** a jobb alsó negyedben (x > 55%, y > 50%) talált érték nyer. Ha ott nincs, csak akkor fogadja el, ha az oldalon pontosan egy lépték szerepel; különben „multi” jelzést tesz rá.
3. **Nézetcím-kötés:** a léptékjelölést a fölötte lévő legközelebbi nézetcímhez köti. Az „ALAPRAJZ/PLAN” címek alatti jelölések többséget kapnak a „RÉSZLET/METSZET” alattiakkal szemben.
4. **Zajszűrés:** a „SLOPE”, „RAMP”, időpont és hasonló szavak melletti arányokat eldobja. A sor- vagy határtöréssel szétszedett törteket összerakja.
5. **A kimenet csak javaslat**, indoklással és idézettel. Beállítás módjai: címke, két pontos kalibráció, vagy a detektált érték. Ha a beállított lépték 2%-nál jobban eltér a detektálttól, figyelmeztet.

**HU/AT adaptáció:**
- Minták: `M 1:50`, `M=1:100`, `MÉRETARÁNY: 1:50`, `Maßstab 1:50`, `MST 1:50`.
- A magyar/osztrák címmező sokszor szintén jobb alul van, de a nézetcímek magyarul és németül szerepelnek (ALAPRAJZ, GRUNDRISS, SCHNITT, DETAIL).
- Metrikus belső egység: mm vagy m. **Ne** lábban tároljunk.

#### b) Symbol Sweep (vektoros szimbólumszámlálás)
1. **Szegmenskinyerés** a pdf.js operátorlistából, transzformációs veremmel (CTM, form XObject mátrix).
   - A görbéket 8 húrra bontja.
   - Szegmensenként rögzíti: vonalvastagság, tónus (luminancia), optional content réteg, csak-kitöltés / vágás jelző.
   - **Form XObject hash:** a CAD-blokkból exportált, többször „lepecsételt” szimbólumok azonos form-tartalmú XObjectek. A tartalom-hash szerinti csoportosítás **egzakt, geometria nélküli darabszámot** ad. Ez a legolcsóbb és legpontosabb lépés, ha a PDF CAD-ből jön.
2. **Ujjlenyomat a kijelölt mintából:**
   - Csak a kijelölésen teljesen belül eső szegmensek számítanak.
   - Kiszűri: a szövegdobozon belüli tintát; a kijelölésen túlnyúló egyeneseket (fal, raszter, cső), ha marad elég saját tinta; a halványabb toll-háttérrajzot.
   - A szegmenseket hossz-súlyozott súlyponthoz viszonyítva tárolja.
   - **Elutasítja a túl egyszerű mintát:** 3-nál kevesebb szegmens, vagy 3–5 szegmens zárt kör nélkül. Ez véd a „vonaldarab mindenhol illeszkedik” hibától.
3. **Jelöltgenerálás szavazással:**
   - A minta legritkább hosszú szegmenseit horgonynak választja (max 3).
   - A lap minden azonos hosszú szegmense szavaz egy középpontra 8 transzformáció alatt: 0/90/180/270°, tükrözve is.
   - Opcionálisan affin közelítés is van (nyújtás ≤1,5, nyírás ≤10°), de csak két független horgony egyetértésével.
   - Kemény plafon: 250k elhelyezés; túllépésnél `complete:false`, a kimaradó darabszám bejelentésével.
4. **Pontozás:** a transzformált minta szegmenseit végpont-tűréssel és vonaltest-fedéssel méri, így a darabolt vonal is számít. A pontszám a lefedett tintahossz aránya.
   - **≥0,92:** találat.
   - **0,75–0,92:** „visszatartva”, indokkal. Emberi döntés kell.
   - **<0,75:** nem az.
5. **Kapuk:**
   - Extra tinta a helyen belül (>30% → visszatartás), a variáns szimbólumok ellen.
   - Tollszín-tűrés.
   - Szövegdobozba eső hely → betű, nem szimbólum.
   - Hiányzó önálló minta-rész → más objektum.
   - Átfedés-elnyomás: fél lábnyom.
6. **Negatív példák:** a felhasználó kizáró téglalapokat adhat, amelyek típusa: „alak”, „átfutó vonal” vagy „felirat”. Az ezekre hasonlító helyeket elveti, és listázza, melyik negatív zárta ki.
7. **Lapok közötti méret:** nem keres méretet, hanem **kiszámolja** a két lap léptékének arányából. Ez megoldja a mi H2 hibánkat, ha van megerősített lépték.
8. Nagy lapon (20k+ szegmens) gyors út: 20×20 cellás tinta-szignatúra a befoglaló dobozban. Ez független a görbe-tesszellációtól. A tipikus villamos jelekre (dugalj, kör, telt korong) külön kezelést tartalmaz.

#### c) Szövegréteg-keresés
- Soronkénti, kis-nagybetű-független részstring-keresés, oldal-relatív dobozokkal.
- A szövegfutásokat nyomtatott sorokká csoportosítja (azonos alapvonal, kis rés).
- Projektszintű keresés index alapján, időkerettel és `partial` jelzéssel.
- Raszteres lapon az OCR-szavakat ráteszi a szövegrétegre.
- **Hasznos nálunk:**
  - áramkörjelölések keresése (pl. `F1.3`, `L2`, `1/3`), jelmagyarázat-címek, helyiségnevek;
  - a keresett szövegek közvetlen számlálása, pl. „2×” vagy „IP44” feliratok.

#### d) Jelmagyarázat-olvasás
- Ismétlődő, igazított oszlopokban párosítja a glif-komponenst a hozzá tartozó felirattal.
- Méretkorlátja a helyi szövegmagasság többszöröse. „LEGEND/JELMAGYARÁZAT/ZEICHENERKLÄRUNG” fejléc esetén lazább.
- Soronként osztályoz: szimbólum, csoport, vonaltípus, megjegyzés.
- Jelzi, hogy a sor **használható-e Sweep-mintának**. Ez a kulcs: **a jelmagyarázat automatikusan mintakészletet ad**, kézi kijelölés nélkül.

#### e) Terület- és hosszmérés
- **Egyetlen mennyiségfüggvény** szerepkörönként:
  - **db:** 1 db.
  - **fm:** vonalhossz + függőleges fel/le szakaszok.
  - **m²:** poligon a lyukakkal (valódi Boole-kivágás).
  - **fal-felület:** hossz × magasság, nyílászárók levonásával.
- **Villanyszerelőnek:**
  - a **hossz** a kábelnyomvonalhoz kell, plusz függőleges szakaszonként a dobozmagasság (pl. +0,3 m / +1,1 m / +2,2 m);
  - a **terület** a helyiségenkénti fajlagos becsléshez (pl. W/m² vagy dugalj/m²).

#### f) Raszter / ML
- **Raszteres PDF:** szövegsor-szám és képfedettség alapján detektálja.
- **Szimbólumszámlálás raszteren nincs az ingyenes ágban**; a Sweep vektor nélkül hibát ad.
- **Ingyenes:** böngészős PaddleOCR; SAM2 kattintásos helyiség-maszk, ha az ONNX modell konfigurálva van.
- **Fizetős (Kentucky AI):** ajtó-, ablak- és falmodell, Plan Indexer.

### 2.4 MCP-réteg

**Tényadatok:**
- **Csomag:** `opentakeoff-mcp` 1.0.2, stdio.
- **Felderítés:** `~/.opentakeoff/mcp.json`, pinned loopback TLS.
- **Tokenek:** `spl_` személyes token, plusz hívásonkénti 45 perces „turn token”.
- **Katalógus:** induláskor ~139 eszköz listázva, minden fázis megnyitásával ~249.
- **Fázisok:** `setup` → `measure` → `revise` → `handoff`.
  - Induláskor csak a setup nyitott.
  - A többit az agentnek kell megnyitnia az `open_tool_stage` hívással.
  - A kapuzás kikapcsolható: `OPENTAKEOFF_MCP_STAGED_TOOLS=0`.
- **Pencil-kötelezettség:** az agent írásai `reviewed=false` állapotúak. A Sweep két lépésben megy: `symbol_sweep`, majd `propose_symbol_count {handle}`. A visszatartott sorok csak név szerint kérve kerülnek be.

**Miért nem jutottak el a mérőeszközök a külső agenthez** (valószínűségi sorrend, kódolvasás alapján):
1. **Fázis-kapuzás.** A `symbol_sweep` és `propose_symbol_count` a „measure” fázisban van. Ha a kliens nem olvassa újra a listát `tools/list_changed` értesítésre (sok kliens nem teszi), a megnyitás után sem látja őket.
2. **Túl sok eszköz.** 139–249 eszköz meghaladja egyes kliensek limitjét, vagy tool-search mögé kerül.
3. **Bejelentkezés kell.** Egyes hívások Kentucky AI bejelentkezést követelnek (403 `kentucky_ai_sign_in`), ami ellentmond a README-nek.
4. **Frissítés után** újra kell kattintani a Connect gombot (connector-név vagy token változás).
5. **Futásfeltételek:** Node kell, és a Sweep csak vektoros lapon működik.
6. **85 s / 240 s hívásplafonok.**

**Az első sheet-info 30 s-os timeoutja:**
- A `sheet_info` öt backend-hívást fűz sorba, köztük a `read_printed_scale`-t.
- Ez hideg cache mellett a **teljes fájl** Node-olvasását indítja el, és egy fájl-szintű lockon várhat a feltöltéskor indult háttér-olvasásra.
- Az agent-executor loopback hívásának és az MCP kliens alap-timeoutjának is 30 s a kerete.
- A második hívás már gyorsítótárból jön. Hogy melyik 30 s-os korlát üt be először: **(bizonytalan)**.

**Tanulság a TakeoffPróra** (ha valaha MCP/agent felületet adunk):
- kevés, feladatra szabott eszköz (≤20);
- nincs rejtett fázis-kapuzás;
- hosszú műveletek aszinkron job-ként, poll-lal;
- a pencil/ink elvet viszont tartsuk meg.

### 2.5 Üzleti modell

| Elem | Ingyenes | Fizetős |
|---|---|---|
| Desktop app, kézi mérés, Sweep, lépték-javaslat, OCR, exportok | ✅ | |
| **Plan Indexer** (lapok automatikus indexelése, trade takeoff) | | 5¢ rajzoldal, 3¢ specifikációs oldal, **$2 minimum feltöltésenként** |
| Ajtó-, ablak-, falmodell (CV) | | ✅ (Kentucky AI felhőben) |
| LLM-funkciók (asszisztens, vision-olvasás) | | Kentucky AI fiókon keresztül |
| Cloud Backup, Team workspace | | ✅ (a csapatkód privát, `collab.team`) |

**A $2-os terhelés oka:**
- Ha a fiókon van kártya, a feltöltés **automatikusan** ütemezi a Plan Indexert.
- A minimum díj feltöltésenként érvényes, így egy 1 oldalas terv is $2.

**Modell:** nyílt mag + mérőszám-alapú felhős AI. A pénzt a felhős olvasás hozza, nem a licenc.

### 2.6 Erősségek, gyengeségek, magyar piaci illeszkedés

**Erősségek:**
- Determinisztikus, megmagyarázható geometria; minden küszöb nevesített és indokolt.
- Őszinte csonkítás-jelzés: `complete`, `dropped`, `partial`, „visszatartva”.
- Szerver által kikényszerített pencil/ink.
- Gondos kalibrációs modell, provenance-szel.
- Atomikus mentés és revíziószámláló.

**Gyengeségek:**
- Monolitok: 27,7k soros `main.py`, 17,9k soros vászon.
- Párhuzamos matcherek és két vektorkinyerő.
- Projektekre szabott heurisztikák.
- A backend Node-ot igényel.
- Hideg úton teljes-fájl olvasás.
- Az ingyenes ág nem tud raszteren szimbólumot számolni.

**Ami nem illik a HU/AT villanyszerelő piacra:**

| Akadály | Részlet |
|---|---|
| Nyelv | 17 locale, a német ~98%-os, **magyar nincs** |
| Mértékegység | Belső tárolás lábban; metrikus lépték csak nyomtatott jelölésként. Az MCP `set_scale` elutasíthatja a nem-US címkéket **(bizonytalan)**. |
| Pénznem / formátum | en_US formázás, nincs HUF, nincs 27% ÁFA-logika |
| Szakág | Általános építőipari (padló, gipszkarton, falak); **nincs áramkör-fogalom**, nincs villamos szerelvény-BOM |
| Számlázás | QBO/Sage/Procore export; **nincs NAV / Billingo / számlázz.hu** |
| Költség | A trade takeoff Plan Indexer-alapú, USD-ben, felhős AI-val |
| Licenc | AGPL miatt nem építhető be zárt SaaS-ba |
