# 1. lépés: Eszközgyűjtés

**Ellenőrzés módja:**
- Minden repót **shallow klónoztam**, és a LICENSE/COPYING fájlt saját magam olvastam el.
- Az utolsó commit a default branch committer-dátuma.
- A csillagszám a GitHub repóoldalról jön (az API-t a session-proxy tiltotta), ezért **közelítő**.
- A „Kipróbálva” oszlop tényleges futtatást jelent ebben a konténerben.

**Licencjelölés:** ✅ = megengedő (MIT/BSD/Apache/ISC). ⚠️ = feltételes. ⛔ = AGPL/GPL: nem linkelhető a termékbe.

### a) Kódbázis-megértés és dokumentáció

| Repo | ★ | Utolsó commit | Licenc | Mire | Kipróbálva |
|---|---|---|---|---|---|
| github.com/yamadashy/repomix | 30.0k | 2026-12-20 | ✅ MIT | Repó becsomagolása AI-review-hoz | **Igen.** `src`: 191 fájl, ~767k token, titkot nem jelzett. Legnagyobbak: `workItemsDb.js` 57k, `Landing.jsx` 53k, `TakeoffWorkspace.jsx` 28k token |
| github.com/pahen/madge | 10.2k | 2024-08-05 (inaktív) | ✅ MIT | Import-gráf, körkörös függőség, árva fájlok | **Igen.** 0 körkörös függőség, 191 modul / 370 import. Árvák: lásd lent |
| github.com/sverweij/dependency-cruiser | 7.5k | 2026-12-15 | ✅ MIT | CI-ben kikényszeríthető függőségi szabályok | **Igen.** Szabályfájl nélkül 0 sértés (szabályok nélkül értelmetlen) |
| github.com/webpro-nl/knip | 12.9k | 2026-12-19 | ✅ ISC | Nem használt fájl/export/függőség | Nem |
| github.com/ast-grep/ast-grep | 17.1k | 2026-12-19 | ✅ MIT | Szintaxis-mintás kódkeresés | **Igen.** Lelet lent |
| github.com/thebjorn/pydeps | 2.1k | 2026-10-01 | ✅ BSD-2 | Python `api/` import-gráf | Nem (graphviz kell) |
| github.com/semgrep/semgrep | 18.4k | 2026-12-17 | ⚠️ LGPL-2.1 (a Pro külön) | Biztonsági szabályok | Nem |
| github.com/universal-ctags/ctags | 7.3k | 2026-12-20 | ⚠️ GPL-2.0 (külön eszközként rendben) | Szimbólumindex | Nem |
| github.com/sourcegraph/scip-typescript | 127 | 2026-12-02 | ✅ Apache-2.0 | Pontos JS/TS kódindex | Nem |

**Mellékleletek a TakeoffPróban** (eszközzel találva, **nem megerősített hibák**):
- ast-grep 32 helyen találta a `Number(x) || alapérték` mintát, vagyis a CLAUDE.md-ben leírt `VAT=0` csapdát.
- Ebből 9 esetben az alapérték nem nulla: `hourlyRate || 9000`. Helyek: `generatePdf.js:47`, `QuoteView.jsx:42,63,79,88`, `MergePlansView.jsx:308,625,661,1132`.
- Következmény: a 0 Ft-os óradíj csendben 9000 Ft lenne. Nem ellenőriztem, hogy 0 megadható-e a UI-on.
- A madge szerint ezeket semmi nem importálja: `DxfBlockOverlay.jsx`, `MergePlansView.jsx`, `ConfidenceBadge.jsx`, `globalMemorySync.js`, `pages/Success.jsx`.

### b) Futásidejű megfigyelés (API-forgalom, MCP-katalógus, naplózás)

| Repo | ★ | Utolsó commit | Licenc | Mire | Kipróbálva |
|---|---|---|---|---|---|
| github.com/modelcontextprotocol/inspector | 11.5k | 2026-12-18 | ✅ MIT → Apache-2.0 | MCP szerver tool-listája és JSON-sémái | **Igen.** `--cli --method tools/list` a referencia-szerveren 14 eszközt adott sémával. Hidegen indított `npx` a 15 s-os connect-timeoutba futott; lokális telepítéssel és `--connect-timeout 60000`-rel ment. |
| github.com/modelcontextprotocol/typescript-sdk | 13.9k | 2026-12-18 | ✅ MIT → Apache-2.0 | MCP kliens/szerver JS-ben | Közvetve (az inspector erre épül) |
| github.com/modelcontextprotocol/python-sdk | 25.2k | 2026-12-19 | ✅ MIT | MCP Pythonban | Nem |
| github.com/mitmproxy/mitmproxy | 47.8k | 2026-12-18 | ✅ MIT | HTTP-forgalom rögzítése, HAR-export | Nem |
| github.com/alufers/mitmproxy2swagger | 9.8k | 2026-06-24 | ✅ MIT (csak a `pyproject.toml`-ban) | Rögzített forgalomból OpenAPI-spec | Nem |
| github.com/open-telemetry/opentelemetry-js | 3.6k | 2026-12-18 | ✅ Apache-2.0 | Tracing böngészőben és Node-ban | Nem |
| github.com/microsoft/playwright | 102.9k | 2026-12-18 | ✅ Apache-2.0 | Flow-rögzítés (codegen), trace, HAR | Nem külön (a projekt már használja) |

**Megjegyzés a saját OpenTakeoff-tesztedhez:**
- Az inspectorral (`tools/list`) pontosan látható, mit kap meg a külső agent.
- Az OpenTakeoff fázisokra zárt eszközkészlete miatt induláskor csak a „setup” fázis eszközei látszanak (lásd `02_opentakeoff_audit.md`, 2.4).

### c) Tervrajz- és CAD-feldolgozás

| Repo | ★ | Utolsó commit | Licenc | Mire | Kipróbálva |
|---|---|---|---|---|---|
| github.com/mozilla/pdf.js | 54.3k | 2026-12-19 | ✅ Apache-2.0 | Már használjuk: vektoros operátorlista | Igen (a `bench:pdf` erre épül) |
| github.com/pypdfium2-team/pypdfium2 | 885 | 2026-12-12 | ✅ Apache-2.0 / BSD-3 | Szerveroldali render és page-objektumok | **Igen.** 4 path- és 1 szövegobjektum; 300 DPI-s render: 2480×3509 |
| github.com/jsvine/pdfplumber | 11.0k | 2026-11-20 | ✅ MIT | Vonalak, görbék, szavak koordinátával | **Igen.** 1 vonal, 3 görbe, a magyar szöveg ékezettel |
| github.com/pdfminer/pdfminer.six | 7.1k | 2026-11-23 | ✅ MIT | A pdfplumber motorja | Igen (a pdfplumberrel) |
| github.com/py-pdf/pypdf | 10.3k | 2026-12-19 | ✅ BSD-3 | Oldalak szétvágása, alap szövegkinyerés | **Igen.** A szöveget kinyerte |
| github.com/pymupdf/PyMuPDF | 11.4k | 2026-12-18 | ⛔ AGPL-3.0 | Kereskedelmi licenc nélkül tilos | Nem |
| github.com/mozman/ezdxf | 1.6k | 2026-12-19 | ✅ MIT | Szerveroldali DXF olvasás/írás, referencia-ellenőrzés a saját parserhez | **Igen.** Megjegyzés lent |
| github.com/vagran/dxf-viewer | 601 | 2026-12-06 | ⚠️ MPL-2.0 (módosított fájlt publikálni kell) | Már használjuk, módosítás nélkül rendben | Nem |
| github.com/gdsestimating/dxf-parser | 565 | 2023-03-15 (inaktív) | ✅ MIT | JS DXF parser | Nem |
| github.com/LibreDWG/libredwg | 1.7k | 2026-12-19 | ⛔ GPL-3.0 | DWG→DXF csak külön folyamatként | Nem |
| github.com/opencv/opencv | 92.1k | 2026-12-18 | ✅ Apache-2.0 | Template matching, előfeldolgozás raszteren | Nem |
| github.com/Megvii-BaseDetection/YOLOX | 10.8k | 2025-06-08 | ✅ Apache-2.0 | Kereskedelmileg tiszta objektumdetektor | Nem |
| github.com/open-mmlab/mmdetection | 33.1k | 2024-02-05 (inaktív) | ✅ Apache-2.0 | Detektor-keretrendszer | Nem |
| github.com/roboflow/supervision | ~52k (újraellenőrizendő) | 2026-12-18 | ✅ MIT | Nagy tervek darabolása (slicing), számlálás | Nem |
| github.com/ultralytics/ultralytics | 64.4k | 2026-12-19 | ⛔ AGPL-3.0 (Enterprise licenc külön) | Kereskedelmi licenc nélkül tilos | Nem |
| github.com/facebookresearch/sam3 | 12.6k | 2026-12-18 | ⚠️ Egyedi „SAM License” | Szegmentálás; kereskedelmileg mehet, de használati korlátokkal | Nem |
| github.com/tesseract-ocr/tesseract | 78.0k | 2026-12-19 | ✅ Apache-2.0 | OCR, van `hun` nyelvi adat | Nem |
| github.com/PaddlePaddle/PaddleOCR | 94.7k | 2026-12-03 | ✅ Apache-2.0 | OCR rajzfeliratokra | Nem |
| github.com/mindee/doctr | 6.5k | 2026-12-18 | ✅ Apache-2.0 | OCR | Nem |
| github.com/kentucky-ai/opentakeoff (klónozva) | – | 2026-12-19 | ⛔ AGPL-3.0 (2026-10-10 óta) | Csak tanulmányozásra, clean-room | **Igen.** Lásd 2. fejezet |

**ezdxf-megfigyelés:** a csak entitások által hivatkozott rétegeket (`E-ERŐSÁRAM`, `FAL`) nem vette fel a LAYER táblába. Valós fájlokban is előfordulhat, hogy egy réteg hiányzik a táblából. A DXF-motornak ilyenkor sem szabad elhagynia az entitást.

**Nem ellenőrzött:**
- a pontos csillagszámok;
- az ML/OCR projektek pontossága valódi villamos terveken;
- az ODA File Converter licence.
