# 4. lépés: Fejlesztési terv a magyar piacra

### 4.1 MVP-scope: miért fizet egy magyar villanyszerelő?

**A vevő:** 1–20 fős villanyszerelő KKV. Lakás, családi ház, kisebb iroda/üzlet. Heti 2–10 ajánlatkérés, PDF-ben vagy DWG-ben érkező tervvel.

**Fájdalom:**
- egy lakás-terv kézi felmérése 1–3 óra;
- az ajánlat Excelben vagy Wordben készül;
- a számla külön rendszerben.

**Fizetési küszöb:** ha egy átlagos lakásterv **≤15 perc** alatt eljut a tervtől az elküldhető, ügyfél által elfogadható ajánlatig, és az ajánlatból **egy kattintással** számla vagy díjbekérő lesz.

| MVP-elem | Miért kell | Állapot | Megjegyzés |
|---|---|---|---|
| Tervalapú takeoff (PDF vektoros + DXF/DWG) | Ez a termék | ⚠️ | 4.2 szerint |
| HU/DE jelmagyarázat → szimbólumminták | A minták kézi kijelölése a fő időrabló | ❌ | MVP-ben **félautomata**: a felhasználó bekeretezi a jelmagyarázatot, a sorokat a rendszer bontja |
| Áramkörönkénti csoportosítás | Szerelők áramkörben gondolkodnak; kábel és kismegszakító-darabszám ebből jön | ❌ | MVP: **kézi** hozzárendelés (lasszó → áramkör), plusz áramkör-címke szövegkeresés (`F1.3`, `1/3`). Automatikus javaslat később. |
| BOM és árazás | Már van | ✅ | Áramkör szerinti bontás az ajánlatban |
| Ajánlat PDF | Ezt látja a megrendelő | ⚠️ | Redesign: céges fejléc, tételes / összesített nézet, áramkör-összesítő |
| Ügyfélportál + elfogadás | Gyorsítja a döntést | ✅ | A quote_shares javítás élesítése előfeltétel |
| **Billingo** (és/vagy számlázz.hu) | Elfogadott ajánlatból díjbekérő vagy számla | ❌ | A NAV Online Számla adatszolgáltatást a számlázó végzi, ha ott állítják ki a számlát. Ezért a TakeoffPro **nem** implementál közvetlen NAV-integrációt. **(A Billingo API v3 részleteit ellenőrizni kell.)** |
| Előfizetés (Stripe vagy Barion) | Bevétel | ❌ | Barion a HU kártyás piacon gyakori; döntés kell |
| Normatív ellenőrzés (MSZ HD 60364) | Bizalom, hibamegelőzés | ❌ | **Nem MVP.** Később szabályalapú figyelmeztetések (pl. áramkörönkénti terhelés, RCD-lefedettség). A konkrét követelményeket szakemberrel kell validálni, a szabványt nem idézem fejből. |

**Kívül az MVP-n:** ML-alapú raszteres felismerés, multi-user, revízió-összevetés, MCP/agent felület, automatikus áramkörjavaslat, normatív ellenőrzés.

### 4.2 Saját szimbólumfelismerő: architektúra

```mermaid
flowchart LR
  P[PDF / DXF] --> K{Vektoros?}
  K -->|DXF| D[INSERT-bejárás<br/>dinamikus blokk, MINSERT,<br/>beágyazás]
  K -->|vektoros PDF| X[pdf.js operátorlista<br/>→ szegmensek + form XObject hash]
  K -->|raszter| R[NCC tartalék<br/>később: detektor]
  X --> H[1. Hash-csoportok<br/>egzakt darabszám]
  X --> F[2. Ujjlenyomat-szavazás<br/>8 transzformáció, léptékarány]
  L[Jelmagyarázat-sorok<br/>HU/DE] --> F
  D --> J
  H --> J[Javaslatok<br/>pencil: proposed]
  F --> J
  R --> J
  J --> UI[Átnézés: elfogad / elvet /<br/>visszatartott kérdések]
  UI --> I[(Megerősített markerek<br/>ink: confirmed)]
  I --> M[Memória + minta-könyvtár<br/>csak megerősítettből]
  I --> GT[Ground truth export<br/>→ benchmark, később ML-tanítóadat]
```

**Elvek (saját specifikáció):**
1. **Egy kinyerő, két futtatókörnyezet.** Ugyanaz a pdf.js-alapú modul fut a workerben és a `bench:pdf`-ben, így nincs drift.
2. **A hash az első.** CAD-exportban a blokk-példányok közös form XObjecteket kapnak, így megszámolhatók geometria nélkül. Hogy a magyar tervezőirodák exportjainak hány százaléka ilyen, azt valódi terveken kell mérni **(bizonytalan)**.
3. **Ujjlenyomat-szavazás:**
   - ritka hosszú szegmensek mint horgonyok;
   - 0/90/180/270° és tükrözés;
   - pontozás a lefedett tintahossz arányával;
   - **három sáv:** találat / visszatartva / nem.
   - **A küszöböket a saját benchmarkon hangoljuk**, nem átvesszük.
4. **Méret:** ha mindkét lapnak van megerősített léptéke, az arány számolható. Ha nincs, kis méretlétra (pl. ±15%).
5. **Szigorú pencil/ink.**
   - Automatikus találat → `status: 'proposed'`.
   - A darabszámba és a memóriába csak `confirmed` kerül.
   - Az új mezőket a `createMarker` **és** a `normalizeMarker` is kapja meg (CLAUDE.md csapda).
6. **ML csak az adat után.**
   - A megerősített markerek (bbox + osztály + terv) automatikusan tanítóadatot adnak.
   - Kb. 2–5k címkézett példánytól érdemes YOLOX-ot (Apache-2.0) vagy hasonlót tanítani raszteres tervekre, ONNX-ben futtatva.
   - **Ultralytics (AGPL) kizárva.**

### 4.3 Ütemterv (2 hetes sprintek, egy fő + AI)

**Mire épül a becslés, és mire nem.** A brief kéri a ráfordítást, ezért becslés kell, de ez nem mért adat.
- Alap: a session-ben elvégzett, hasonló méretű munkák (pl. a quote_shares javítás 4 commitja tesztekkel ~1 nap; a `bench:pdf` ~0,5 nap) és az érintett kód mérete.
- Nem ismert: a valódi tervek minősége, a Billingo API viselkedése, a te elérhetőséged a jóváhagyásokhoz.
- Ezért ±30%-os sávval kell kezelni, és az S1 végén a fixture-ökön mért eredmények alapján újra kell tervezni.

**Előfeltétel (S0, a te oldaladon):**
- 5–10 valódi terv: lakás, családi ház, iroda; HU és AT; PDF és DXF.
- Kézi darabszámok kategóriánként.
- Supabase-hozzáférés a portál-migrációhoz.

| Sprint | Cél | Fő feladatok | Ráfordítás | Kimenet / mérőszám |
|---|---|---|---|---|
| **S1** | Mérhetőség + gyorsjavítások | Fixture-ök + `ground_truth.json`; dev „export GT” gomb; H3, H4, H5, H6, B1, B3 javítás; H1 (constructPath) javítás; portál-migráció élesítése | 9–10 nap | `bench:pdf` valódi terveken: kiinduló precision/recall kategóriánként |
| **S2** | DXF-motor újraírás | Közös parser-mag, BLOCK_RECORD, dinamikus `*U` blokkok, beágyazás, MINSERT, OCS, paper space kizárás; `bench:dxf`; memória-mérgezés javítás | 9–10 nap | DXF darabszám ≥99% a fixture-ökön |
| **S3** | Vektoros PDF-felismerő v1 | Szegmenskinyerő; form XObject hash-csoportok; ujjlenyomat + szavazás; 3 sávos pontozás; javaslat/jóváhagyás UI billentyűkkel | 10 nap | ≥95% recall, ≥95% precision átnézés előtt; átnézés után ≥98% |
| **S4** | Lépték + mérés | Lépték-javaslat a szövegrétegből (HU/DE minták, címmező-heurisztika); megerősítés; léptékarányos sweep a lapok között; terület (poligon, lyuk); függőleges szakaszok a hosszhoz | 9 nap | A lépték-javaslat a fixture-ök ≥80%-án helyes |
| **S5** | Jelmagyarázat + áramkörök | Félautomata HU/DE jelmagyarázat-bontás → mintakészlet → egy kattintásos keresés minden mintára, minden oldalon; áramkör-modell (`circuitId` a markeren); lasszós hozzárendelés; áramkör-címke szövegkeresés; áramkörönkénti BOM | 10 nap | Lakásterv ≤15 perc alatt kész felmérés (stopperrel mérve, 3 terven) |
| **S6** | Ajánlat + számlázás | Ajánlat PDF redesign (áramkör-összesítő); Billingo-integráció (elfogadott ajánlat → díjbekérő, API-kulcs a beállításokban, szerveroldali hívás); hibakezelés | 9–10 nap | Elfogadás → díjbekérő Billingo-ban, NAV-adatszolgáltatás a Billingón keresztül |
| **S7** | Indulásra kész | Előfizetés (Stripe vagy Barion döntés szerint); onboarding (minta-terv, első ajánlat); német UI-szövegek (i18n réteg); `hourlyRate \|\| 9000` és társai javítása | 9–10 nap | Fizetős béta 5–10 felhasználóval |
| **S8** | Raszter / ML pilot | OCR (Tesseract `hun`/`deu`) szkennelt tervek szövegrétegéhez; megerősített markerekből tanítóadat-export; YOLOX próba-tanítás, ha van ≥2k példány | 10 nap | Go/no-go döntés az ML-ről, mért recall alapján |
| S9+ | P2 | Multi-user és szerepkörök, revízió-összevetés, automatikus áramkörjavaslat, normatív figyelmeztetések, agent API | – | – |

**Összesen S1–S7 (MVP): ~65–70 fejlesztőnap, ~14 hét.** S8 opcionális.

**Kockázatok:**
- Fixture nélkül S1–S3 nem mérhető, így a becslés sem tartható.
- A HU tervezőirodák PDF-exportjainak minősége ismeretlen: mennyi a vektoros, és mennyi tartalmaz form XObjectet.
- Billingo API: díjbekérő/számla végpontok, sandbox elérhetősége **(ellenőrizendő)**.
- Egyetlen fejlesztővel a becslés ±30%.

### 4.4 Árazás és bevételi modell a magyar KKV-piacra

**Ellenőrzött piaci árpontok** (2026-12-19-i keresés; harmadik féltől származó adatoknál a hivatalos oldalt kell még megnézni):

| Termék | Ár | Forrás / megbízhatóság |
|---|---|---|
| TERC V.I.P. SILVER365 (építőipari költségvetés, asztali) | 175 000 Ft + áfa / év | terc.hu árlista, 2026.01.05-től; a termékoldalakon ellentmondó régebbi árak is vannak |
| TERC V.I.P. GOLD365 | 239 900 Ft + áfa / év | ugyanott |
| TERC-ETALON (online) | 119 900 Ft + áfa / évtől; 21 900 Ft + áfa / hét | harmadik fél (ajanlatra.hu), nem hivatalos |
| ÁrazóSzoftver (általános árazó) | 199 990 Ft + áfa egyszeri | arazoszoftver.hu |
| CégemOne (ügyviteli rendszer ajánlattal, számlával) | 9 990 Ft / hó / cég | cegemone.hu |
| Naturasoft ajánlat + számlázó | 16 900 Ft / év | naturasoft.hu |
| Billingo API kiegészítő | 2 390 – 14 990 Ft + áfa / hó, bizonylatszám szerint | több harmadik fél egyezően; a hivatalos oldal a találatok közt elavult |
| Számlázz.hu Számla Agent | 2 690 / 9 990 / 14 990 Ft + áfa / hó sávonként | szamlazz.hu hivatalos oldal |

**Mit nem tudtam ellenőrizni:**
- Villanyszerelő-specifikus magyar felmérő/kalkulátor SaaS nyilvános árát nem találtam.
- Hogy a célcsoport mennyit fizetne: ehhez interjú vagy fizetős béta kell, keresésből nem derül ki.

**Javasolt modell (hipotézis, a bétán validálandó):**

| Csomag | Tartalom | Ár-horgony |
|---|---|---|
| Ingyenes próba | 14 nap vagy 2 projekt, teljes funkció | – |
| Alap (1 felhasználó) | Korlátlan projekt, PDF/DXF felmérés, ajánlat PDF, portál | A TERC-ETALON online éves ára (~10 000 Ft/hó) és a CégemOne havidíja (9 990 Ft) közé pozicionálva |
| Pro (1–3 felhasználó) | + Billingo/számlázz.hu integráció, áramkörös bontás, saját katalógus-import | Az Alap kb. 2×-ese; indoklás: a számlázási integráció a fő időmegtakarítás |
| DWG-konverzió | CloudConvert önköltség továbbhárítva, kerettel | A konverzió darabonkénti költsége miatt nem korlátlan |

**Bevételi logika:**
- Havi és éves előfizetés (az éves 2 hónap kedvezménnyel), HUF-ban, áfás számlával. A saját számláinkat is Billingón/számlázz.hu-n keresztül kell kiállítani.
- **Nem** a Plan Indexer-féle oldalankénti díj: a magyar KKV kiszámítható havidíjat vár, és a TERC is így árazza.
- Fizetési szolgáltató: Stripe vagy Barion. Ez a te döntésed (lásd README).

**Mérőszám a validáláshoz:** 5–10 fizetős béta-ügyfél, 3 hónap után megtartás és heti aktív ajánlatszám.

### 4.5 Ami nem kell (az OpenTakeoff tudja, nálunk felesleges)

| OpenTakeoff funkció | Miért nem kell nálunk |
|---|---|
| Gipszkarton-, padló-, falfelület-csomagok (drywall suite, flooring) | Más szakág; a villanyszerelőnek terület csak fajlagos becsléshez kell |
| Ajtó-, ablak-, falfelismerő CV-modellek | A villamos számláláshoz nem szükségesek |
| 250 eszközös MCP-felület, fázis-kapuzás | MVP-ben nincs külső agent; ha később lesz, ≤20 célzott eszköz |
| Tauri desktop app, offline lokális backend | A TakeoffPro böngészős SaaS; a célcsoport nem akar telepíteni |
| QBO / Sage / Procore könyvelési export | Magyarországon nem használt; helyette Billingo / számlázz.hu |
| Bid sheet XLSX-kitöltés cellatérképpel | Az amerikai alvállalkozói (GC) ajánlati folyamathoz kell; nálunk az ajánlat PDF + portál a csatorna |
| 17 nyelv | HU + DE elég |
| Lábban tárolt belső egység, amerikai léptékcímkék | Metrikus piac |
| Két párhuzamos vektorkinyerő (pdf.js + PDFium) | Drift-kockázat; nálunk egy kinyerő fut workerben és Node-ban |
| Slip-sheet / addendum-kezelés | Később hasznos lehet (P2), MVP-ben nem |

## 5. Nyitott kérdések és bizonytalanságok

| Téma | Állapot |
|---|---|
| Az OpenTakeoff DXF-importja | Exportot láttam, importot nem **(bizonytalan)** |
| Melyik 30 s-os korlát üt be először az OpenTakeoff `sheet_info`-nál | Kódból nem dönthető el; a helyi appon kellene mérni |
| Az OpenTakeoff `set_scale` elutasítja-e a metrikus címkéket az MCP-úton | Kódolvasás alapján valószínű, nem futtattam |
| Csillagszámok | Közelítő (oldal-összefoglalóból, az API tiltva volt) |
| Billingo API díjbekérő/számla végpontjai, sandbox | Nem ellenőriztem, az S6 előtt kell |
| MSZ HD 60364 konkrét szabályai | Szakember validálja, fejből nem idézem |
| Fizetési hajlandóság | Interjú / béta nélkül nem ellenőrizhető |
| A `hourlyRate \|\| 9000` minta élő hiba-e | Nem ellenőriztem, hogy 0 megadható-e a UI-on |
