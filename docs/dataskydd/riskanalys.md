# Risk- och sårbarhetsanalys (dataskydd och informationssäkerhet) — Öppen lönekartläggning

**Bygge:** `2026.12.06` · **Artefakt-SHA-256:** `4e27e0e30dca3947d1df0f93597ad86c9b2639d6d1c74b3c3eec9d851700722d` (se `dist/RELEASE.txt`).
**Granskningsdatum:** 2026-12-06.
**Granskare:** granskningen är gjord med AI-verktyg och styrd av en person; ingen utomstående har granskat koden.
**Granskningsmetod:** kodläsning + statisk sökning i källkod och bygge + automatiska prov i jsdom och ett röktest av
det byggda verktyget i en riktig webbläsare (utan nätverk) med syntetiska testfiler. Vad som prövas automatiskt, vad
som bara är läst i koden och vad som inte är prövat står i §11 och vid varje påstående.

`dataskydd.md` är den stående policyn; detta dokument är den kodverifierade riskanalysen.

---

## 0. Sammanfattande omdöme

**Verktyget är en lågrisk-komponent ur dataskyddssynpunkt.** All bearbetning sker
lokalt i HR-handläggarens webbläsare. Ingen data lämnar enheten, och inget sparas
persistent. Indata minimeras till fyra obligatoriska fält. Till dem kommer valfri ålder (ADR-64), valfri
arbetsvärderingspoäng per befattning, valfri ansvarskod enligt AID och radens nummer i källfilen. Jämfört med molnbaserade verktyg
eller manuell Excel-hantering **minskar** verktyget snarare än ökar de tekniska
dataskyddsriskerna.

**Den största kvarvarande risken är inte teknisk utan organisatorisk:** så snart
användaren **exporterar** ett resultat (Excel/CSV/PDF/utskrift) lämnar uppgifterna
verktygets skyddade miljö. Hanteringen av dessa filer är arbetsgivarens ansvar.

Inga blockerande tekniska fynd. Restriskerna är **låga till medelhöga** och
hanteras med de organisatoriska åtgärderna i §8.

---

## 1. Behandlingens art, omfattning, ändamål och kontext (DPIA del 1)

| Fråga | Svar |
|---|---|
| **Ändamål** | Fullgöra arbetsgivarens skyldighet att kartlägga, analysera och åtgärda osakliga löneskillnader mellan kvinnor och män (diskrimineringslagens regler om lönekartläggning, lagrum.md) samt stödja EU 2023/970-relaterade moment. |
| **Art** | Statistisk analys av aggregerad och individuell lönedata i syfte att upptäcka könsrelaterade löneskillnader. Ingen profilering med rättsverkan för enskild; verktyget fattar inga beslut om enskilda. |
| **Omfattning** | En arbetsgivares anställda — typiskt tiotals till tusentals individer per fil. En körning per år. |
| **Kontext** | Körs lokalt på den personuppgiftsansvariges egen enhet. Ingen molntjänst, ingen extern part, ingen delning utanför enheten under själva bearbetningen. |

## 2. Personuppgifter som behandlas

Verktyget minimerar indata till **fyra obligatoriska fält per anställd** plus en
**valfri ålder** (rekommenderad, ADR-64), en **valfri arbetsvärderingspoäng** och en **valfri ansvarskod** (vitlista `TILLATNA_FALT`, verifierad i koden).
Poängen är en egenskap hos **befattningen** (arbetsvärderingens resultat), inte
hos individen, och tillför därmed ingen ny integritetsrisk:

| Fält | Roll | Integritetskänslighet |
|---|---|---|
| Månadslön | Subjekt för analysen | Hög (lön är integritetskänsligt) |
| Kön | Grunddimension (kvinna/man) | Diskrimineringsgrund — ingen särskild kategori av personuppgifter |
| Ålder (valfri, rekommenderad) | Kontrollvariabel; utan ålder körs analysen utan åldersjustering och fliken Ålder & karriär är låst (ADR-64) | Medel |
| AID-etikett (AID-kod och etikettnamn) | Gruppering. Högst 40 tecken efter koden behålls; texten maskeras inte (ADR-85), så ett namn som står i fältet följer med | Låg–medel — hög om uttaget har lagt namn i fältet; inläsningen varnar då (§6.4) |
| BAS-intervall | Kravnivå-proxy | Låg |
| Poäng (valfri) | Arbetsvärderingens krav-poäng per befattning (mått på kraven i likvärdigt arbete) | Ingen — befattningsattribut, ej individbundet |
| Ansvarskod enligt AID (valfri) | Grupperas i tre ansvarsgrupper (ledningsansvar, särskilt uppdrag, inget); prövar ansvar som tänkbart sakligt skäl. Läses bara om minst 95 % av värdena är giltiga; kolumnen *Ansvar* (ofta kostnadsställe) läses aldrig | Låg–medel — chefsansvar kan i små grupper peka ut en person; samma k-regel som övriga grupper (§6.5; ansvarsgrupperna i `docs/utveckling/k-troskeln.md` avsnitt 2) |
| Radnummer (`radnr`) | Radens nummer i källfilen; låter HR slå upp en person i *Personer att granska* och extremvärdesdetektorn (ADR-23) | Låg — ingen ny identifierare, men kopplar raden till källfilen |

AID-kod och etikettnamn (`aid`, `yrkeLabel`) härleds ur fältet för AID-etikett (`yrke`) och är inga nya
uppgifter.

**Klassificering:** Detta är **ordinära personuppgifter**, inte särskild kategori.
Dataskyddsförordningens särskilda kategorier är inte tillämpliga, eftersom underlaget inte innehåller några
sådana uppgifter: bara de godkända fälten läses in (§6.4), och den som tar ut filen ansvarar för vilka kolumner som
följer med. Namn inne i fältet för AID-etikett avvisas inte och maskeras inte; inläsningen varnar för dem (§6.4). *Men* — lön är integritetskänsligt, och uppgifterna är
könsuppdelade och kan i **små grupper vara identifierande** (re-identifieringsrisk,
se §7.B1). Kolumner med namn, personnummer och e-post samlas medvetet **inte** in; en fil med en kolumn för
personnummer eller namn avvisas (se §6.4); namn som uttaget lagt i fältet för AID-etikett läses däremot in som text (§7.B1c).

**Användarförfattad text:** HR kan skriva egna bedömningar i verktyget:

- status och anteckning per granskningsområde i Regler & praxis
- handlingsplanens fält per rad: sakligt skäl prövat, ansvarig, tidsplan och status. En egen rad som lagts
  till på fliken har också åtgärd och berörd grupp.
- redigerat struktur-narrativ
- skälet till en vald förklaringsmodell (högst 300 tecken). En text som liknar ett personnummer sparas
  inte från panelen (ADR-56).
- lönemånaden som skrivs ovanför tabellerna per AID-kod och BAS-intervall (högst 40 tecken, ADR-57)
- namnet på en egen tabell som lagts i rapporten från Tabeller och egna vyer (högst 80 tecken, ADR-52).

Texten lever endast i minnet: handlingsplanens fält i `state.handlingsplan`, förklaringsmodellen i
`state.forklaringsmodell` och lönemånaden i `state.lonemanad`, alla nollade av *Rensa all data*. Texten
saneras inte, eftersom det är användarens egna ord. Den lämnar verktyget enbart via användarinitierade utdata:
Word-utkast, utskrift och konfigurationsfil. Handlingsplanens fält följer också med i handlingsplanens Excel-fil,
och lönemånaden i Excel-filens fyra blad per AID-kod och BAS-intervall (se §6.6/6.8).
Den är avsedd att vara **gruppnivå-bedömningar** och därmed inte personuppgifter.
Om HR ändå skriver in uppgifter om enskilda blir innehållet personuppgifter. Det
omfattas då av samma hanteringskrav som exportfilerna (§8, punkt 1). Verktygets
riktlinje i gränssnitt och körguide: *skriv på gruppnivå — inga namn eller
personnummer*.

## 3. Roller och laglig grund

- **Personuppgiftsansvarig:** arbetsgivaren (organisationen) som genomför
  lönekartläggningen.
- **Personuppgiftsbiträde:** *inget.* All bearbetning sker lokalt på den ansvariges egen enhet.
  Ingen data överförs till verktygets upphovsperson eller någon tredje part, så ingen
  biträdesbehandling sker. Inget biträdesavtal
  (Art. 28) behövs för själva verktyget.
- **Laglig grund:** **rättslig förpliktelse** (art. 6.1 c med 6.3). Diskrimineringslagens regler om
  lönekartläggning och dokumentation (lagrum.md) ålägger arbetsgivaren att genomföra lönekartläggningen.
- **Tredjelandsöverföring:** ingen (ingen utgående trafik alls).

## 4. Dataflöde

```
Personalsystem ──(HR exporterar CSV/XLSX)──▶ HR:s enhet (disk)
                                              │
                                   (användaren väljer fil i verktyget)
                                              ▼
                            Webbläsarens minne (state.data) ── analys/render
                                              ▲
HR:s egna bedömningar ─(praxisanteckningar,──┘
(skrivs i verktyget)      handlingsplanens fält,
                          struktur-narrativ)
                                              │
                         (användaren klickar "Exportera"/"Skriv ut"/"Spara konfiguration")
                                              ▼
                            Lokal nedladdning (Excel/CSV/Word/PDF/konfig-JSON) ── disk
```

Hela kedjan är **lokal**. Det finns inget steg där data lämnar enheten via nätverk.
Indatafilen läses, minimeras och hålls i JS-minne tills sidan stängs eller
användaren rensar; detsamma gäller HR:s egna bedömningstexter. Utdatasteget
producerar lokala filer på användarens initiativ (se §6.6/6.8 och riskregistret).

## 5. Avsett bruk vs. ej avsett bruk

**Avsett:** stöd för HR-specialisten att identifiera *kandidater* för bedömning
(verktyget dömer inte), beräkna kostnader, planera löneöversyn och producera
underlag till den Word-skrivna rapporten.

**Demoläge (dataskyddspositivt):** verktyget kan utforskas med **syntetisk
exempeldata** (knapparna *stort demo* och *litet demo*) — utbildning och demonstration kräver alltså
ingen verklig lönedata alls. Demoläget märks med en tydlig banner, och varje fil och varje urklipp märks DEMODATA,
så att syntetisk data aldrig förväxlas med verklig analys (§6.6).

**Ej avsett / utanför avgränsningen (hanteras separat av arbetsgivaren):** statlig
rapportering (direktivets lönerapportering), könsneutrala lönestrukturer (direktivets art. 4 och 6),
individuella lönebeslut, samt rörliga lönedelar och andra fält än de godkända (§2).
Lönen ska läsas in heltidsomräknad; omräkningen görs i lönesystemet, inte i verktyget.

---

## 6. Tekniska skyddsåtgärder (verifierade mot kod och i webbläsare)

### 6.1 Ingen utgående trafik — exfiltreringsskydd ✔
- **CSP (meta-tagg):** `default-src 'none'; script-src <per-script SHA-256-hashar>;
  style-src <SHA-256-hashar>; style-src-elem <SHA-256-hashar>; style-src-attr 'none';
  img-src data: blob:; font-src data:;
  connect-src 'none'; form-action 'none'; base-uri 'none';`
  → webbläsaren blockerar all utgående anslutning (`connect-src 'none'`) och
  formulärpostning (`form-action 'none'`). **CSP:n har inget direktiv mot inbäddning
  i ram.** Webbläsare ignorerar `frame-ancestors` när CSP levereras via en meta-tagg,
  och skydd mot inbäddning i ram kräver ett HTTP-huvud, vilket en lokalt öppnad fil
  inte har. Risken är låg: filen öppnas från disk och publiceras inte på en webbplats
  som kan ramas in.
- **Navigering täcks inte av CSP.** Policyn stoppar anrop från skript, externa resurser
  och formulär. Men ingen CSP i en meta-tagg hindrar att sidan navigerar till en annan
  adress (en länk, eller `location` satt av ett skript). Verktyget har inga länkar ut och
  ingen kod som navigerar (kodläsning); det enda fönster det öppnar är utskriftsfönstret för handlingsplanens mall och
  checklistan, en tom sida utan skript (§6.6). Injicerad kod kan inte köras (nästa
  punkt). Skyddet mot den vägen är alltså skriptspärren, inte `connect-src`.
- **Hash-baserad `script-src` (ADR-9):** `script-src` listar de exakta SHA-256-hasharna för de fem
  inlinade skripten i stället för `'unsafe-inline'`. Skripten är PapaParse, SheetJS, D3, JSZip och
  verktygets eget skript.
  Det innebär att webbläsaren avvisar **både** injicerade inline-`<script>` och
  injicerade inline event-handlers (`onclick=…`). Hela klassen "fientligt
  CSV-innehåll körs som kod" är därmed tekniskt omöjlig, inte bara bortsanerad.
  `tools/bundle.mjs` beräknar hasharna per bygge; appens egna knappar använder delegerade
  lyssnare (inga inline-handlers).
- **Stilar (ADR-30):** `<style>`-element kräver en känd kontrollsumma
  (`style-src-elem`), och stilattribut i markeringen är förbjudna (`style-src-attr 'none'`).
  Verktyget har inga `style="…"` kvar, bara klasser, och uträknade mått sätts via CSSOM,
  som CSP:n inte rör. En injicerad `<style>` (den farligaste formen av CSS-injektion)
  och ett injicerat `style="…"` blockeras alltså. Webbläsarröktestet samlar varje CSP-överträdelse från varje sida
  och fönster det öppnar, utanför sidorna så att en omladdning inte nollar dem, och kräver noll under hela körningen
  (utom på sidan där provet framkallar dem med flit).
- **Tredjepartsbiblioteken** är låsta med kontrollsummor (`vendor/SHA256SUMS`, vaktas av
  `tests/sakerhet.test.js`), och CI-stegen är låsta på commit-SHA.
- **Statisk sökning:** **noll** verkliga `fetch`/`XMLHttpRequest`/`WebSocket`/
  `sendBeacon`/`Worker`/`importScripts` i app.js (de enda träffarna är förklarande
  dokumentationstext).
- **Inga externa resurser:** alla bibliotek (D3, XLSX, PapaParse, JSZip)
  buntas lokalt i HTML-filen — ingen CDN, inga externa URL:er. **Web Workers**
  blockeras också. CSP saknar `worker-src`, så `script-src` (bara de fem hasharna)
  gäller, och en worker från en `blob:`-URL avvisas (vaktas av webbläsarröktestet). Det är ett
  medvetet arkitekturbeslut (ADR-1).
- **Prövat i webbläsare:** webbläsarröktestet (`tools/browser-smoke.mjs`, vakterna i `tools/browser-smoke/rigg.mjs`)
  registrerar varje förfrågan från varje sida och fönster det öppnar. Det läser in demodata och egna testfiler,
  ritar alla flikar, bygger PDF-rapporten ur rapportmodellen, laddar ner Word-utkastet, ZIP-filen och diagrambilder,
  kopierar rapportunderlaget och diagramdata, öppnar utskriftsfönstret för handlingsplanens mall och checklistan och
  bakar in en organisationsfil. Övriga exportknappar (Excel, protokollet, EU-lönerapporten, handlingsplanens Excel,
  konfigurationsfilen m.fl.) klickas inte där; de prövas i jsdom. Röktestet kräver **noll** förfrågningar utanför den
  lokala filen och `data:`/`blob:`/`about:`-adresser. Ett anrop som CSP:n stoppar blir ingen förfrågan; det syns som
  en CSP-överträdelse, som också måste vara noll. Att vakten slår på en förfrågan som släpps igenom är inte prövat av
  något automatiskt prov. Röktestet prövar också att en arbetstråd ur en `blob:`-adress och ett injicerat skript, en
  `onclick` och en `<img onerror>` stoppas av CSP:n.

- **D3 7.9.2 (ISC)** ritar diagrammen (ADR-39) och är ett av de inlinade skripten, med egen hash.
  Sökning i `vendor/d3.min.js`: inget `localStorage`, `sessionStorage`, `setItem`,
  `document.cookie`, `eval(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` eller `Worker`. Filen innehåller **ett
  `new Function(`** (d3-dsv, radtolkaren i `d3.csvParse` m.fl.) och **fyra `fetch(`** (d3-fetch: `d3.json`,
  `d3.csv`, `d3.text` …) samt ett `new Image` (`d3.image`). Inget av dem körs när biblioteket laddas.
  Verktygets kod anropar ingen av de funktionerna (diagramkärnan använder skalor, former och DOM-val). Skulle
  de anropas stoppas de av CSP:n: `new Function` av `script-src` utan `'unsafe-eval'` och `fetch` av
  `connect-src 'none'`. Webbläsarröktestet kräver noll CSP-överträdelser.
- **PapaParse** (läser CSV-filerna) har ett `new XMLHttpRequest` (läget `download`, som hämtar en fil från en adress) och
  ett `new Worker` ur en `blob:`-adress (läget `worker`). Verktyget använder inget av lägena (`Papa.parse` i
  `32-filinlasning.js` får texten och varken `download` eller `worker`), och CSP:n stoppar båda (`connect-src 'none'`;
  en arbetstråd ur `blob:`, prövat i röktestet).
- **Diagramkärnans export (ADR-39):** PNG görs genom att den exporterade SVG:n läses som bild från en
  `data:`-adress och ritas på en canvas. Det sker inom `img-src data: blob:`, utan nätverk och utan ändring av CSP:n.
  SVG:n bär inga skript, händelseattribut, `id` eller yttre referenser (vaktas av test).

### 6.2 Ingen persistent lagring ✔ (med en notering)
- **Ingen kod skriver till lagringen.** Verktygets kod innehåller inga skrivningar. De fyra
  biblioteksfilerna (D3, SheetJS, PapaParse, JSZip) innehåller inget anrop till `setItem` och ingen
  `document.cookie` (sökning i biblioteksfilerna). Det är det
  egentliga skyddet. Webbläsarröktestet läser localStorage, sessionStorage och cookies på varje sida det öppnat, när
  sidan stängs och sist i körningen, och kräver att de är tomma.
- **Storage-tripwire som reserv** (`installeraLagringsspar`): den första koden i verktygets
  eget skript, som körs efter att de fyra biblioteken laddats. Den kastar när
  `Storage.prototype.setItem` anropas (localStorage och sessionStorage) eller
  `document.cookie` sätts. `removeItem`/`clear` spärras inte — de kan inte lagra något.
  **Spärren har inga undantag**, varken för nycklar eller för anropare. Den fångar också
  egenskapstilldelning (`localStorage.x = '…'`, `sessionStorage['x'] = '…'`). Fönstrets två lagringsobjekt är
  utbytta mot ombud som kastar vid varje tilldelning och egenskapsdefinition. Läsning, `removeItem` och
  `clear` går vidare. Cookie-spärren har inga undantag, och `BroadcastChannel` blockeras på samma sätt i `installeraLagringsspar`. Utanför spärren står IndexedDB och Cache API. Där är
  skyddet att ingen kod använder dem: det prövas vid granskningen, och linten fäller ett direkt anrop i
  verktygets egen kod (`eslint.config.js`, som även förbjuder `BroadcastChannel`; biblioteken i `vendor/` lintas inte). CSP:n stänger dem inte: inget direktiv i den
  begränsar lagring i webbläsaren. Den hindrar inte att något lagras, men att det skickas ut (`connect-src 'none'`).
  Webbläsarröktestet prövar inte att de är tomma.
- **Prövat i webbläsare:** skrivförsök med `setItem` och direkt tilldelning till localStorage och
  sessionStorage samt till cookie kastar. Efter hela röktestet är localStorage, sessionStorage och cookies tomma på
  varje sida.
- **IndexedDB / Cache Storage:** används inte av verktyget.
- **Webbläsarens autofyll-historik:** alla fält har `autocomplete="off"`, både sidans fasta fält vid start och
  varje fält som skapas medan användaren arbetar. Det gäller till exempel anteckningarna i Regler & praxis,
  handlingsplanens fält, Löneöversyns riktade rader och Tabeller och egna vyer. En observatör sätter attributet på
  fält som läggs till i dokumentet (`stangAutofyll`, `01-html-och-tillganglighet.js`). Då sparas inte
  organisationsnamn och anteckningar i autofyll-historiken, som kan synkas till leverantörens moln. Vaktas av `tests/dataskydd-app.test.js`,
  som ritar alla flikar och kräver attributet på varje fält.
- **Notering (utanför verktygets kontroll):** operativsystemets minnesväxling
  (swap) eller webbläsarens egen sidcache kan teoretiskt skriva minnessidor till
  disk. Mitigeras organisatoriskt (betrodd enhet; stäng fliken efter användning).

### 6.3 Inaktivitets- och rensningsskydd ✔
- "Rensa all data"-knapp (med bekräftelsefråga) tömmer `state` omedelbart: det byggs om ur startvärdena
  (`nyttTillstand`), och bara sessionens inställningar står kvar. Varje del släpper sina egna minnen, öppna dialoger
  stängs, och sidan återställs till dokumentet som det var vid start, så att inget som ritats efter starten står
  kvar, oavsett id. Diagrammen ritas av diagramkärnan (ADR-39) och rensas genom ritarens register `_rfRensaAlla`:
  figuren på behållaren, lyssnare och verktygstipsets text, också när behållaren lämnat dokumentet.
- Inaktivitetstimern rensar sessionen automatiskt efter 90 minuter (standard;
  30, 60, 120 minuter eller av under *Vad lagras?*), via **samma** rensningsväg
  (`_rensaAllData`) men utan bekräftelsefråga. Varning och möjlighet att förlänga visas en
  minut innan. Tiden räknas på klockan, också medan datorn sover: en dator som öppnas efter att tiden gått rensas
  inom 15 sekunder, eller direkt när någon rör musen eller tangentbordet. Organisationspaketet kan låsa tiden (5–120 minuter; läget av kan inte låsas,
  ADR-47). Rullistan står då på värdet, och `sattInaktivitetstid()` tar inte emot något annat.
  *Rensa all data* häver låsningen tillsammans med paketet.
- **Vaktas av en invariant** (`tests/dataskydd-app.test.js`): demot läses in, alla flikar ritas, dialogerna
  öppnas, och ett sökord, ett urval, en riktad rad, ett sparat scenario och en avbockning i Att göra läggs till. Sedan
  körs rensningen, både med knappen och efter en tid utan aktivitet, och fönstret jämförs med ett nytt fönster:
  dokumentets text och attribut per element, formulärfältens värden, `state` och appens minnen på toppnivå ska vara
  lika, utom en kort lista med räknare och uppslag som testet namnger. Ny inläsning ritar upp allt igen.
  Knappen prövas också i en riktig webbläsare: röktestet öppnar alla flikar, klickar *Rensa all data* och kräver att
  menyn, statusraden och lönefilskortet står som i en nyöppnad sida, och att demot sedan går att läsa in igen.
- Vid fliksstängning försvinner allt minne (ingen persistens).

### 6.4 Uppgiftsminimering & inläsningskontrollen ✔
- **Var koden bor:** vitlistan och kolumnvalet (`TILLATNA_FALT`, kolumnuppslaget, ansvarskolumnen), tolkningen av
  värdena — talen, kön, BAS, saneringen av AID-etiketten, kärnan i `minimeraLonerad` (`minimeraRad`,
  `tolkaLonerad`) — och `hittaKansligaKolumner` är rena funktioner i `src/lib/inlasning.js`, utan tillstånd och utan
  klocka. Kolumnmappningen, importprofilen, den godkända ansvarskolumnen och året som ett födelseår räknas mot skickas
  in av appens tunna adaptrar (`hamtaFalt`, `minimeraLonerad` m.fl. i `src/app/03-hjalpfunktioner.js` och
  `src/app/06-uppgiftsminimering.js`). Reglerna prövas i `tests/inlasning.test.js`, adaptrarna och hela filer i
  `tests/inlasning-app.test.js`.
- **Fältvitlista** (`TILLATNA_FALT`): endast BAS, AID-etikett, lön och kön, samt valfri ålder
  (ADR-64; saknas kolumnen blir åldern 0 på varje rad och betyder *saknas*), valfri arbetsvärderingspoäng (befattningsattribut) och valfri ansvarskod enligt AID
  (ADR-33) läses in. Kolumnen *Ansvar* (ofta kostnadsställe) läses inte in (se avgränsningen i
  `docs/utveckling/mal.md`).
  **Under inläsningen ligger hela filen i minnet** — som byte, som avkodad text och (för
  CSV) uppdelad i rader; Excel-filer som ett helt blad. Fälten plockas ut rad för rad, och
  filens övriga innehåll släpps när inläsningen är klar. (Gränsen på högst 50 råa
  rader i minnet gäller de tolkade radobjekten — samplet för inläsningskontrollen — inte filens text.)
  Övriga kolumner i filen ignoreras. Därtill sparas radens nummer i källfilen
  (`radnr`), som hålls som en `Symbol` på råraden och därför varken syns för
  inläsningskontrollen eller läses som kolumn (ADR-23). Verifierat: fälten i
  minnet är exakt `aid, alder, ansvarsgrupp, ansvarskoder, bas, kon, lon, poang, radnr, yrke,
  yrkeLabel` (`ansvarskoder` och `ansvarsgrupp` är tomma när kolumnen saknas).
- **Storleksgräns för inlästa filer** (`FIL_MAX` i `src/lib/installningsgranser.js`): lönefilen högst 50 MB,
  ställningstagandet och jämförelsestatistiken 20 MB, konfigurationsfilen och organisationspaketet 5 MB. Storleken
  prövas innan filen läses, och en större fil avvisas med ett besked om gränsen; det som redan var inläst står kvar.
- **Alla BAS-intervall ingår (ADR-21, upphävd 2026-10):** även chefsnivåerna K och uppåt läses in
  och analyseras. Små intervall skyddas som alla andra grupper av minsta gruppstorlek vid export.
- **Inläsningskontrollen** (`hittaKansligaKolumner`, ADR-110): skyddet ligger i vad verktyget läser in — bara de
  godkända fälten behålls, och allt annat i filen ignoreras. Kontrollen är ingen fullständig genomsökning efter
  personuppgifter, och den som tar ut filen ansvarar för vilka kolumner som följer med. Den **avvisar** lönefilen, i
  både CSV- och Excel-vägen, på två tydliga tecken på ett uttag som inte är gallrat enligt instruktionen, så att
  användaren rättar uttaget: en kolumn för **personnummer** och en **namnkolumn**. Lönefilen är den enda filen med en
  rad per person. Personnummer känns igen på rubriken (*Personnummer*, *Personnr*, *Social security*, och *PNR* och
  *SSN* bara som hela ord, inte *Adressnr*) eller på värdena: minst tre i personnummerformat, med giltig månad och dag,
  i **50 rader spridda jämnt över filen** (var ⌈n/50⌉:e rad, `_pnrSampelSteg`; den strömmande CSV-vägen samlar
  raderna under läsningen och kontrollerar när filen är läst). Namnkolumnen känns igen bara på rubriken (*Förnamn*,
  *Efternamn*, *Namn*, *Fullname*, *Name*). Rubriken normaliseras (gemener, å/ä/ö → a/a/o), så att *Förnamn* och
  *Fornamn* båda känns igen. Personnummer i bara några få rader kan gå förbi samplet; kolumnen läses då ändå inte in.
  Rubrik- och värdeprov i `tests/inlasning.test.js`, filprov i `tests/inlasning-app.test.js`, bland dem en fil med
  personnummer först från rad 200 i CSV och Excel.
  Webbläsarröktestet har ingen fil med personnummer; avvisningen prövas i jsdom (filproven ovan). **Filerna med lönepolitiskt ställningstagande och
  jämförelsestatistik kontrolleras inte av inläsningskontrollen.** Från dem läses bara godkända
  kolumner med gruppvärden in (BAS, AID, percentiler, median, antal, andel kvinnor), och övriga kolumner lämnas.
  BAS- och AID-värdena saneras på samma sätt som lönefilens (tecknen `< > " ' &` tas bort,
  `_utanHtmlTecken`), och talen läses som tal.
  Det finns **ingen inbyggd referens** (ADR-28). Ställningstagandet och statistiken läses
  in som egna filer eller ur ett **organisationspaket** (JSON). Paketet valideras mot en lista över godkända fält:
  organisation, utgivare, datum, benämningar, organisationstyp, PO-påslag, period, minsta gruppstorlek, valet av
  jämförelseetiketter i likvärdigt arbete, de tre låsningarna i ADR-47, aggregatrader, rapportens recept (egna tabeller
  och avsnittet per BAS-intervall, utan tal, ADR-52) och importprofiler (bara rubriknamn). Valideringen tar bort tecknen `< > " '` ur textfälten, slår ihop blankstegen och kortar dem till 200
  tecken (`&` står kvar i ett namn som *Exempelbolaget & Co*; `esc()` vid visning skyddar). Den avvisar filer över 5 MB, och hela paketet om ett textfält liknar ett personnummer. Ett ogiltigt värde i en låsning
  utelämnas med en varning (`_lasningar` i `src/lib/organisationspaket.js`). Referensens och statistikens
  namn och källa följer med i exporterna. Paketet lagras aldrig i verktyget. Demoläget har
  en påhittad referens, och det stora demot också påhittad jämförelsestatistik (`statistikKalla` `'demo'`); båda
  tas bort när en lönefil läses in.
- **Fältet för AID-etikett saneras på tecken, inte på namn** (`_stadaYrkesfalt`): AID-koden behålls, tecknen
  `< > " ' &` tas bort ur etiketten och etiketten kortas till 40 tecken. Ingenting i texten maskeras (ADR-85): ett
  namn som uttaget lagt i fältet visas i tabellerna och följer med i exporterna. En grupp heter efter texten på flest
  av dess rader (`namnrader`, ADR-89), så ett namn på en enstaka rad blir inte gruppens namn när etiketten står på
  fler; det står ändå kvar på personens rad, och en grupp där namnet står på flest rader heter efter det. Prövat i
  `tests/grupp-aid-kod.test.js`. `_normaliseraBas` tar bort samma tecken
  ur BAS-värdet. Vad skydden gör och inte gör står samlat i [`dataskydd.md`](dataskydd.md) avsnitt 2.
- **Varningen för personnamn i fältet för AID-etikett** (`yrkeNamnNyckel` och `sallsyntaNamnrader` i
  `src/lib/inlasning.js`): en rad räknas när texten efter koden har ett namnmönster (två eller fler versalinledda ord i
  rad, eller "Efternamn, Förnamn" i Versal-gemener eller versaler) och samma text, utan hänsyn till skiftläge och
  blanksteg, står på högst två rader i filen. En etikett med versal på två ord ("Sjuksköterska Natt") återkommer på
  många rader och varnar därför inte. Varningen står i förhandskontrollen, i inläsningsrapporten och i Att göra, med
  antal rader och högst fem radnummer, aldrig texten; den stoppar inte inläsningen. Räknaren per text finns bara
  under inläsningen och töms när filen är läst, avvisad eller inte gick att läsa; kvar i minnet blir antalet och
  radnumren. **Upptäcks inte:** namn i gemener, ett ensamt namn ("Andersson"), blandad form ("ANDERSSON, Anna") och
  ett namn som står på tre eller fler rader. Prövat i `tests/inlasning.test.js` och genom appen i
  `tests/namn-i-yrkesfaltet.test.js` (CSV och Excel).
- **Utdatakodning:** `esc()` escapear `& < > " '` och är därmed säker även i attributkontext
  (regressionstester i `tests/sakerhet.test.js`).
- **Förhandskontrollen av lönefilen visar de tio första raderna bara på skärmen.** Varje rad har fem till sju
  fält: BAS, AID-etikett, lön, ålder och kön, och poäng och ansvarskod när de finns. AID-etiketten är som den
  sparats efter saneringen ovan; dess råvärde sparas inte. Filens råvärde är kortat till 24 tecken och ligger i
  `state.forhandskontroll` för sessionen. Raderna ingår inte i någon export, i Att göra-punkterna, i
  rapportunderlaget eller i konfigurationsfilen (k-invariantsviten, `tests/ktroskel-invarianter.test.js`).
  Rensa all data tömmer dem. En fil som väntar på *Läs in* (inställningen *Stoppa och visa förhandskontrollen
  innan inläsning*) räknas som data i minnet. Rensa all data släpper den även när inget underlag är inläst, och
  rensningen vid inaktivitet är igång under väntan. *Vad lagras i minnet* säger att en fil väntar. Förhandskontrollens
  varningar står i Att göra och följer med dess CSV. De bär antal och aldrig löner eller åldrar ur filen; två av dem
  bär också högst fem radnummer, så att raderna går att hitta i filen: personnamn i fältet för AID-etikett (ovan) och
  ålder utanför 16–75 år (`src/lib/forhandskontroll.js`, prövat i `tests/forhandskontroll.test.js`).

### 6.5 Minsta gruppstorlek ✔
Här står regeln, undantagen och vad skyddet inte gäller. Den gällande lydelsen, med varje utdata och dess vakt, står i
`docs/utveckling/k-troskeln.md` (avsnitt 1–11) och `docs/utveckling/skydd.md` S4. Undantagen och avstegen nedan står
där som en lista i avsnitt 4, under samma namn och med hur vart och ett är byggt; här står vad de innebär för risken.

- **Regeln gäller det som lämnar verktyget (ADR-51).** Inget som lämnar verktyget redovisar ett lönemått för en grupp,
  eller ett könsuppdelat lönemått för ett kön, med färre personer än tröskeln. På skärmen visas alla grupper: den som
  arbetar i verktyget har redan lönefilen. Det som lämnar verktyget — filer, verktygets egna utskrifter (PDF-rapporten,
  handlingsplanens mall och checklistan), urklipp och bilder — ritas och räknas i ett exportläge med den inställda tröskeln, och knappen *Som i exporten* visar skärmen i samma läge. En grupp
  under tröskeln får ingen rad och namnges i en not; är bara könsuppdelningen för liten står gruppens samlade median
  utan könsjämförelse. Könsuppdelade mått kräver tröskeln för varje kön.
- **Tröskeln är en inställning (ADR-38).** Standardvärdet är 10. Användaren kan ändra värdet under **Inställningar**
  (heltal 3–1 000, ADR-102), och inget lagras mellan sessioner. En sänkning kräver bekräftelse, också när värdet kommer ur en
  konfigurationsfil eller ett organisationspaket, och ger en varning som inte går att stänga. Värdet står i
  metodbilagan, i diagramdata och i tabell-CSV, och under 10 står meningen "Tröskeln är sänkt från standardvärdet 10."
  dessutom på det som kan spridas för sig (`docs/utveckling/k-troskeln.md` avsnitt 6–7).
- **Skyddet gäller lönemått (ADR-70).** Antal och andelar, också per kön, omfattas inte utöver de beslutade golven
  nedan. Ett exempel är könsfördelningen per lönekvartil i Lönestruktur och EU-lönerapporten: den utgår bara när ett
  kön har färre personer än tröskeln i hela urvalet, och annars står antal och andel per kön i varje kvartil, också när
  en kvartil har ett fåtal av ett kön. Den som gör kartläggningen ansvarar för vad som lämnas ut (§8, punkt 4).
- **En median kan vara en enskild persons lön.** I en grupp med udda antal personer är medianen lönen för den som
  ligger i mitten. Skyddet vilar på att mottagaren inte vet vem i gruppen det är: gruppen har minst lika många personer
  som tröskeln, och det som lämnar verktyget säger inte vem som har vilken lön.
- **Skyddet gäller en fil i taget (ADR-92).** Ett lönemått får inte gå att räkna fram genom att dra ifrån inom samma
  fil. Det som går att räkna fram genom att kombinera flera filer ur samma underlag skyddas inte, och ZIP-exporten
  räknas som sina delar. Det är ett beslut, inte en lucka: att stänga det skulle dölja lönemått för stora grupper för
  en enda persons skull.
- **Webbläsarens egen utskrift av en flik visar skärmen (ADR-109).** Utskrift ur webbläsarens meny (Ctrl+P) skriver
  ut den öppna fliken som den står på skärmen: utan tröskel och utan stämpel, med alla grupper. Verktyget fäller bara
  ut hopfällda avsnitt. Det är en känd gräns, som en skärmbild: skärmen är användarens, och det som ska delas tas ut
  med verktygets egna exporter, till exempel PDF-rapporten. Den som skriver ut en flik ansvarar för papperet (§8).
- **Medvetet undantag 1 — Likvärdigt arbete i sin flik** (`docs/dataskydd/dataskydd.md` §3, undantag 1).
  Likvärdighetsanalysen tillämpar inte tröskeln på nivån AID-etikett: lagen kräver att kvinnodominerat arbete prövas
  också när gruppen är liten. Fliken och dess egen Excel- och CSV-export visar kandidatparen med antal, andel kvinnor,
  medianlön och skillnad också när en grupp är under tröskeln, och resultaten hanteras konfidentiellt (§8). Utanför
  fliken utelämnas par med en grupp under tröskeln, och antalet anges.
- **Medvetet undantag 2 — Tabeller och egna vyer med rutan (ADR-14).** Exporten utelämnar grupper och kön under
  tröskeln, om inte användaren kryssar i att ta med dem. Rutan är undantaget, och antal följer alltid med.
  Organisationspaketet kan stänga av rutan (ADR-47). Skydd mot att räkna fram en liten grupp ur två urval byggs inte.
- **Medvetet undantag 3 — Personer att granska (ADR-23).** Panelen i Lika arbete visar enskilda personer med kön,
  ålder, AID, BAS, lön, förväntad lön och filens radnummer, som kopplar raden till källfilen. Panelen har inga
  exportverktyg, ingår inte i någon export och döljs vid utskrift. Detsamma gäller extremvärdeslistan i *Underlagets
  kvalitet*, som visar enskilda löner med radnummer.
- **Diagram med en punkt per person (ADR-48).** ZIP-exporten och utskriftens *Komplett rapport* bär bilder av Ålder &
  karriärs diagram med en punkt per person i grupper och kön som når tröskeln (§6.6). Bilderna av Tabeller och egna
  vyers individpunkter, punktsvärm och regnmoln har på samma sätt en punkt per person (diagrammets egen export, och
  ZIP-filen när vyn är ritad). Text ur fältet för AID-etikett står i bildens förklaring som i lönefilen (ADR-85).
  Filerna hanteras som personuppgifter (§8, punkt 1).
- **Egna riktade rader i Löneöversyn (ADR-38).** En rad som användaren själv lägger på en grupp under tröskeln visar
  sitt belopp, också i summorna och i Excel-exporten; för en ensam person och ett påslag i procent är beloppet
  personens lön gånger procentsatsen. Raden får en not, och filen hanteras som personuppgifter (§8). Rader som
  verktyget föreslår ur kandidatparen omfattas inte (ADR-69).
- **Golven (ADR-38, ADR-57).** Skattningarna, bland dem regressionen per BAS, Blinder-Oaxaca, livscykelmodellen och
  Personer att granska, kräver 10 på skärmen och i det som lämnar verktyget det högre av tröskeln och 10 (ADR-103); de
  följer alltså inte med nedåt, och en höjd tröskel hindrar inte analysen på skärmen. Fasta golv står kvar
  enligt beslut: huvudregressionen i Lönestruktur kräver 5 kvinnor och 5 män, Prioriteringens motivering om medelålder
  3 av varje kön (en ålder, inget lönemått) och Löneöversiktens rader per AID-etikett 5 personer.
  **Tabellerna per AID-kod och BAS-intervall** utom *Lika arbete AID x BAS* (som har Lika arbetes grupper och regler,
  ADR-90) ger en grupp en rad med antal från 5 personer, utan lönemått, och mindre grupper namnges i en not.
  **Könsfördelningen per BAS-intervall** ger på samma sätt ett intervall en rad med antal från 5 personer, utan
  lönemått. Tabellerna är arbetsgivarens kartläggning av alla grupper, och lagen kräver att också små grupper
  analyseras. Lönelägets avsnitt mot ställningstagandet redovisar en grupp från 5 personer upp till tröskeln med bara
  antal (`docs/utveckling/k-troskeln.md` avsnitt 4–5).
- **Vad som inte vaktas.** Skyddet vaktas av en invariant som letar efter de små gruppernas lönevärden i flikarna och
  exporterna, och av ett differensprov på samma utdata (`docs/utveckling/k-troskeln.md` avsnitt 9–11). Invarianten
  prövar inte antal och andelar, undantagen ovan, innehållet i bilder, Ålder & karriär med ett valt BAS-intervall (som har
  egna tester) eller exporterna vid tröskeln 5. Differensprovet ser bara differenser inom en tabell och
  mellan blad som deklarerats för det, inte medianer och percentiler, inte härledningar som kräver uppgifter utanför
  filen och aldrig två filer mot varandra. En ny export prövas bara om den läggs till i testriggen; att varje väg ut i
  källan finns med i provet för demomärket prövas (`docs/utveckling/k-troskeln.md` avsnitt 9).
- **Kända gränser som följer av besluten.** De står med vakterna i `docs/utveckling/k-troskeln.md` avsnitt 11:
  medianer för grupper som överlappar (en AID-etikett och dess BAS-intervall) differensskyddas inte; villkor på
  grupper i Tabeller och egna vyer prövas också mot grupper under tröskeln innan de utelämnas, så att två exporter med
  olika villkor kan säga något om en utelämnad grupp (ADR-14); markeringen, sökningen och Att göra namnger grupper under
  tröskeln på skärmen; konfigurationsfilen bär användarens texter (§6.8); och när en lönefil byts mot en ny utan
  *Rensa all data* står handlingsplanens fält och skäl, klarmarkeringarna i Att göra och ögonblicksbilden i *Spara och
  jämför år* kvar, eftersom de är användarens arbete.

### 6.6 Lokala exporter & utskrift ✔
- Excel/CSV/JSON-export via `Blob` + `<a download>` (`laddaNer`; arbetsböckerna via SheetJS `XLSX.writeFile` och
  diagrambilderna via en egen länk med en `data:`-adress) — lokal nedladdning, ingen uppladdning. PDF-rapporten skrivs ut ur sidan själv (`window.print()` på en dold utskriftsyta, `#print-report`,
  som töms av *Rensa all data*). Handlingsplanens mall och checklistan skrivs ut via lokalt
  `window.open`/`document.write` (about:blank, inga skript, inga nätverksanrop). Handlingsplanens Excel-fil,
  utskriften av mallen och Word-utkastets åtgärdstabell bär det som fyllts i på fliken (användarförfattad text, §2).
- **Verktygets egna utskrifter och webbläsarens utskrift skiljer sig.** PDF-rapporten, handlingsplanens mall och
  checklistan ritas i exportläget med tröskeln. Webbläsarens egen utskrift (Ctrl+P) av en flik är skärmen, i
  skärmläget utan tröskel och stämpel; verktyget fäller bara ut hopfällda avsnitt före utskriften (`_utskriftFore` i
  `src/app/60-utskrift.js`). Det är en känd gräns (§6.5, ADR-109).
- **De fyra samlade exporterna har var sin uppgift:** Word-utkastet är rapporten och Excel-filen
  underlaget. PDF-rapporten är en låst kopia av Word-utkastet, ritad ur samma rapportmodell så att de två inte kan
  säga olika saker. ZIP-filen är allt: Word-utkastet, Excel-filen och bilder av diagrammen. Vid varje knapp
  står ett **förhandsbesked** om vad filen innehåller och vad den utelämnar (till exempel grupper under tröskeln).
- **Bladet *Referenser*** i Excelfilen (och i ZIP-filens Excelfil) byggs i exportläget ur samma rader som
  överblicken i Löneläget. Grupper under tröskeln får ingen rad (§6.5; Löneläget i `docs/utveckling/k-troskeln.md` avsnitt 2).
- **De fyra bladen per AID-kod och BAS-intervall** (*Lika arbete AID x BAS*, *Likvärdigt arbete*, *Hierarkisk
  jämförelse* och *Analys på individnivå*) finns i Excelfilen med alla flikar och i ZIP-filens Excelfil, och det
  första också som blad 2a i protokollet för gemensam lönebedömning (ADR-93). De byggs i exportläget enligt §6.5. Lönemånaden från Inställningar (användarens fritext, §2) står på raden ovanför tabellen, och vald
  definition av kvinnodominerat (*Mer än X %* eller *X % eller mer*) i bladet *Metodik*. Samma tabeller har Kopiera och CSV i flikarna
  (ADR-57).
- **Kvartilfördelningen (EU-måtten)** i Lönestruktur och EU-lönerapporten redovisar bara gränserna mellan
  kvartilerna. En gräns är mittpunkten mellan den lägre kvartilens högsta och den högre kvartilens lägsta lön.
  Kvartilernas yttre löner redovisas aldrig, eftersom de för Q1 och Q4 är organisationens lägsta och högsta enskilda
  lön (§11).
- **Exportgrinden:** ingen export läser en tabell eller ett diagram ur en flik som är ritad
  med en äldre tröskel. När tröskeln ändras ritas bara den flik som syns om; övriga töms och ritas på nytt när de
  öppnas eller när en export behöver dem.
- **Word-utkastet**: redigerbar `.docx` (Office Open XML, packad med JSZip och
  nedladdad som lokal `Blob`; ADR-37). Den innehåller verktygets fynd **och användarens
  bedömningar i Regler & praxis**. Den innehåller också rapportmodellens diagram över grupper som bilder
  (`RM_DIAGRAM`, nedan). Filens metadata anger titel och "Öppen lönekartläggning" som
  skapare, inga namn. Demodata märks DEMODATA i både innehåll och filnamn.
- **Demomärkning av övriga exporter:** varje fil får `DEMO_` i filnamnet (även inuti ZIP-exporten), och innehållet
  börjar med märket DEMODATA: Excel-filernas första blad, CSV-filernas första rad, fotraden
  i diagrambilderna (också ZIP-filens), urklippet, rapportunderlagets block och utskriften av handlingsplanen och
  checklistan (`docs/utveckling/exporterna.md` §1). Provet för demomärket kräver att varje väg ut i källan har prövats.
- **Exportmeny på alla diagram**: PNG/SVG (bild) och diagramdata (CSV/urklipp). Undantaget är en behållare
  som är märkt utan export, med ett uppräknat skäl i `EXPORT_SKAL` (`src/lib/figur.js`): Personer att
  granskas diagram (ADR-23).
  Ingen exportväg — meny, bild, diagramdata, ZIP, rapportunderlag, utskrift — tar med ett märkt diagram.
  Vissa diagram har en punkt per person: spridningsdiagrammen lön mot ålder i Ålder & karriär, märkta
  `individer` i figuren. För dem är diagramdatan **en rad per person** (lön, kön, ålder eller grupp). Färglagt
  efter AID-etikett är texten ur fältet serienamn, och ett urval på AID-etikett står i raden om urvalet, som texten
  står i lönefilen (ADR-85). Filen säger det på rad 2: "Filen innehåller en rad per person (lön, kön, ålder
  eller grupp) och ska hanteras som personuppgifter. Text ur fältet för AID-etikett kan följa med som den står i
  lönefilen." (beslut 2026-10-16). Lådorna i Tabeller och egna vyer (individpunkter, punktsvärm, regnmoln) bär i
  diagramdatan bara statistik per grupp, aldrig individer; bilden av dem ritar varje persons lön som en punkt i grupper
  och kön som når tröskeln (ADR-48). Sådana filer ska hanteras som personuppgifter (§8, punkt 1).
- **Diagrammens urval** (filterraderna ovanför diagrammen: knappar per BAS-intervall och andra kategorier, fälten
  Minst och Högst för ett tal som antal personer i gruppen, och hopfällda listor för AID-etikett och huvudområde) döljer
  märken och ändrar inget tal i texten eller tabellerna. Diagrammets egen exportmeny (PNG/SVG) kan visa samma urval
  och säger det då i fotraden ("Urval i diagrammet: utan BAS A"); diagramdatan har alla rader och samma rad.
  Ett undantag från att inget räknas om: i *Lön mot ålder* räknas trendlinjerna per kön, deras konfidensband och
  trenden för hela urvalet om ur de punkter som syns när ett filter är aktivt. En linje räknas bara ur minst så många
  synliga punkter som tröskeln (`minN = kTroskel()`); annars ritas den inte, och noten och exportens fotrad säger
  det. Trädkartan i Lönestruktur läggs om ur de synliga grupperna utan att något tal ändras. Rapporten, Word, PDF,
  utskriften, ZIP-filen och rapportunderlaget är alltid fullständiga, och urvalet sparas inte i konfigurationsfilen.
- **Räkna för** (raden ovanför fem sammanfattande diagram: lådorna och histogrammet per kön i Ålder & karriär,
  löneskillnaden per åldersgrupp, och percentilerna och kvartilerna i Lönestruktur) räknar om hela diagrammet för
  en del av underlaget: ett huvudområde, en åldersgrupp, en AID-etikett eller ett BAS-intervall, en sak i taget. Det är ny
  utdata, eftersom diagrammets egen exportmeny bär det omräknade diagrammet (bilden med "Räknat för: …" i fotraden
  och diagramdatan med samma rad). Här finns en spärr: ett val görs bara när både urvalet och resten av
  underlaget har inga eller minst tröskelns antal kvinnor och inga eller minst tröskelns antal män, så att hela
  underlaget minus urvalet inte så lätt ger en liten grupp. Spärren är ingen garanti mellan filer, eftersom skyddet
  gäller en fil i taget (ADR-92); den som gör kartläggningen ansvarar för vad som exporteras. En grupp som själv är för liten går inte att välja. På skärmen
  är tröskeln 1 (ADR-51); i exportläget prövas valet mot den inställda tröskeln, och ett val som då bryter regeln
  släpps så att diagrammet visar hela underlaget. Rapporten, utskriften, ZIP-filen och rapportunderlaget ritar
  alltid hela underlaget. Valet minns per diagram under sessionen och sparas inte i konfigurationsfilen. Vaktas av
  `tests/diagramurval.test.js` och I6 i `tests/ktroskel-invarianter.test.js` (precis under och precis över
  regeln i exportläget). Inte prövat: innehållet i bilden, som för övriga diagrambilder.
- **Alla diagram** (underfliken i Tabeller och egna vyer, `74-alla-diagram.js`) skapar ingen ny utdata, men är en ny
  väg till diagrammens exportmeny. Varje diagram där är en kopia av ett diagram i en annan flik, ritad ur källans figur
  (`ut-diagram-<källans id>`), med egna filter och egen meny. Urvalet är detsamma som ZIP-filens (`diagramUrval`): bara
  diagram som är ritade, har något att visa och får lämna verktyget, och inte de som fliken döljer. En export ur
  kopians meny går genom exportgrinden till källan: källans flik ritas i exportläget och kopian får källans figur innan
  något läses, så att filen är densamma som ur källan, med källans stämpel om ett undantag (Likvärdigt arbete).
  Kopiorna följer inte med i ZIP-filen, och rapporten, utskriften och rapportunderlaget hämtar sina diagram med namn.
  k-invariantsviten prövar varje kopias diagramdata och kräver att den är källans, rad för rad.
- **Rapportunderlag via urklipp (ADR-20):** aggregerade faktastycken, tabeller och diagram kopieras
  för att klistras in i organisationens egen rapportmall. Blocken följer samma k-regel som Lika
  arbete, och kandidatpar med en grupp under tröskeln redovisas inte. *Kopiera alla avsnitt*
  kopierar samma k-skyddade block som de enskilda kopieringsknapparna. Det som kopieras
  ligger i operativsystemets urklipp. Urklippet kan synkas utanför datorn av operativsystemet
  eller av en urklippshanterare (Windows molnurklipp, Apples universella urklipp). Organisationen
  bör stänga av sådan synkning på de datorer som används (§8, punkt 7).
- **Formelskydd (ADR-15)**: i CSV-filer och urklipp får textceller som börjar med
  `=`, `+`, `-`, `@`, tabb eller vagnretur ett inledande `'`. Då kan en fientligt utformad lönefil
  inte få Excel att köra en formel. En tabb eller radbrytning i en cell blir mellanslag i urklippet, så att texten
  efter den inte börjar en ny cell förbi skyddet. Tal lämnas orörda; `.xlsx`-exporten skriver
  text som textceller och neutraliserar dessutom användarförfattade fritextfält (som handlingsplanens rader och kommentarer) med `neutraliseraCell`.
- **Export-känslighetsnotis**: efter en sparad fil visas en påminnelse om
  förvaringsdisciplin (behörighetsstyrd disk, ej okrypterad e-post). Notisen säger att filen innehåller
  lönedata och ska hanteras som personuppgifter; den lovar inte att filen bara innehåller aggregat. Den visas efter
  varje fil som bär lönedata: CSV-filerna, varje Excel-fil, ZIP-filen, Word-utkastet, diagrambilderna och (med egen
  text) konfigurationsfilen.
- **Exporter som hör till ett undantag säger det:** de bär tillägget "Den här filen kan även innehålla
  grupper under tröskeln (undantag: …)". Det gäller likvärdighetsexportens CSV och metodblad och diagramdata
  från fliken Likvärdigt arbete. Det gäller också tabell-CSV:n, urklipp och diagramdata från Tabeller och egna
  vyer när rutan för små grupper är ikryssad. Diagramdata från diagram med en
  punkt per person bär raden om minsta gruppstorlek och raden om att filen innehåller en rad per
  person (ovan).
- **Bilder med enskilda personers löner i sammansatta utdata:** **ZIP-exporten** innehåller bilder av alla
  ritade diagram från alla flikar. Bland dem finns spridningsdiagrammen lön mot ålder (en punkt per anställd),
  de små multiplarna per BAS-intervall och låddiagrammet per kön, och Tabeller och egna vyers diagram när vyn är ritad
  med individpunkter, punktsvärm eller regnmoln (§6.5). Lådan ritas bara för ett kön som når
  tröskeln (§6.5). ZIP-filen är alltså inte enbart aggregat. Spridningsdiagrammens bilder innehåller inga
  punkter för personer i grupper under tröskeln, eller vars kön är under tröskeln i gruppen. Låddiagrammets
  avvikare är kvar som enskilda löner utan AID-etikett. **Word-utkastet och rapportens avsnitt innehåller inga diagram
  med en punkt per person.** Båda ritas ur rapportmodellen, vars diagram (`RM_DIAGRAM`) alla visar grupper.
  Det är kvoten per BAS-intervall, könsfördelning, lönekvartiler, oförklarad löneskillnad per BAS,
  kandidatparen, trattdiagrammet över AID-etiketter, löneskillnaden per åldersgrupp och fördelningen i
  lönespannet per kön. **Utskriftens mall *Komplett rapport*** (hela dokumentationen) lägger till bilagor med
  flikarnas tabeller. Där finns också bilder av Ålder & karriärs spridningsdiagram, låddiagram och
  täthetsdiagram. De kortare urvalen (ledningsbrief, facklig dialog) gör det
  inte. **Beslut 2026-10-16 (ADR-48):** bilderna följer med i ZIP-exporten och i Komplett
  rapport. Punkterna följer tröskeln som ovan, text ur fältet för AID-etikett står i förklaringen som den står i
  lönefilen när spridningsdiagrammet är färglagt efter den (ADR-85), och filerna hanteras som personuppgifter (§8, punkt 1).
- **Vyerna per BAS-intervall, trattdiagrammet och fördelningarna per kön** följer tröskeln för varje kön:
  - Översikten per BAS-intervall (skärm, Word, PDF) har bara rader där båda könen når den.
  - Trattdiagrammet har en punkt per AID-etikett i BAS-intervall, och bara där båda könen i gruppen når den.
  - Lådorna över lönespridning per BAS-intervall och kön ritas bara för ett kön som når den, och utan enskilda
    avvikare (`avvikare: false`).
  - Löneskillnaden per åldersgrupp och fördelningen i spannets tredjedelar redovisas bara när båda könen når den.

  Testerna i `tests/diagramvyer*.test.js` prövar det för var och en, med ett kön eller en
  grupp under tröskeln som inte får finnas i figuren. Dessa vyer ingår i den allmänna invarianten på samma sätt
  som övriga flikar (de ritas när fliken ritas). Beräkningarna bakom översikten och trattdiagrammet hålls i
  minnet per underlag och tröskel (`_laMinnen`) och släpps av *Rensa all data* och när statistiken
  ogiltigförklaras. Ett test kräver det.

### 6.7 Bundle-integritet ✔
- Reproducerbart bygge; SHA-256 i `RELEASE.txt`. Byggskydd avbryter vid mojibake
  och kör `node --check`. Verifiera SHA före driftsättning.

### 6.8 Konfigurationsfilen ("Spara/Läs in konfiguration") — innehåll
Konfig-JSON:en (**version 3**) innehåller tre slags uppgifter. Fälten har svenska namn; en fil i version 2 med de
äldre namnen läses också, och tabellen över namnbytena står i `src/lib/konfiguration.js` (ADR-96).

**Inställningar:**
- trösklar (`prioTrosklar`), vikter (`prioVikter`), kostnadsinställningar (`kostnad`) och bristyrken (`bristAids`)
- rapportens innehåll: vilka avsnitt som är med och i vilken ordning (`rapportUrval`), receptet för avsnittet per
  BAS-intervall (`perBasRecept`) och egna tabeller som recept (`rapportTabeller`, ADR-52): rader, kolumner, mått,
  urval och ett namn som är fritext, kortat till 80 tecken och prövat bara mot längden. Recepten bär inga tal;
  tabellerna ritas om ur underlaget i exportläget.
- val i gränssnittet (`visning`): referens och etiketter i Prioritering, färgning i Ålder & karriär, organisationstyp
  och jämförelsestatistikens källa, BAS-intervall och huvudområde
- löneöversynens inställningar (`loneoversyn`), där en riktad rad (`mal`) bär det som ställs in på raden (grupp, kön,
  lönegräns, belopp eller «höj till», fördelning) och uppgiften om den föreslogs ur kandidatpar i likvärdigt arbete
- förklaringsmodellen (`forklaringsmodell`): vilka variabler regressionen räknar bort och skälet som fritext, kortad
  till 300 tecken. Ett ogiltigt värde ger standard med varning, aldrig fel (ADR-56).
- uppdelningens variabler (`gapUppdelning`): vilka variabler *Var uppstår löneskillnaden?* delar med, i ordning, utan
  fritext. Ett ogiltigt värde ger standard med varning, aldrig fel; en fil utan fältet ger standard (ADR-65).
- definitionen av kvinnodominerat (`likvardighet.kvDomDefinition`, `'do'` för *Mer än X %* eller `'scb'` för *X % eller mer*)
- vilka AID-etiketter som jämförs i likvärdigt arbete (`likvardighet.jamforelse`, `alla` eller `mansdominerade`, ADR-60)
- lönemånaden (`lonemanad`), fritext kortad till 40 tecken (ADR-57)
- om inläsningen ska stoppa vid förhandskontrollen (`forhandskontrollStopp`, sant eller falskt). Förhandskontrollens
  rader ingår inte.
- om filen sparades i demoläget (`demo`, sant eller falskt); filnamnet börjar då med `DEMO_`.

**HR:s manuella arbete:**
- bedömningarna i Regler & praxis (status och anteckning per granskningsområde)
- handlingsplanens fält per rad (`handlingsplan`). Radens nyckel är källa, AID och BAS, eller `egen|` och ett slumpat
  id för en rad som lagts till på fliken. Till nyckeln hör sakligt skäl, ansvarig, tidsplan och status. En egen rad
  bär också sin åtgärd och berörda grupp som fritext. Rullistornas okända värden läses som tomma, och fritexten
  kortas till 500 tecken. En rad kan också bära sina **sakliga skäl** (`skal`): högst 8 skäl med kategori ur en
  fast lista, belopp i kronor per månad och en kommentar på högst 200 tecken. Kommentaren är fritext. Den prövas som övriga
  fritexter mot personnummer (`_hpLiknarPersonuppgift`), och dialogen varnar om den liknar en
  personuppgift. Ogiltiga skäl hoppas över vid inläsning med en varning. För en rad där ett kön är under minsta
  gruppstorlek står i exporterna (rapporten, Rapporttext, Word, PDF och Excel) och i årsbokslutet bara kategorierna:
  belopp, andel och kommentar utelämnas, med noten *belopp och kommentar utelämnade: ett kön har färre personer än minsta
  gruppstorlek*. Annars skulle beloppen avslöja hur stor en skillnad är som verktyget inte redovisar. Demots skäl skrivs aldrig till filen och
  tas bort när en riktig lönefil läses in.
- avbockningarna i Att göra (`attGoraKlara`: punkternas id, som innehåller AID-kod och BAS)
- organisationsnamnet (`orgNamn`) och ett redigerat struktur-narrativ (`strukturNarrativ`).

**Årsbokslutet** (ADR-54) och **importprofilerna:**
- nyckeltal för hela organisationen
- en rad per AID-etikett och BAS-intervall där båda könen når minsta gruppstorlek: antal per kön, medianer,
  löneskillnad, intervallet och lönespridningen (P90 − P10) / median
- en rad per BAS-intervall med minst så många personer: antal, P10, median, P90 och lönespridningen.
  Könsmedianerna står bara med när båda könen når gränsen.
- Att göra-punkternas id, titel och läge.
- handlingsplanens sakliga skäl per grupp (version 2, `bedomningar`): nyckeln, gruppen, antalet, skillnaden och
  skälens kategori och belopp. Kommentarerna sparas inte i bokslutet. En grupp under minsta gruppstorlek faller
  bort. När den minsta gruppen bakom skillnaden är under gränsen stryks skillnaden och beloppen, och bara
  kategorierna står kvar. En nyckel som står två gånger läses en gång.

  Bokslutet byggs i exportläget med den inställda tröskeln. Vid inläsning stryks varje grupp där ett kön är under
  bokslutets k (`valideraArsbokslut`). Finns ingen lönefil skrivs det inlästa bokslutet, läst med den inställda
  tröskeln (`bokslutMedGrans`), så att ett bokslut sparat med en lägre tröskel inte lämnar verktyget igen med den
  (vaktas av `tests/arsbokslut.test.js` och `tests/arsbokslut-app.test.js`).
- sessionens egna **importprofiler** (`importprofiler`, utelämnat när de saknas): profilens namn, rubriknamnen per
  fält och kännetecknen. Det är bara rubriknamn, inga värden ur filen. Id:t härleds ur namnet och kännetecknen och
  läses aldrig ur filen. Vid inläsning prövas varje text mot längden (80 tecken) och mot personnummer
  (`valideraImportprofil` i `src/lib/importprofiler.js`). En fil utan profiler tar inte bort sessionens.

`state.data` (individrader) ingår **aldrig**. Det är verifierat mot `byggKonfiguration()` i koden (ingen
`state.data`-referens). Organisationens namn och jämförelsestatistikens namn ingår. Det är användarens egna namn,
och text som liknar ett personnummer avvisas. Organisationstypen (kommun, region eller båda) ingår som
inställning. Ansvarskoderna och ansvarskolumnens namn ingår inte heller (vaktas av `tests/konfigurationsfil-app.test.js`). Inte heller lönedata
eller anteckningar per år ingår (se avgränsningen i `docs/utveckling/mal.md`). Organisationspaketet ingår inte. Filen noterar bara
paketets organisation och datum. Paketets låsningar (ADR-47) ingår inte heller, så en konfigurationsfil kan varken
sätta eller häva en låsning. BAS-ordningen är fast och ingår inte i filen (`docs/utveckling/likvardighetsmodellen.md`).

Filen kan alltså innehålla inställningar och **användarförfattad text**. Den ska hanteras med samma disciplin som
övriga exportfiler (§8, punkt 1). Anteckningsfältens platshållartext påminner om att skriva på gruppnivå utan namn
eller personnummer. Handlingsplanens fritextfält varnar (utan att blockera) när texten liknar ett personnummer. Skälet
i förklaringsmodellen sparas inte från panelen när det liknar ett. Men vid inläsning av
en fil prövas det bara mot längden, som handlingsplanens fält. Import är transaktionell (tvåfas-validering) och
läser **version 2 och 3**. En korrupt fil eller en fil av annan version lämnar verktygets tillstånd orört (kastar
före någon mutation).

---

### 6.9 Organisationsfilen — verktyget med paketet inbakat
Systemförvaltaren kan baka in organisationspaketet i verktygsfilen och sprida **en** fil
(`docs/utveckling/organisationsfil.md`). Paketet ligger som en inaktiv datablock
(`<template id="inbakat-organisationspaket">`) sist i filen, efter sista skriptet. Blocket tolkas inte och
exekveras inte. Inget skript ändras, och CSP:ns per-script-hashar är oförändrade (vaktas av
`tests/organisationsfil.test.js`: varje skriptblock är byte-identiskt före och efter). Vid start läses
blocket med samma validering som en inläst paketfil: godkända fält, textgränser och avvisning av text som liknar
ett personnummer. Paketets låsningar (ADR-47) gäller. **Innehållet är exakt paketets:**
benämningar, inställningar, ställningstagande och jämförelsestatistik, aldrig rader ur en lönefil
(`skapaPaket()` läser aldrig `state.data`; `tests/organisationspaket-app.test.js` bakar in ett paket med lönedata
inläst och kräver att organisationsfilen saknar lönefält och lönerna). Filen
anger vilken version av verktyget den bygger på och verktygsfilens kontrollsumma. Verktyget verifierar inte
organisationsfilen mot den publicerade versionen (beslut, ADR-49: filen kommer från systemförvaltaren internt). IT kan
kontrollera den: utan blocket är filen byte för byte releasefilen och har kontrollsumman i `RELEASE.txt` (kommandona i
`docs/anvandare/organisationspaket.md` avsnitt 3b; prövat i `tests/organisationsfil.test.js`). Flytten till en ny
version läser ut paketet ur den gamla organisationsfilen, prövar det som vid inläsning och serialiserar enbart de godkända, sanerade fälten (`byggPaket`) innan det bakas in;
ingen lönefil behövs och ingen läses. Handläggaren kan granska och ladda ner det inbakade paketet; demoläget går före.
Webbläsarröktestet öppnar en organisationsfil under CSP:n från `file://` och kräver noll överträdelser.

## 7. Hotbild & riskregister

Skala: Sannolikhet/Konsekvens = Låg / Medel / Hög. Restrisk = efter åtgärd.

### A. Datasäkerhet (tekniskt)

| # | Risk | Sanno. | Konsek. | Åtgärd (i verktyget) | Restrisk |
|---|---|---|---|---|---|
| A1 | Exfiltrering av data via nätverk | Låg | Hög | CSP `connect-src 'none'` + 0 nätverksanrop + 0 externa resurser | **Låg** |
| A2 | Spår kvar på disk (lagring) | Låg | Medel | Ingen kod eller inbyggt bibliotek skriver till lagringen (webbläsartestet kräver tom lagring); storage-tripwire (inklusive `BroadcastChannel`) som reserv, med kända luckor (§6.2); ingen IndexedDB/cache; rensningsknapp | **Låg** (OS-swap utanför kontroll; spärren hindrar inte en framtida kodändring som skriver utan `setItem`) |
| A3 | XSS via fientligt CSV-innehåll | Låg | Medel | Fyra lager: hash-baserad `script-src` (ADR-9) avvisar injicerade inline-`<script>` OCH inline-handlers — själva exekveringen blockeras; `esc()` (escapear `& < > " '`, säker i attributkontext); ingångssanering av tecken (`_stadaYrkesfalt` och `_normaliseraBas` tar bort `< > " ' &`; ingen namnmaskering, ADR-85); `connect-src 'none'` hindrar all exfiltrering. Regressionstester i `tests/inlasning.test.js`; live-verifierat (injicerad handler kördes ej). Escaping-vakten (`tests/escaping.test.js`) läser källkoden och kräver att varje värde i appens HTML-mallar och HTML-sänkor går genom `esc()` eller bevisas säkert (tal, termer, konstanter, dataflöde); det den inte kan bevisa står i en granskad undantagslista. Den täcker inte HTML som byggs på annat sätt än med mallsträngar och `+`, attributkontexten (citering, `href`) eller ändringar genom alias, och antar säkert i en krets i dataflödet. Termerna (ADR-74) som sätts in i texterna är fasta ord ur `src/lib/termer.js`, aldrig ur en inläst fil, och `skapaTermer` avvisar tecken som kan bilda markering | **Mycket låg** |
| A4 | Sårbarhet i tredjepartsbibliotek | Medel | Medel | Lokalt buntade, fastställda versioner (PapaParse 5.7.1 med CVE-2026-127056 åtgärdad, SheetJS CE 0.20.3, D3 7.9.2, JSZip 3.10.2), SHA i bygget; CSP hindrar exfiltrering även vid kompromiss; veckovis sårbarhetsbevakning av biblioteken mot OSV i CI (`.github/workflows/sarbarheter.yml`), som bara täcker brister som förts in i databasen (SheetJS `0.20.3` bevakas under `pkg:npm/xlsx`, som frystes vid `0.18.5`, och kräver därför manuell versionskontroll vid sidan av OSV) | **Låg–medel** |
| A5 | Skadligt webbläsartillägg / komprometterad enhet läser DOM | Medel | Hög | Utanför verktygets kontroll | **Medel** (organisatorisk åtgärd, §8) |
| A6 | Manipulerad/utbytt HTML-fil distribueras | Låg | Hög | Sigstore-signatur från release-arbetsflödet, verifieras med `cosign verify-blob` (`SECURITY.md`); SHA-256 i `RELEASE.txt` skyddar bara mot en skadad fil. En organisationsfil (§6.9) har en annan kontrollsumma än den publicerade versionen och bär ingen egen signatur: systemförvaltaren verifierar den nedladdade versionen och sprider organisationsfilen via en behörighetsstyrd intern yta, och IT kan kontrollera den genom att ta bort det inbakade blocket och jämföra resten med kontrollsumman i `RELEASE.txt` (`organisationspaket.md` avsnitt 3b); *Visa paketet* anger kontrollsumman för den verktygsfil den byggdes av, som en uppgift i filen, inte ett äkthetsbevis | **Låg** (kräver att signaturen verifieras och att organisationsfilen sprids internt) |
| A7 | Formel i CSV-export körs i Excel (CSV-injektion via etikettnamn i lönefilen) | Låg | Medel | Textceller som börjar med `= + - @`, tabb eller vagnretur neutraliseras i CSV och urklipp (ADR-15); regressionstest i `tests/csv.test.js` | **Mycket låg** |

### B. Användning (organisatoriskt / tolkning)

| # | Risk | Sanno. | Konsek. | Åtgärd (i verktyget) | Restrisk |
|---|---|---|---|---|---|
| B1 | **Exportfiler lämnar skyddad miljö** (e-post, delning, osäker disk) | Hög | Hög | Endast aggregat i merparten av exporter; varningstexter/känslighetsnotis. Gäller även Word-utkastet och konfigfilen, som därtill kan innehålla **användarförfattade bedömningar** (§2/§6.8), och **diagramdata från individdiagram**, som innehåller en rad per person (§6.6). Det som kopieras till urklipp (tabeller, diagramdata, rapportunderlag) kan synkas till molnet eller andra enheter av operativsystemet eller en urklippshanterare (Windows molnurklipp, Apples universella urklipp); organisationen bör stänga av sådan synkning på de datorer som används | **Medel–hög** → kräver organisatorisk hantering (§8) |
| B1b | Användaren skriver personuppgifter i fritextfält (anteckningar i Regler & praxis, handlingsplanens fält inklusive egna raders åtgärd och grupp, m.m.) | Låg–medel | Medel | Riktlinje i gränssnitt + körguide: "gruppnivå — inga namn/personnummer"; handlingsplanens fält varnar när texten liknar ett personnummer; texten lämnar verktyget endast via användarinitierade utdata | **Låg–medel** (organisatorisk, §8) |
| B1c | Uttaget lägger personnamn i fältet för AID-etikett, och namnen följer med i tabeller och exporter | Låg–medel | Medel | Fältet maskeras inte (ADR-85); inläsningen varnar när texten har ett namnmönster och står på högst två rader, med antal och radnummer i förhandskontrollen, inläsningsrapporten och Att göra (§6.4); uttagsguiden säger att fältet bara ska bära kod och etikett | **Låg–medel** (organisatorisk: varningen hittar inte alla namn, §6.4) |
| B2 | Re-identifiering i små grupper | Medel | Medel | Minsta gruppstorlek (standard 10, kan ändras — ADR-38; sänkning kräver bekräftelse, ger stående varning och står i metodbilagan, i exporterad data och — under 10 — på varje del som kan spridas för sig) i deskriptiva vyer; undantaget för likvärdigt arbete dokumenterat; Tabeller och egna vyer visar små grupper men utelämnar dem ur export som standard (ADR-14); kvartilerna redovisar inga enskilda löner | **Medel** |
| B2b | Användaren sänker minsta gruppstorlek och sprider en export där små grupper redovisas | Låg–medel | Medel | Standard 10 gäller vid varje start (inget lagras); sänkning kräver bekräftelse, också ur konfigurationsfil och organisationspaket; varning som inte går att stänga på alla flikar, och en mening under rubriken i utskrift; värdet och meningen om sänkning står i exporterna (metodbilaga, diagramdata, tabell-CSV, rapportunderlag; under 10 även diagrambilder, urklipp och sidfötter), så att mottagaren ser det; en konfigurationsfil utan fältet sänker inte ett strängare värde; organisationen kan sätta egen standard i organisationspaketet och ett golv som fältet, konfigurationsfilen och ett senare paket inte kan gå under utan bekräftelse (ADR-47); paketet kan också stänga av att små grupper tas med i exporten från Tabeller och egna vyer | Kvarstår utan golv i paketet: verktyget kan inte hindra en behörig användare som bekräftar. Med golv kan tröskeln inte sänkas under det utan att ett nytt paket läses in och sänkningen bekräftas. Risken bärs av organisationens egna riktlinjer |
| B3 | Avvikelse feltolkas som "diskriminering" utan saklig prövning | Medel | Medel | Coachande språk, bevis-popups, disclaimers ("verktyget dömer inte") | **Låg–medel** |
| B4 | Beslut på tunt statistiskt underlag (litet n) | Medel | Medel | Tillförlitlighetsflaggor, minsta gruppstorlek, varningar vid n<30/50 | **Låg–medel** |
| B5 | Individuell analys (lika arbete) pekar ut enskilda | Medel | Medel | Diagram med enskilda personer saknar namn och identifierare (utöver det som står i fältet för AID-etikett, B1c); *Personer att granska* (ADR-23) visar enskilda med radnummer men bara i verktyget — ingen export, dold vid utskrift; bedömning ska dokumenteras manuellt | **Medel** (hantera som personuppgift, även diagramdata-exporter) |
| B6 | Felaktig indata (fel kön/lön) → fel slutsats | Medel | Medel | Förhandskontrollen, Underlagets kvalitet (ADR-19), inläsningsrapporten | **Låg–medel** |
| B7 | Exponering via skärmdelning/skärmdump under möte | Medel | Medel | — | **Medel** (organisatorisk åtgärd) |

---

## 8. Restrisker & organisatoriska rekommendationer

Verktyget hanterar de **tekniska** riskerna väl. De kvarstående riskerna är
huvudsakligen organisatoriska och åligger arbetsgivaren:

1. **Hantera exportfiler som personuppgifter (B1, viktigast).** Spara dem endast
   på behörig, åtkomstskyddad yta. Dela bara med behöriga (HR, vid behov facklig
   part under sekretess). Radera när de inte längre behövs. Undvik e-post utan
   kryptering.
2. **Kör på betrodd enhet (A5, A2).** En hanterad arbetsdator med minimala
   webbläsartillägg; undvik delade/publika datorer. Stäng fliken efter användning.
3. **Verifiera artefaktens signatur (A6)** med cosign enligt `SECURITY.md` innan filen
   distribueras och används; jämför därefter SHA-256 mot `RELEASE.txt` för internt spridda kopior.
   En organisationsfil sprids bara via en behörighetsstyrd intern yta.
4. **Behandla småtals- och likvärdighetsresultat konfidentiellt (B2, B5).** Var
   restriktiv med att exportera resultat för mycket små grupper. I Tabeller och egna vyer
   betyder det att bara kryssa i "Ta med grupper under 10 i exporten" när det
   behövs. Var lika restriktiv med diagramdata från diagram som visar enskilda personer.
   Skyddet gäller lönemått: exporterna kan bära antal och andelar för små grupper och per kön, och
   handläggaren bedömer vad som kan spridas (ADR-70).
5. **Säkerställ HR-kompetens vid tolkning (B3, B4).** Verktyget identifierar
   *kandidater*; den juridiska bedömningen av sakliga skäl görs av människa och
   dokumenteras i rapporten.
6. **Var försiktig vid skärmdelning (B7).**
7. **Stäng av urklippssynkning (B1).** Tabeller, diagramdata och rapportunderlag som
   kopieras hamnar i operativsystemets urklipp. Urklippet kan synkas till molnet eller andra
   enheter (Windows molnurklipp, Apples universella urklipp, urklippshanterare). Stäng av
   sådan synkning på de datorer som används för lönekartläggningen.

## 9. Behövs en formell konsekvensbedömning (DPIA, art. 35)?

Lönekartläggning kan utgöra en *storskalig* behandling av personuppgifter och en
*systematisk bedömning* av personliga aspekter (lön). Det kan tala för att
arbetsgivaren bör göra en formell DPIA för **lönekartläggningsprocessen som
helhet**, inte minst för datauttaget ur personalsystemet och hanteringen av
slutrapporten.

**Detta verktyg är dock en lågrisk-komponent i den processen:** lokal bearbetning,
ingen lagring, ingen överföring, minimerad indata. Verktyget *minskar* den
tekniska risken jämfört med alternativ. Denna analys utgör underlag till
arbetsgivarens egen DPIA-bedömning men ersätter den inte. **Slutlig bedömning av
om en formell DPIA krävs görs av arbetsgivarens dataskyddsombud.**

## 10. De registrerades rättigheter

Verktyget lagrar och överför inga uppgifter. Därför hanteras de registrerades
rättigheter (tillgång, rättelse, radering m.m.) i **källsystemet** (personalsystemet)
och i arbetsgivarens dokumentation, inte i verktyget. I verktyget finns ingen
persistent kopia att begära ut eller radera. "Rensa all data" och fliksstängning
tar bort allt minne omedelbart. Verktyget gör inga utskick till de registrerade.

## 11. Verifiering

Påståendena i detta dokument är prövade på tre sätt, och vid varje påstående står vilket: automatiska prov i jsdom
(testsviten, `npm run test:full`), webbläsarröktestet av det byggda verktyget (`tools/browser-smoke.mjs`) och
kodläsning. Skyddet bevakas av drift-, golden-, k-tröskel-, dokumentations-, statistik- och a11y-sviterna och av
röktestet, som körs lokalt och i CI-arbetsflödet i Chromium, Firefox och WebKit (för en versionstagg bara i
Chromium); jobbet `quality`, som regeln för main kräver, är grönt först när röktestet är det. Verifieringen visar också
var skyddet är svagare än det kan se ut:
- lagringsspärren är en reserv med kända luckor (§6.2)
- inläsningskontrollens värdeprov för personnummer läser ett sampel om 50 rader, spridda över filen (§6.4)
- hela filen ligger i minnet under inläsningen, en Excel-fil med alla kolumner (§6.4)
- invarianterna prövar inte undantagen och diagrambilderna (§6.5)
- röktestet klickar inte varje exportknapp; de övriga prövas i jsdom (§6.1).

Här står bara den senaste granskningen; varje ny granskning ersätter stycket om den förra. De tidigare står i
git-historiken för den här filen.

**Läsningen 2026-12-05** granskade hela kodbasen, statistiken, inläsningen, säkerheten och dokumenten mot koden. Den fann
konkreta buggar, kantfall och dokumentationsdrift samt uppgraderade PapaParse till 5.7.1, skärpte `style-src`-CSP:n,
utökade lagringsspärren med `BroadcastChannel` och lade till skydd i inläsning, statistik och exporter; där ett
påstående i dokumentet skilde sig från koden har båda synkats. Det som är känt och kvarstår står i `docs/utveckling/oppna-punkter.md`.

Testsviten och röktestet i Chromium kördes mot bygget. Inte prövat i den här granskningen: röktestet i
Firefox och WebKit (körs i CI), de påståenden som bara bygger på kodläsning, och exporterna öppnade i Word, Excel och en
PDF-läsare.

| Kontroll | Metod | Resultat |
|---|---|---|
| Ingen utgående trafik | Statisk sökning (fetch/XHR/WS/beacon/Worker/IndexedDB/Cache) + CSP-läsning + webbläsarröktestet, som registrerar varje förfrågan och CSP-överträdelse från alla sidor under en körning med alla flikar, PDF-rapporten, Word-utkastet, ZIP-filen, diagrambilderna, urklippen och utskriftsfönstren (§6.1) | ✔ 0 verkliga anrop, 0 nätverksförfrågningar, 0 överträdelser |
| CSP i bygget | Läsning av meta-taggen i bygget + körning i Chromium | ✔ ordagrant som §6.1; 5 skript, 5 hashar (`tools/bundle.mjs` skriver antalet vid varje bygge); inget direktiv mot inbäddning i ram (dokumenterat) |
| Inga externa resurser | Sökning efter `<script src>` och http(s)-URL:er i bygget | ✔ 0 `<script src>`; träffarna är XML-namnrymder och kommentarer |
| Ingen lagring | Tripwire-kod + röktestet: skrivförsök och läsning på varje sida, när den stängs och sist i körningen | ✔ `setItem` och cookie kastar; allt tomt efter körning |
| Lagringsspärren | Automatiskt test i jsdom (`tests/sakerhet.test.js`: `setItem` med olika nycklar, direkt tilldelning och `defineProperty`) och röktestet (`setItem` och direkt tilldelning), i localStorage och sessionStorage; cookie; sökning efter `setItem` i biblioteksfilerna | ✔ varje skrivning kastar, inga undantag, inget lagras; ✔ 0 `setItem` i de fyra biblioteken (§6.2) |
| Web Workers | Webbläsarröktestet skapar en worker från `blob:` | ✔ avvisas av CSP (`script-src` som reserv för `worker-src`) |
| Rensning (lagringsminimering, art. 5.1 e och 25.2) | Invariant för båda rensningsvägarna (alla flikar, dialogerna och utskriften), jämförd med ett nytt fönster (`tests/dataskydd-app.test.js`) + röktestet (alla flikar, *Rensa all data*, startläget, demot igen) | ✔ dokumentet, formulärfälten, `state` och appens minnen som i ett nytt fönster; allt ritas igen efter ny inläsning |
| Dataminimering | `TILLATNA_FALT` + `minimeraLonerad` + test som läser in en fil med extra kolumner och kräver exakt de godkända fälten i minnet (`tests/inlasning-app.test.js`) | ✔ 4 obligatoriska fält + valfri ålder (ADR-64) + valfri poäng + valfri ansvarskod + radnummer (härledda `aid`/`yrkeLabel`/`ansvarsgrupp`); kolumnen *Ansvar* läses inte in |
| Inläsningskontrollen (ADR-110) | `hittaKansligaKolumner`: rubrik- och värdeprov i `tests/inlasning.test.js`, filprov i `tests/inlasning-app.test.js` | ✔ en lönefil med en kolumn för personnummer eller namn avvisas (0 rader inlästa); policy-/statistikfil kontrolleras inte (dokumenterat, §6.4); ✔ *Adressnr* och *Passnr* avvisas inte (§6.4) |
| Namn i fältet för AID-etikett | `_stadaYrkesfalt`, `yrkeNamnNyckel` och `sallsyntaNamnrader`; jsdom-prov med CSV och Excel | ✔ ingen maskering (ADR-85): "101010 Anna Andersson" behålls; ✔ två namnrader ger varningen med antal och radnummer på de tre ställena; ✔ "Sjuksköterska Natt" på 20 rader varnar inte; ✔ ingen etikett i etikettlistan och ingen AID-etikett i demona träffas |
| Minsta gruppstorlek | `kTroskel()` + render-läsning vid 10, 25 och 5 (`tests/ktroskel.test.js` och `tests/ktroskel-hojning.test.js`) | ✔ standard 10, inställbart (ADR-38; undantag likvärdigt arbete dokumenterat) |
| Minsta gruppstorlek i exporten från Tabeller och egna vyer (ADR-14) | Exporttester i `tests/kanonymitet.test.js` och I4 med rutan urkryssad | ✔ inga grupper eller kön under 10 i tabell- eller diagramexport |
| Personer att granska och extremvärdeslistan stannar i verktyget (ADR-23) | Test i `tests/personer-att-granska-app.test.js` (en flaggad persons lön finns inte i rapportunderlag eller Word-utkast) + webbläsarröktestet (extremvärdeslistan med rader syns inte i utskrift) + kodläsning (inga exportverktyg; bilagorna hämtar bara namngivna tabeller) | ✔ lönen och radnumret finns inte i någon utdata; båda döljs vid utskrift |
| k-invarianten över flikar och exporter | `tests/ktroskel-invarianter.test.js`: underlag med ett kön under tröskeln i en större grupp, en ensam person och ett 2-mot-2-BAS; varje utdataväg i `docs/utveckling/k-troskeln.md` avsnitt 9, vid 10 och 25 (också `tests/ktroskel-invarianter-25.test.js`); differensprovet på samma utdata (ADR-88: varje tabell med en kolumn med medel, summa eller kostnad deklarerad i riggen, och ingen total minus de visade delarna med färre än tröskeln personer); handlingsplanens sakliga skäl vid 10 (I8: en rad under tröskeln för varken kommentarens tal eller beloppet ut i någon utdata utom skärmen och hela konfigurationsfilen, och en rad där ett kön är under tröskeln bara kategorin, också i konfigurationsfilens årsbokslut) | ✔ inget dolt värde i någon prövad utdata och inget som går att räkna fram som total minus delar i samma tabell; undantagen och diagrambilder prövas inte; lönerevisionssimulatorn prövas med ett urval under och ett över tröskeln (simulatorn togs bort 2026-10-29, ADR-50; samma urval prövas nu som riktade rader i Löneöversyn, C3); Ålder & karriär per BAS och regressionens ojusterade steg prövas av egna tester i `tests/ktroskel-regression.test.js` (`docs/utveckling/k-troskeln.md` avsnitt 9) |
| Löneöversyns förslag följer den inställda tröskeln (ADR-69) | `tests/loneoversyn-forslag-troskel.test.js`: ett kandidatpar där jämförelseetiketten (5 personer) eller den kvinnodominerade AID-etiketten (6) är under tröskeln 10, med en egen lön per grupp; *Föreslå fördelning mot skillnaderna i likvärdigt arbete*, mål-läget, känslighetskurvan, Löneöversyns Excel-export och konfigurationsfilen; tröskeln höjd på skärmen; en konfigurationsfil med ett förslag, inläst före och efter lönefilen; en AID-etikett med två jämförelseetiketter (en med 6 män), förslaget vid 5 och tröskeln höjd till 10, äldre filer med en rad per jämförelseetikett och en ensam rad ur det lilla paret, och en fil där ett litet par ligger utanför de visade paren (*Visa max*); tröskeln höjd medan en annan flik är öppen, en inläst fil och en ny lönefil, med sökning i hela arbetsboken, i *Excel (alla flikar)* och i konfigurationsfilen; ett sparat scenario A/B; `tests/loneoversyn.test.js` (ett par per AID-etikett) | ✔ inget förslag ur paret, och varken beloppet, skillnaden eller jämförelseetikettens median i Excel-exporten eller i konfigurationsfilens del för Löneöversyn; en AID-etikett med flera jämförelseetiketter får en rad; ett förslag tas bort när tröskeln höjs över en av parets grupper, och ett förslag ur en fil som inte säkert går att föra till ett par som når tröskeln läses inte in; inget utfall eller sparat scenario som räknades med ett borttaget förslag står kvar; egna rader står kvar med noten (regel R2). Invarianten I4 prövar inte förslagen: riggens underlag har inga kandidatpar |
| Livscykelns lönekurva och Löneöversyns scenariojämförelse (ADR-70) | `tests/ktroskel-livscykel.test.js`: ett BAS-intervall med 4 personer valt i rullistan; diagramdatan, bilden före rastreringen, ZIP-filens urval, kopian i Alla diagram, fliken i exportläget, beräkningsbeviset och invariantens utdatavägar. `tests/ktroskel-loneoversyn-scenarier.test.js`: en ensam kvinna i den enda kvinnodominerade gruppen, scenariot sparat på skärmen och i exportläget | ✔ ingen kurva och inga av kurvans tal för det lilla intervallet i det som lämnar verktyget, en not i stället, och kurvan för ett intervall över tröskeln som förut; *Till kv-dom* är ett streck när *Varav* är det, och samma tal när *Varav* står |
| Löneöversyns summor och regressionens BAS-effekter (ADR-70) | `tests/ktroskel-loneoversyn-summor.test.js`: bladet *Fördelning* och utfallstabellen i exportläget vid 10 med en ensam person under tröskeln, två små grupper som tillsammans är under tröskeln, små grupper som tillsammans når den, alla grupper under tröskeln och lika antal bland de minsta visade grupperna; *Varav till kvinnodominerade grupper*; en egen riktad rad. `tests/ktroskel-bas-effekter.test.js`: ett BAS-intervall med 4 personer och ett referensintervall med 4, i regressionskortet i exportläget och i invariantens utdatavägar | ✔ *Använt* minus bladets kostnader per grupp är aldrig en liten grupps kostnad eller lönesumma, och de små grupperna har sina rader med antal och andel; den invikta gruppens medianer står inte i bladet; effekten för ett intervall under tröskeln står inte i någon prövad utdata. Inte prövat: att den invikta gruppens median före påslaget står i andra exporter (den når tröskeln) |
| Importprofiler bär bara rubriknamn | `valideraImportprofil` i `src/lib/importprofiler.js` (godkända fält; varje text högst 80 tecken och inget som liknar ett personnummer; högst 20 rubriker per fält, högst 50 profiler) vid inläsning ur konfigurationsfil och organisationspaket; `profilFranMappning` tar bara rubriker som finns i filen; tester i `tests/importprofiler.test.js` och `tests/importprofiler-app.test.js` och k-invariantsviten | ✔ ingen ny utdata lämnar verktyget utöver profilens JSON (exporten och konfigurationsfilens och paketets fält), och den bär inga värden ur filen |
| Kvartiler utan enskilda löner | Enhetstest (`tests/struktur.test.js`), golden-facit och EU-exporten i jsdom | ✔ varken lägsta eller högsta lön i fliken eller exporten |
| Formelskydd i CSV/urklipp (ADR-15) | Regressionstest (`tests/csv.test.js`) + kodläsning av alla CSV-skrivare | ✔ celler som börjar med `= + - @`, tabb eller vagnretur neutraliseras; tal orörda; mallfilen innehåller ingen användardata |
| Lokala exporter | Blob/`<a download>`/print-läsning | ✔ inga uppladdningar |
| Hash-baserad CSP (ADR-9) | Hash-jämförelse + webbläsarröktestet: injicerat `<script>`, inline-`onclick` och `<img onerror>`; skadlig text i lönefil och paket i jsdom (`tests/dataskydd-app.test.js`) | ✔ ingen av dem exekverades; appen fullt funktionell |
| XSS-utdatakodning | `esc()` escapear `& < > " '` + regressionstester (`tests/sakerhet.test.js`) | ✔ säker även i attributkontext |
| Konfigfilens innehåll | Kodläsning av `byggKonfiguration()` och importen | ✔ ingen `state.data`-referens; inställningar (med förklaringsmodellen, definitionen av kvinnodominerat och lönemånaden) + användartext + avbockningar i Att göra (§6.8) + egna importprofiler (bara rubriknamn, validerade vid inläsning); import läser version 2 och 3 och avvisar andra versioner |
| Word-utkast lokalt | Kodläsning + live-test: Blob fångad, innehåll inspekterat; zip-filen läses tillbaka i röktesterna (ADR-37) | ✔ lokal `Blob` (`.docx`), DEMODATA-märkning fungerar |
| Tillgänglighet (markup) | axe-core i automatiska sviten (`tests/a11y.test.js`) | ✔ 0 överträdelser |
| Automatiska tester | `npm run test:full` (hela Vitest-sviten; kör om en fil vars arbetare kraschat i Node) + `npm run test:browser` (bygget i Chromium; samma röktest finns för Firefox och WebKit) | ✔ alla gröna |
| Bundle-integritet | Reproducerbart bygge + SHA-256 i RELEASE.txt; byggskydd mot mojibake och `node --check` (kodläsning av `tools/bundle.mjs`) | ✔ |

## 12. Slutsats

**Verktyget uppfyller sin modell för inbyggt dataskydd (GDPR art. 25)** och är
driftsklart ur dataskydds- och informationssäkerhetssynpunkt. Inga blockerande tekniska fynd.
De viktigaste återstående riskerna är organisatoriska — framför allt hanteringen
av exportfiler — och hanteras med åtgärderna i §8. Arbetsgivarens dataskyddsombud
ansvarar för den slutliga bedömningen av om en formell DPIA krävs för
lönekartläggningsprocessen som helhet.

## 13. Vanliga frågor vid införande (IT-avdelning / dataskyddsombud)

Kortfattade, kodverifierade svar för den som granskar verktyget inför lansering.
Varje svar har täckning i avsnitt 1–11 ovan.

**Behöver vi teckna personuppgiftsbiträdesavtal?**
Nej. Ingen data lämnar arbetsgivarens enhet; ingen extern part behandlar
uppgifterna. Det finns inget biträde (§3).

**Skickar verktyget något över nätverket?**
Nej. Noll nätverksanrop i koden och CSP `connect-src 'none'` blockerar även
hypotetiska framtida försök på webbläsarnivå. Verktyget fungerar fullt ut med
nätverket avstängt (§6.1).

**Lagrar verktyget något på datorn?**
Nej. Allt lever i webbläsarens arbetsminne och försvinner vid fliksstängning.
Varken verktyget eller de inbyggda biblioteken har kod som skriver till lagringen. En
spärr i koden avbryter dessutom de vanligaste skrivvägarna (`setItem`, cookies); den är
en reserv mot misstag och har kända luckor (§6.2). Det enda som hamnar på disk är **filer användaren
själv väljer att ladda ner** — de ska hanteras som personuppgifter (§8).

**Kan skadlig indata (manipulerad CSV) ta över verktyget?**
Exekvering av injicerad kod blockeras tekniskt av den hash-baserade CSP:n
(ADR-9). Det är verifierat i körning: en injicerad inline-händelsehanterare kördes inte.
Därtill utdata-kodning och ingångssanering i djupled (§6.1, riskregister A3).

**Behöver IT installera eller drifta något?**
Nej. Verktyget är en enda HTML-fil som öppnas lokalt i en modern webbläsare på en
dator (Chrome/Edge, Firefox, Safari 16.4+; surfplatta och mobil stöds inte). Ingen
serverdrift, inga beroenden, ingen administratörsbehörighet.

**Hur vet vi att filen vi fått är äkta?**
Verifiera signaturen med `cosign verify-blob` enligt `SECURITY.md`: det är signaturen från
release-arbetsflödet som styrker äktheten. Kontrollsumman (SHA-256) i `RELEASE.txt` (kommandon står i filen)
visar bara att filen inte skadats eller förväxlats. Bygget är reproducerbart (§6.7, risk A6).

**Används AI eller molntjänster i analysen?**
Nej. All beräkning är deterministisk, lokal statistik (OLS-regression,
bootstrap, medianer) i öppen JavaScript-kod som kan granskas rad för rad. Modellkoden ligger
i `src/lib/` och prövas mot referensvärden från statsmodels och scipy
(`tests/stat-referens.test.js`).

**Krävs en formell DPIA?**
Verktyget är en lågriskkomponent (lokal, minimerad, icke-lagrande) — men
lönekartläggnings**processen** (datauttag, rapporthantering) kan kräva DPIA.
Beslutet ligger hos organisationens dataskyddsombud; denna analys är underlaget (§9).

**Vad är det känsligaste som kan lämna verktyget?**
Användarinitierade filer:
- Excel-underlag med gruppaggregat. Likvärdighetsexporten tar också med kandidatpar med små grupper (§6.5).
- Word-utkastet med HR:s egna bedömningar.
- Diagramdata från diagram som visar enskilda personer: en rad per person med lön, kön och ålder eller grupp,
  utan identifierare (§6.6).
- Konfigurationsfilen: inställningar och HR:s anteckningar, aldrig råa individrader (§6.8).

Samtliga
ska förvaras på behörighetsstyrd yta och inte skickas okrypterat (§8, punkt 1).

**Hur utvärderar vi utan att använda riktig lönedata?**
Använd demoläget ("Prova med demodata") — syntetisk exempeldata, tydligt märkt
DEMODATA i gränssnitt och alla exporter (§5). För provkörning med skarp data finns
`pilotchecklista.md` (checklistan för skarp data); för användarflödet `korguide.md`.
