# PDF-felismerés, kijelölés, áramkörök — audit és MVP-terv

Dátum: 2026-12-19 · Ág: `claude/takeoffpro-system-audit-FAXjb` · Csak olvasás + mérőscript; termékkódhoz nem nyúltam.

**Röviden**

- Az éles PDF-ágon **nincs automatikus felismerés**. A darabszám a kézzel lerakott markerekből és a „Keresés” (Auto szimbólum) eszközzel elfogadott találatokból jön. A GPT-4o-s és a vektoros szerverág ki van kapcsolva; a hívó kód halott.
- A „nem jegyezte meg” panasz **igaz, és oka van**: a kijelölt mintát elmentjük, de semmi nem olvassa vissza. Az egyetlen olvasó gombja `{false && …}`-val le van tiltva.
- Az „akadozott” panasz is **igaz**: a mostani kód 2–3-szor rendereli 300 DPI-n a teljes oldalt, az oldalképet másolja (nem adja át) a workernek, és nincs megszakítás. Ráadásul egy gépelési hiba közben eszközt vált.
- A `pdfVectorAnalysis` vektoros „jelöltrégió” lépése a pdf.js 5.5 alatt **nem működik** (régi operátor-formátumot vár). Így minden keresés teljes oldalas. Ezt kódolvasással és méréssel is megerősítettem.
- A javasolt vektor-első irányt **támogatom**, néhány módosítással (5. fejezet). A legnagyobb kockázat a kattintásra történő szimbólum-elkülönítés (snap), nem az egyezés-keresés.
- A valódi tervek mappája (`tests/fixtures/real/`) üres. Elkészült a `npm run bench:pdf`, és **valódi tervek nélkül pontossági számot nem adok**. Csak szintetikus kontrollméréseket végeztem, ezeket a 1.4 pont jelöli.

---

## 1. A mostani folyamat és hibamódjai

### 1.1 Melyik ág fut mikor

```
Feltöltés → terv mentése (meta: localStorage, fájl: IndexedDB + Supabase Storage)
  → TakeoffWorkspace.handleFile, ext === 'pdf'  (TakeoffWorkspace.jsx:327-339)
      NINCS felismerés: parsedDxf = { _noDxf: true }; a runPdfTakeoff "nem elég stabil", kikapcsolva
  → PdfViewer megjelenítés (zoom×dpr, 2–6×, max 16000 px)
  → Felhasználó: kézi számláló (C) / mérés (M) / „Keresés” (Auto szimbólum)
      ① minta-téglalap húzása → az EGÉSZ oldal 300 DPI render, kivágás   (index.jsx:817-862)
      ② keresési terület (opcionális) vagy „Keresés teljes oldalon”
  → runAutoSymbolSearch  (useAutoSymbolSearch.js:62-135)
      újabb 300 DPI teljes oldalas render
      generateCandidateRegions() → pdf.js 5 alatt mindig null → teljes oldalas keresés
      templateMatch.worker: NCC (szürke + szaturáció), 1 méretarány, 6 orientáció, küszöb 0,30
      NMS → UI-küszöb (alap 0,50) → MINDEN találat elfogadottként jelenik meg
  → „+ Takeoff”: elfogadott találat → marker (source: 'detection', aktuális oldal)
  → buildMarkerRows → darab / asmId → árazás
```

**Halott szerverág** (`pdfTakeoff.js` `runPdfTakeoff` → `callPdfApi`): semmi nem hívja.

- A kliens base64-ben, JSON-törzsben küldené a PDF-et. Ez a Vercel kb. 4,5 MB-os kéréslimitje miatt kb. 3,3 MB fölötti PDF-nél elhasalna (platformlimit, a repóból nem ellenőrizhető).
- Először a `parse-pdf-vectors.py` futna, és ha ez 0,55-nél kisebb bizonyosságot ad, akkor a GPT-4o (`parse-pdf.py`).
- A „piros alakzat” heurisztika:
  - bármely piros klaszterre 0,65-ös bizonyosságot ad, ami átlépi a 0,55-öt, így a GPT-4o-t kihagyja;
  - az oldalakat egyben klaszterezi, így más oldalak azonos koordinátájú elemei összeolvadnak;
  - a 65 pt alatti piros kábelszakaszt szimbólumnak számolja;
  - a léptéket a papírméretből tippeli.
- A GPT-4o legfeljebb 6 oldalt dolgoz fel, 180 DPI-n, oldalanként 55 s időkorláttal, egymás után. A `maxDuration` viszont 120 s, tehát a 6 oldal ki sem futhat.

**Más PDF-es végpontok:**
- `meta-vision.py`: él, de csak a terv metaadataihoz (emelet, szakág) használjuk, a szimbólumokhoz nem.
- `api/ai.py` és `api/cable-agent.py`: nincs kliens-hívójuk.

### 1.2 Hibamódok (élő ág)

| # | Hibamód | Bizonyíték | Hatás |
|---|---|---|---|
| H1 | **A jelöltrégió-lépés halott.** A pdf.js 5 a rajzoló műveleteket egyetlen `constructPath`-ba vonja össze, és a színt hex stringként adja; az `extractColoredPaths` a régi formátumot várja. | `pdfVectorAnalysis.js:108-185`; mérés: színes vektoros PDF-en is `full-page` mód | Mindig teljes oldalas keresés; a szövegmező-kizárás sem fut |
| H2 | **Egyetlen méretarány** (`SCALE_LEVELS=[1.00]`) | `templateMatch.worker.js:306`; mérés: 1.4 | Más méretben rajzolt szimbólum kimarad; projekten átívelő újrahasználás nem megy |
| H3 | **Az alapértelmezés: minden elfogadott** | `useAutoSymbolSearch.js:119-124` | A hamis találat bekerül a darabszámba, ha a felhasználó egyenként nem kattint rá |
| H4 | **Marker-eltolás.** A középpontból még levonja a vágási ráhagyást is. | `worker:354, 364-367`; mérés: balra-fel 3,4–3,9 pt | A marker mellé kerül; a ráhagyással arányosan nő |
| H5 | **Néma 0 darab.** Szerelvény nélkül (`category: 'other'`) a marker látszik, de a darabszámba nem kerül be. | `index.jsx:102`, `takeoffRows.js:52-53` | A felhasználó lát 40 jelölést, a tétellista 0 |
| H6 | **Dupla számolás.** Az ismételt keresés nem szűri ki a már meglévő markereket. | `index.jsx:1264-1274` | Kétszer futtatva kétszeres darabszám |
| H7 | **Memória és idő.** 2–3 teljes oldalas 300 DPI-s render (A1: kb. 70 MP, 279 MB RGBA), a kép másolva megy át, a worker kb. 40 B/px-et foglal | `index.jsx:836`, hook `:52,72`, `worker:279-299` | A1/A0-n valószínű a tab memóriahiánya; Safari vásznának kb. 16,7 MP-es korlátja A3-tól túllépve (nem futtatva, böngészőfüggő) |
| H8 | **A szürke minta szinte soha nem vágódik.** A „>0,15” előtér-feltétel fehér háttéren mindenre igaz. | `worker:288-291` | A mintába került fal vagy szöveg is illesztődik → téves találat / kimaradó találat |
| H9 | **Az NMS-sugár a vágatlan mintaméretből számol** | hook `:110` | Laza kijelölésnél a szomszédos valódi szimbólum kiesik |
| H10 | **Csak az aktuális oldalt keresi**; hiányzik a tükrözés + 180/270°, és a nem derékszögű elforgatás | hook, `worker:312-324` | Többoldalas tervnél oldalanként újra kell kezdeni |

### 1.3 Mérések

**Valódi terven: nincs adat.** A `tests/fixtures/real/` üres; a sablon és a script kész (6. fejezet, 0. lépés).

**Szintetikus kontroll.** Saját generált, vektoros PDF: falak, 18 cián dugalj, 5 piros kapcsoló. Ez a mostani motornak **kedvező** eset: azonos méret, kevés zaj, színes szimbólumok.

| Eset | Dugalj recall | Dugalj precision | Kapcsoló | Keresési idő (Node, 1 keresés) | Marker-eltolás |
|---|---|---|---|---|---|
| A4, minden szimbólum azonos méretű | 100% | 100% | 100%/100% | 1,6–1,9 s | 3,4 pt (balra-fel) |
| A4, a dugaljak fele 1,25×-ös | **50%** (küszöb 0,50 és 0,40 mellett is) | 100% | 100%/100% | – | – |
| ugyanez, küszöb 0,30 | 94% | 100% (de csak zajmentes lapon) | – | – | – |
| A3 (4963×3508 px) | 100% | 100% | 100% | 2,3–3,1 s | 3,4–3,9 pt |
| A1 (9933×7017 px) | 100% | 100% | 100% | 4,4–5,1 s | 3,4–3,9 pt |

**Mit jelent ez:**
- **H2 igazolva.** Már 25%-os méretkülönbség a találatok felét elveszti. A küszöb levitele zsúfolt lapon a hamis találatokat növelné.
- **H4 igazolva.**
- **Az idők a legjobb esetet mutatják.** Node-ban mértem, egyetlen hívással, másolás nélkül. A böngészőben ehhez jön a 2–3 render és a képmásolás, valamint az, hogy jelöltrégió esetén legfeljebb 20 hívás menne. Ez utóbbi most a H1 miatt nem fut. Akadozás-mérés böngészőben: nem végeztem, mert a mintát egérrel kellene kijelölni. Ha kell, Playwright-tal megoldható.

---

## 2. A kijelölés súrlódási pontjai

**A felhasználó lépései ma:**
1. „Keresés” gomb.
2. Narancs téglalap húzása egy szimbólum köré. Kb. 0,5–1 s-ig fagy a felület, nincs jelzés.
3. Opcionális kék keresési terület, vagy „Keresés teljes oldalon”.
4. „Keresés…” felirat, progress és megszakítás nélkül.
5. Minden találat zöld, elfogadott. Egyenként kattintva elvethető, az üres helyre kattintás kézi találatot ad.
6. Küszöb-csúszka, „✓ Mind” / „✕ Mind”, szerelvény választása, „+ Takeoff”.
7. A minta elveszik; a következő oldalon és a következő terven elölről kell kezdeni.

### Blokkolók
| # | Probléma | Bizonyíték |
|---|---|---|
| B1 | **A mentett mintát semmi nem használja újra.** A mentés tervenként történik (`savedTemplates` + `symbolFamilies`; IndexedDB + Supabase `plan_annotations`), de az egyetlen olvasó gombja ki van kapcsolva. A kalibrált küszöb sem töltődik vissza. Mentés csak „+ Takeoff”-ra történik; mégsemnél és új mintánál elveszik. Csak mintát tartalmazó annotációt a távoli helyreállítás nem hoz vissza. | `PdfToolbar.jsx:87-88` (`{false && …}`), `usePdfAnnotationLifecycle.js:81-82`, `planStore.js:390` |
| B2 | **Lassúság:** 2–3 teljes oldalas 300 DPI-s render a főszálon, régiónként új worker és teljes képmásolás, nincs progress | H7 |
| B3 | **Gépelés közben eszközváltás.** A „Címke…” mezőbe írt c/m/s betű számlálóra, mérésre vagy léptékre vált. Utána a találatokra kattintás nem működik, és a Ctrl+Z a terv markereit vonja vissza. | `index.jsx:972-986` (nincs `input`-szűrés) |

### Súlyosak
| # | Probléma |
|---|---|
| M1 | Egy keresést nem lehet megszakítani. Ha a felhasználó közben „Új minta”-t nyom, a promise soha nem teljesül, a „Keresés…” beragad, a „+ Takeoff” tiltva marad (kódolvasás alapján, nem futtattam). |
| M2 | A minta kivágása és a render alatt a főszál fagy, jelzés nélkül. |
| M3 | Minden találat előre elfogadott; nincs billentyűs átnézés (következő, elfogad, elvet, ráközelít). |
| M4 | Marker-eltolás (H4). |
| M5 | Oldalváltáskor a találatok átkerülnek az új oldalra, és a „+ Takeoff” rossz oldalra teheti őket. |
| M6 | Pásztázni szánt sima kattintás 100%-os „kézi találatot” ad, ami nem törölhető, csak elvethető. |
| M7 | A küszöb-csúszka elmozdítása eldobja a kézi találatokat, és az index-ütközés miatt az elfogadás/elvetés átkerülhet egy másik találatra. |

### Kisebbek
| # | Probléma |
|---|---|
| k1 | Nincs negatív példa; az elvetés csak a (nem használt) küszöböt módosítja. |
| k2 | Csak az aktuális oldalon keres. |
| k3 | A minta nyers RGBA számtömbként, kétszer tárolódik (egy 150×150 px-es minta kb. 300–400 KB), és minden mentéskor felmegy a Supabase-be. |
| k4 | Az Escape lenullázza az eszközt, de a keresési állapotot nem. |
| k5 | Elforgatáskor elveszik a minta. |
| k6 | A tooltip „Keresés (A)” gyorsbillentyűt ígér, de ilyen nincs. |
| k7 | Két külön szimbólumrendszer van (legendStore vs. symbolFamilies), amelyek nem osztanak adatot. |
| k8 | Undo csak markerenként: egy 40 elemes keresés 40 Ctrl+Z. |

**Tesztlefedettség:** egyetlen E2E spec sem érinti az Auto szimbólumot. A unit tesztek (`autoSymbolBenchmark`, `autoSymbolHardening`) főleg forrásszöveget ellenőriznek, viselkedést alig.

---

## 3. Halott vagy félkész kód — döntések

| Modul | Állapot | Döntés |
|---|---|---|
| `legendExtractor.js`, `LegendPanel`, `DetectionReviewPanel`, `legendStore`, `detectAllTemplates` | Nem érhető el. Az `onLegendPanel` / `onDetectPanel` propot sehol nem hívják (`Projektek.jsx:911,1171,1193`). 3×-os méretben vág, de 1×-esen illeszt, így eleve nem találna. | **Törölni.** A jelmagyarázat-funkciót a C) pont szerint újra kell írni vektorosan. |
| `symbolFamily.js` | Csak írja az adatot; az olvasó funkció le van tiltva | **Megtartani az ötletet** (variánsok, statisztika), de az új szimbólumtár váltja ki. Ezért később törlendő, migrációval. |
| `globalMemorySync.js` | Nincs bekötve, csak üres függvények | **Törölni**; a felhős szimbólumtár (C) váltja ki. |
| `meta-vision.py` + `aiMetaVision.js` | Él (metaadat-segéd) | **Hagyni.** Nem a szimbólumokhoz tartozik. |
| `pdf2tiles` | **Nem létezik** (sem a kódban, sem a git-történetben) | Nincs teendő. |
| `PdfMergePanel` | Él (több terv összesítése → ajánlat) | **Hagyni.** |
| `cableAgent.js` (`clusterIntoCircuits`, `runCableAgent`, `extractGeometry`) + `api/cable-agent.py` | Csak a saját tesztje importálja. Az éles kábelbecslés a `pdfTakeoff.estimateCablesMST`. | **Törölni.** A hamis „áramkör” nincs élesben. |
| `api/parse-pdf.py`, `api/parse-pdf-vectors.py`, `pdfTakeoff.js` `callPdfApi`/`runPdfTakeoff`/`mergeAndNormalize` | Halott | **Törölni** (ezzel a PyMuPDF is kiesik, 7. fejezet). Az `estimateCablesMST` marad. Figyelni kell: a `dxfEnhancedRecognition.test.js:33` a `'runPdfTakeoff'` szöveget keresi a forrásban. |
| `api/ai.py` | Nincs hívója | **Törölni**, miután megerősíted, hogy kívülről sem használja semmi. |
| `pdfVectorAnalysis.js` | Lefut, de nincs hatása (H1) | Az `extractColoredPaths`-t **újraírni a pdf.js 5 formátumra**; ez az A) pont magja lesz. A `classifyPage` (vektoros vagy raszteres a lap) hasznos, megmarad. |

---

## 4. Repók és források

A LICENSE-fájlokat és a commit-történetet a GitHubon néztem meg. Az arxiv, a Hugging Face és az ultralytics.com ebből a környezetből nem volt elérhető; az onnan származó adat „keresési kivonat” jelölést kapott, és ellenőrizetlen.

| Repó / forrás | Valós licenc | Utolsó aktivitás | Futtatás | Átvehető? | Mit veszünk át |
|---|---|---|---|---|---|
| `Kentucky-ai/opentakeoff` | **Ma AGPL-3.0** (2026-10-10, `fe1f246`). Az `apache-2.0-final` tag és az előtte lévő állapot **Apache-2.0** marad. A két forrásban megadott határ-commit eltér, ezért a korábbit (`b6d41aa`) tekintsük határnak. | 2026-12-19, v1.0.59 | Böngésző (React+Vite+pdf.js), FastAPI, Tauri; nincs GPU | **Csak az Apache-kori állapot**, NOTICE + forrásmegjelölés mellett. A mai kód nem. | **Ötletet és algoritmust** (ez a legerősebb minta): `web/src/lib/symbolsweep.ts` és `oneclick.ts`. Vektoros szakasz-egyeztetés, „csillagkép-horgonyzás” ritka hosszú szakaszokkal, ≥0,92 egyezés, 0,75–0,92 review-ra. Átvételkor JS-re kell portolni (nincs TS), és a pdf.js 5.4+ kódolási hibáját javítani kell. |
| `ajflow/pdf2takeoff` | Kód: Apache-2.0. A `symbols.onnx` modell súlyainak licence **nincs megadva**. | 2026-10-29 | Statikus böngészőapp, onnxruntime-web | Kód igen, a súlyok nem | **UX-mintát:** „Mind megtart / Átnéz / Visszavon”, javaslat ⚑ jelöléssel, címkénként élő megtartási arány. A detektor 5 ausztrál osztályos, nekünk nem jó. |
| `facebookresearch/sam3` (SAM 3 / 3.1) | Egyedi **SAM License**: a kódra **és** a súlyokra is vonatkozik. Jogdíjmentes, de használati korlátozások, kártalanítási kötelezettség és a Meta által módosítható feltételek. A súlyok kapuzottak (HF). | 2026-12-18 (3.1: 2026-03-27) | Python 3.12, PyTorch 2.7, CUDA GPU | **Jogi átnézés után**; Ultralytics nélkül, közvetlenül | 2. fázis: példa alapú „összes előfordulás” raszteres lapon. Mérés előtt nem javaslom. |
| Ultralytics (SAM 3 burok, YOLO) | AGPL-3.0, vagy fizetős Enterprise | – | GPU | Csak Enterprise licenccel | Nem. |
| `DynMEP/YOLOplan` | AGPL-3.0 (ultralytics + PyMuPDF) | – | GPU | **Nem** | Nem. |
| SkeySpot / DELP | **Nem találtam** sem repót, sem adathalmaz-kiadást, sem licencet (cikk: arXiv 2508.10449, keresési kivonat) | 2025-08 | YOLOv8 (AGPL) | Nem elérhető | Referenciaként: 34 villamos osztály, brit szimbólumok. |
| SymPoint | Csak nem kereskedelmi kutatás | 2024-03 | GPU | Nem | Nem. |
| SymPointV2 | Nincs LICENSE, minden jog fenntartva | 2026-01 | GPU | Nem | Nem. |
| VecFormer | Kód: Apache-2.0, nincs publikált súly | 2025-10 | GPU, flash-attn | Kód igen, de a tanítóadat (FloorPlanCAD) nem kereskedelmi | Ötletet (CAD-primitívek vonalként). 3. fázis. |
| CADSpotting | Nincs kódkiadás | – | – | – | – |
| FloorPlanCAD | CC BY-NC 4.0 (keresési kivonat) | Az oldal 2022 óta nem elérhető | – | Nem | Építészeti osztályok, villamos nincs benne. |
| ArchCAD-400k | Csak akadémiai, „Commercial use is strictly prohibited” | 2025-10 | GPU | Nem | Nem. |
| `thescruggs/estimatePdf` | MIT/Apache-2.0 | alfa, 18 commit | Rust desktop | Igen | Második ötletforrás a vektoros mintakereséshez (kiemelt szakaszok + pontonkénti ellenőrzés). |
| `hamzaabduljabbar/autoConst-electrical-takeoff` | Saját licenc, „not for resale” | 2 commit | Python | Nem | Ötlet: a típusjel és a rajzolt szimbólum szerinti számolás összevetése, eltérés jelzése. |
| pdf.js (`pdfjs-dist`) | Apache-2.0 | 6.5.438 (2026-11) | Böngésző | Igen | **Az MVP magja.** Lásd a lenti verzió-figyelmeztetést. |
| pypdfium2 / pdfplumber / pdfminer.six / pypdf | Apache-2.0+BSD / MIT / MIT / BSD-3 | 2026 | Szerver, CPU | Igen | Ha szerveroldali PDF kell: pypdfium2 (raszter, szöveg, útvonal) + pdfplumber. |

**pdf.js verzió-figyelmeztetés** (a pdf.js forrásában a release tageknél ellenőrizve):

- **A `constructPath` formátuma** az 5.1.91-es verziótól ez: `[festő-op, [Float32Array útvonal], minMax]`. Az 5.0.375-ig a régi formátum él: külön al-op lista, és a festés külön bejegyzés. A mostani `pdfVectorAnalysis` ezt a régit várja (H1).
- **A rajzoló-kódok számozása az 5.4.394-es verziótól megint változott:** a `closePath` 3 helyett 4 lett, és bejött a `quadraticCurveTo` (3). Ezeket a kódokat (`DrawOPS`) a pdf.js nem exportálja, ezért verziónként be kell égetni.
- **Nálunk** `^5.5.207` van, vagyis az új számozás. Az OpenTakeoff Apache-kori kódja a régi `closePath = 3`-at égeti be; átvételkor ezt javítani kell.
- **Javaslat:** a `pdfjs-dist` verzióját rögzíteni kell (`^` nélkül), és egy teszt bukjon el, ha frissítéskor a kódolás változik.

**AECV-Bench ellenőrzés:**
- A cikk létezik (arXiv 2601.04819, AECFoundry), és 120 alaprajzon mér.
- A „legjobb kb. 54% pontos darabszám” keresési kivonatban szerepel. Ugyanott egy blog 51%-ot ír, és 12 vagy 10 modellt említ, nem 29-et.
- A „11–12% zsúfolt lapon” számot **nem találtam**; a blog csak annyit ír, hogy átfedésnél a pontosság „zuhan”.
- A következtetés (LLM-mel ne számoljunk) ettől függetlenül áll.

---

## 5. Az architektúra-javaslat értékelése

### A. Vektor-első egyező keresés — **egyetértek; négy módosítással**

Bizonyíték, hogy az irány működik: az OpenTakeoff Apache-kori `symbolsweep.ts`-e pontosan ezt csinálja.
- A pdf.js `constructPath`-ból szakaszokat nyer ki, a transzformációs mátrixot (`save`, `restore`, `transform`, Form XObject) követve.
- A felhasználó kijelölése a mag; ritka hosszúságú szakaszokkal szavaztatja a lehetséges helyeket.
- A végpontokat 2 px-es tűréssel egyezteti.
- 0,92-től elfogad, 0,75 és 0,92 között review-ra küld.
- Mind a 4 derékszögű elforgatást és a tükrözést keresi. Méretarányt nem keres, azt explicit arányként kezeli.

Ezt **algoritmusként, JS-re portolva** vesszük át, forrásmegjelöléssel (4. fejezet). Ez a 2–4. lépés kockázatát jelentősen csökkenti.

1. **Form XObject: csak bónusz, nem az alap.**
   - Az AutoCAD PDF-exportja a blokkokat jellemzően kilapítja (minden útvonal a lap tartalmában van). Ismétlődő XObjectet inkább a Revit és egyes plotterek adnak.
   - A pdf.js `getOperatorList`-je a Form XObject kezdetét (`paintFormXObjectBegin`) mátrixszal és befoglaló téglalappal adja, de **objektum-azonosítót nem ad**. Így az „azonos XObjectre `Do` hívások száma” közvetlenül nem olvasható ki; a tartalom ujjlenyomatával kell azonosítani. Ezt egy valódi terven ellenőrizni kell; ismeretlen.
   - Ezért a fő út: útvonal-csoport + ujjlenyomat. Az XObject csak gyorsítás.
2. **A nehéz rész a „snap”, nem a keresés.** A szimbólum vonalai gyakran érintik a falat, a kábelt vagy a méretvonalat.
   - Javaslat: kattintás → a kattintott pont körüli útvonalak, amelyek összekapcsolódnak és egy méretkorlát alatt maradnak.
   - Ezek közül a kábel- és falrétegre jellemző hosszú szakaszok kiesnek (szín, vonalvastagság).
   - Ha a snap rossz: egy húzással felülírható legyen (a mostani téglalap marad tartalékként).
   - Mérőszám: a snap-találati arány a valódi terveken.
3. **A szöveg is a szimbólum része.** Az „IP44”, „TV”, „2×” jellegű feliratok, és a CAD-ből szövegként exportált SHX-betűk. Ezek nélkül a dugalj és az IP44-es dugalj nem különböztethető meg. Az ujjlenyomatba a szövegtartalmat is bele kell venni.
4. **A negatív példa megvalósítása:** a pozitív és negatív ujjlenyomat különbségéből (a „kis jel”) egy kötelező jegy lesz. Ez jobb, mint a puszta küszöbemelés, és determinisztikus marad.

További kiegészítések:
- **pdf.js-verzió:** a pdf.js 5 `constructPath`-formátuma (útvonaladatok + minMax) eltér a 4.x-től. Erre van az élő bizonyíték: H1. Az operátor-olvasót verzió-tesztekkel kell lefedni, és a pdf.js frissítését ehhez kötni.
- **Gyorsítás:** az egyezés előtt egy olcsó előszűrés (befoglaló méret, szakaszszám) kell, mert egy terv 10⁵–10⁶ útvonal is lehet.
- **Melyik ág fusson:** a már meglévő `classifyPage` döntse el lapszinten, hogy vektoros vagy raszteres útvonal fut.

### B. Raszteres ág — **egyetértek, de előbb a mostani hibák**
- Ha több méretarányt és csempézést adunk a mostani hibás alapra, az csak lassabb lesz.
- **Előbb:**
  - egyetlen render;
  - a kép átadása (transferable) másolás helyett;
  - egy worker a régiók helyett;
  - megszakítás és progress;
  - H4, H8, H9 javítása;
  - a találatok javaslatként jelenjenek meg.
- **Utána:** 2–3 méretarány csak akkor, ha mérés szerint szükséges, például más tervről hozott mintánál.
- **SAM 3:** csak a licenc tisztázása és GPU-s mérés után (4. fejezet). A szkennelt tervek aránya határozza meg, megéri-e. Ezt a valódi tervmintán meg kell számolni.

### C. Jelmagyarázat → szimbólumtár — **egyetértek; félautomatán indítanám**
- **Félautomata jelmagyarázat:** a jelmagyarázat-táblázat automatikus felismerése terveként változik (rács, keret nélkül, több oszlop). MVP-ben:
  - a felhasználó a jelmagyarázatban kattint egy szimbólumra (snap);
  - a mellette lévő szöveget a rendszer ajánlja fel (pdf.js szövegpozíció);
  - egy kattintással rögzíthető.
- **Tárolás:** vektoros ujjlenyomat (néhány KB-os JSON), ne RGBA-tömb (k3).
  - Új Supabase-tábla RLS-sel: `symbol_library (user_id, scope: project|account, fingerprint, label, asm_id, stats)`.
  - A DXF-es `recognitionMemory` (localStorage) ugyanide költözik, közös API-val.
- **LLM (Claude):** csak a jelmagyarázat-szöveg → katalógus-tétel javaslatra, emberi megerősítéssel. A tervből csak a szöveg megy ki, a rajz nem.
- **Automatikus futtatás új terven:** a fiókszintű tár szimbólumai javaslatként fussanak le, elfogadás nélkül soha ne kerüljenek a darabszámba. Ez megfelel a „javaslat, amíg ember el nem fogadja” elvnek.

### D. Áramkörök címkék alapján — **egyetértek, „béta” jelöléssel, mérés előtt nem ígérném**
- **Kockázat:** a magyar kiviteli terveken a körjelölés nem mindig az eszköz mellett van.
  - Gyakran csak a hazafutó vezeték végén, a nyílnál (pl. „E1/3”), vagy csak az elosztó egyvonalas rajzán szerepel.
  - Ilyenkor a „legközelebbi címke” rossz kört rendel. Ez rosszabb, mint ha nem rendelne semmit.
- **Javaslat:**
  - Legyen egy „hozzá nem rendelt” vödör.
  - A távolság- és iránykorlát legyen szigorú.
  - A felhasználó egy körcímkére kattintva a körhöz tartozó eszközöket lasszóval jelölhesse ki.
- **Mérés:** mielőtt nekiállunk, a valódi tervmintán számoljuk meg, hány tervben van eszköz melletti körcímke.
- **Kábelhossz körönként:** a meglévő `estimateCablesMST` körönként futtatva, az elosztó pozíciójából. A hamis `clusterIntoCircuits` törlendő; élesben amúgy sem fut.
- **Elosztó-táblázat:** pdf.js szövegpozíciókból sorokra és oszlopokra bontva. Ez a 2. fázisba tenném, mert a címke alapú beosztás nélküle is használható.

### Ami a mérőszámon módosítanék
- A „felhasználói ellenőrzés után ≥98%” két dolgot mos össze. Ellenőrzés után a hiba a felhasználóé, így ez a review-UX minőségét méri, a motorét nem. Javaslat, hogy két számot mérjünk:
  1. **Automatikus** (ellenőrzés előtt), vektoros PDF-en, kategóriánként: recall ≥ 97%, precision ≥ 95%.
  2. **Végeredmény ellenőrzés után** ≥ 98% (a te célod), és a 150–300 elemes lakásterv ≤ 15 perc, stopperrel mérve, 3 valódi terven.
- Az 1. pontot a `bench:pdf` méri, a 2. pontot pilot-teszt.

---

## 6. MVP-ütemterv

Minden lépés: kis commit(ok), mérhető kimenet, push csak „mehet” után.

| # | Lépés | Nap | Mérhető kimenet |
|---|---|---|---|
| 0 | **Ground truth.** 5–10 valódi terv a `tests/fixtures/real/`-be; segédeszköz: fejlesztői „markerek exportja ground truth-ként” (a kézi számolás kimentése JSON-ba) | 1 | `bench:pdf` kiinduló számok kategóriánként; a körcímke-gyakoriság megszámolva (D) |
| 1 | **Gyorsjavítások a mostani eszközön:** B3, M1, M4/H4, H5, H6, M5, egyetlen render + képátadás + progress + megszakítás, a találatok javaslatként jelennek meg | 2 | Marker-eltolás < 0,5 pt a benchben; A3 keresés a böngészőben < 3 s; 0 beragadt állapot (E2E) |
| 2 | **Vektor-kinyerő** (pdf.js 5 `constructPath`, transzformációs mátrix, Form XObject-határok, szöveg pozícióval) + a `classifyPage` útválasztás | 2–3 | Unit tesztek szintetikus PDF-eken; a valódi tervek vektoros lapjain a kinyert szakaszok vizuális egyezése (overlay-képernyőkép) |
| 3 | **Csoportosítás + ujjlenyomat + kattintásos snap** | 3 | Snap-találati arány ≥ 90% a valódi terveken (kézi ellenőrzéssel) |
| 4 | **Egyezés-keresés az összes oldalon + negatív példa** | 2 | `bench:pdf` vektoros: recall ≥ 97%, precision ≥ 95% kategóriánként (ha nem éri el, itt megállunk és elemzünk) |
| 5 | **Átnézés-UX:** billentyűzet (elfogad / elvet / következő, ráközelítés), „egész keresés visszavonása”, oldalhoz kötött találatok | 2 | E2E: 200 találat átnézése kizárólag billentyűzettel |
| 6 | **Felhős szimbólumtár** (Supabase-tábla + RLS + migráció; a DXF-memória átköltöztetése; a mostani `symbolFamilies` migrálása) + automatikus javaslat új terven | 3 | Második terv megnyitásakor kattintás nélkül megjelennek a javaslatok; RLS-teszt: más felhasználó nem látja |
| 7 | **Jelmagyarázat → szimbólumtár** (félautomata) + LLM-javaslat a katalógus-tételre | 2–3 | Egy jelmagyarázatból ≥ 80% sor rögzíthető legfeljebb 2 kattintással |
| 8 | **Áramkörök béta:** körcímke-jelöltek, hozzárendelés, „hozzá nem rendelt” vödör, áthúzásos javítás, körönkénti MST | 3 + 1–2 | Helyesen hozzárendelt eszközök aránya a címkézett terveken; kábelhossz körönként |
| 9 | **Takarítás:** GPT-4o-ág, `parse-pdf*.py`, PyMuPDF, a legend-ág, `cableAgent`, `globalMemorySync` törlése; az architektúra-tesztek frissítése | 1 | Lint: 0 új figyelmeztetés; minden teszt zöld; `requirements.txt`-ben nincs AGPL-csomag |
| 10 | **Pilot-mérés:** 3 lakásterv, stopperrel, feltöltéstől a PDF-ajánlatig | 1 | ≤ 15 perc / terv, végeredmény ≥ 98% |

**Összesen kb. 25–30 munkanap.** A 0. és 1. lépés független a többitől, azonnal hozza a legtöbb javulást a mostani felhasználóknak, és kis kockázatú. A sorrend kötött ott, ahol az egyik lépés a másik eredményére épül: 2 → 3 → 4, a 6 a 3 után.

**Kockázatok:**
1. A **snap** (3) a valódi terveken gyengébb lehet. Tartalék: a téglalapos kijelölés megmarad, a keresés vektoros.
2. Ha a valódi tervek nagy része **szkennelt vagy raszteres**, az MVP értéke kisebb. A 0. lépésben ezt meg kell számolni.
3. A **pdf.js-frissítés** megtörheti az operátor-olvasót (lásd H1). Ellenszer: verziótesztek.
4. A **körcímkék** hiányozhatnak (D). Ellenszer: béta jelölés, kézi lasszó.
5. A **mostani mentett minták** (`symbolFamilies`, RGBA) vektorrá nem konvertálhatók. Döntés kell: eldobjuk, vagy raszteres javaslatként megtartjuk.
6. **Teljesítmény** 10⁵+ útvonalas lapon. Ellenszer: előszűrés, workerben futtatás, a lap egyszeri feldolgozása.

---

## 7. PyMuPDF (AGPL) — megoldás

- **Tény:** a PyMuPDF csak a `api/parse-pdf.py` és a `api/parse-pdf-vectors.py` fájlban fut (`import fitz`), és a `requirements.txt` egyetlen csomagja.
  - Mindkét végpont **halott a kliensből** (1.1).
  - Ettől még a Vercel telepíti és nyilvánosan elérhetővé teszi őket. Licenc szempontjából ezt kockázatként kell kezelni.
- **Javaslat:**
  1. A két végpont és a PyMuPDF **törlése** (6. ütemterv, 9. lépés). A `meta-vision.py`-nak nincs rá szüksége.
  2. Az MVP vektoros és szöveges kinyerése a kliensen, pdf.js-szel fut (Apache-2.0). A terv nem hagyja el a gépet; ez eladási érv is.
  3. Ha később szerveroldali PDF kell (pl. szkennelt tervek SAM-mel): **pypdfium2** (Apache-2.0/BSD; renderelés, szöveg, útvonal) + **pdfplumber** (MIT). Az Artifex kereskedelmi licenc csak akkor kell, ha mégis a PyMuPDF egy funkciója hiányzik.
  4. **Az OpenTakeoffból csak az Apache-kori állapotból vegyünk át.** A mai, AGPL-es kódot ne másoljuk, mert az ugyanezt a kötelezettséget hozná vissza. Az átvett részekhez `NOTICE` és forrásmegjelölés kell.
- **Bizonytalan, jogi kérdés:** hogy a már telepített, de nem használt AGPL-kód múltbeli kitettséget jelent-e. Javaslom a gyors eltávolítást; ehhez nem kell jogi vélemény.

---

## Mellékelve ebben a körben
- `scripts/bench-pdf.mjs` + `npm run bench:pdf`: a mostani motort futtatja; a valódi `templateMatch.worker.js`-t és a `generateCandidateRegions()`-t hívja, a hook vezérlő logikáját tükrözi. Mér:
  - darabszám-eltérést;
  - precision/recall-t (ha vannak pontok);
  - marker-eltolást;
  - időt.
- `tests/fixtures/real/ground_truth.template.json`: a formátum mintája. A mappa többi tartalma `.gitignore`-ban van; ellenőrizve, hogy egy odatett PDF nem látszik a gitben.
