# Likvärdighetsmodellen — referens

Likvärdighetsanalysen jämför organisationens kvinnodominerade AID-etiketter i BAS-intervall med AID-etiketter som inte är
kvinnodominerade och har lika eller lägre krav, och pekar ut par där jämförelseetiketten har högre lön. Bredvid kandidatparen står listan *Lägre krav,
högre lön*. Det här dokumentet bär den **gällande lydelsen** för analysen: definitionen av kvinnodominerat och var den
används, de tre stegen, måtten på kraven, konfidensintervallen och åldersjusteringen, listan över lägre krav,
inställningarna och vakterna. Koden är sanningen; där dokumentet och koden skiljer sig är det dokumentet som ska
rättas.

Dokumentet är inte beslutsloggen och inte en tolkning av lagen. Varför det är så här, vad som övervägdes och när det
beslutades står i besluten i [`arkitekturbeslut.md`](arkitekturbeslut.md): ADR-25, 60, 61, 72 och 76, och för reserven för
kvinnoandel ADR-34. Lagrummen står i [`lagrum.md`](lagrum.md). Minsta gruppstorlek, undantaget för fliken och regeln
för paren utanför fliken står i [`k-troskeln.md`](k-troskeln.md) (§4 och §2) och upprepas inte här. Hur BAS kodas i
regressionerna står i [`regressionsmodellen.md`](regressionsmodellen.md) §3.

| Del | Fil |
|---|---|
| Modellen: definitionen, de tre stegen, bootstrappen, åldersjusteringen, poängläget, *Lägre krav*, BAS-rangen | `src/lib/likvardighet.js` |
| Vymodellen för fliken (ADR-99): felresultatet och flikens diagnostik, antalet små grupper vid k, om jämförelsen kan genomföras, antalen och det största paret, parets säkerhet, varför den åldersjusterade skillnaden saknas, diagrammet *Krav mot lön* och raderna i diagrammet över kandidatparen | `src/lib/vymodell-likvardigt-arbete.js` |
| Adaptern som läser appens tillstånd, och det som ritar fliken, diagrammen och flikens CSV- och Excel-export | `src/app/34-likvardigt-arbete.js` |
| Inställningarna och deras standardvärden | `state.likvardighet` i `src/app/12-tillstand.js` |
| Definitionen i appen (`konsklassNu`, `aidbasDefinition`, `aidbasGrans`, `lvJamforelse`) | `src/app/45-aid-bas-tabeller.js` |
| Reserven för kvinnoandel (`nationellAidKlass`) och regeln för paren utanför fliken (`_parForRedovisning`) | `src/app/06-kvinnoandel-referens.js` (`nationellAidKlass`), `src/app/06-k-troskel.js` (`_parForRedovisning`), `src/lib/skrreferens.js` |
| Poängen ur lönefilen (`_harledArbetsvarderingUrData`) | `src/app/32-filinlasning.js` |
| Vakterna | avsnitt 9 |

## 1. Vad modellen gör och var den bor

Modellen bor i `src/lib/likvardighet.js` och appen importerar den som övriga lib-moduler (ADR-98).
Det fliken räknar och bedömer utöver paren står i vymodellen `src/lib/vymodell-likvardigt-arbete.js` (ADR-99), prövad i
Node i `tests/vymodeller.test.js` (B5.11, B5.12). `src/app/34-likvardigt-arbete.js` innehåller bara tillståndsadaptern
och det som ritar: fliken (`ritaLikvardigtArbete`), diagrammen (`ritaKravMotLon`, `ritaKandidatparen`) och exporten. Att
adaptern verkligen delegerar vaktas av `tests/drift.test.js`.

**Orkestratorn** `likvardighetsparUr({ data, statistik, nationellKlass, opts })` i lib kör stegen i ordning:
`aggregeraOrgKvDom` (steg 1, och organisationens jämförelseetiketter), `klassificeraStatistik` (jämförelsestatistikens
jämförelseetiketter), filtret för jämförelsemängden (avsnitt 4), `byggPar` eller `byggParPoang` (steg 3) och
`byggParLagreKrav` (avsnitt 6). Den returnerar `orgKvDom`, `orgIckeKv`, `statIckeKv`, `pairs`, `parAntal`,
`lagreKrav`, `diagnostik` och `opts`.

**Adaptern** `likvardighetspar()` i appen läser `state.likvardighet`, `state.data`, `state.statistik` och
`state.arbetsvardering`, anropar `likvardighetsparUr` i lib med `nationellAidKlass` som reserv för kvinnoandel och
`kInstalld()` som `k`, och fyller på med diagnostik som bara gränssnittet behöver (exempelrader, om statistiken har
egen könsfördelning; `kompletteraDiagnostik` i vymodellen). Kastar lib-funktionen returneras ändå ett strukturerat
resultat (`likvardighetFelresultat`), med tomma listor och felet i `diagnostik.fel`, så att fliken kan visa vad som gick fel. `likvardighetResultat()` sparar resultatet i
`state.likvardighet.result`; fliken, Översikt, exporterna och allt annat som läser paren går via den, så att paren
räknas en gång per underlag och val. Varje ändring av något som beräkningen läser nollställer resultatet: underlaget,
jämförelsestatistiken, arbetsvärderingen, organisationstypen (reserven för kvinnoandel) och valen i fliken. Bara
robusthetsprövningen räknar med andra kvinnotrösklar, och de resultaten sparas inte. Ett byte av k-tröskeln nollställer
inte: paren läser ingen tröskel, och antalet små kvinnodominerade grupper (`kvDomMedNLessThanK`) räknas med gällande
tröskel varje gång resultatet läses (`kvDomUnderK` i vymodellen).

## 2. En definition av kvinnodominerat

**Definitionen.** `arKvinnodominerad(pct, definition, grans)` och `konsklass(pct, definition, grans)` i
`src/lib/likvardighet.js` är den enda definitionen i verktyget (ADR-60). `pct` är andelen kvinnor i procent.

- *Mer än X %* (nyckeln `'do'`): kvinnodominerat när andelen är **mer än** gränsen.
- *X % eller mer* (nyckeln `'scb'`): kvinnodominerat när andelen är gränsen **eller mer**.
- **Exakt på gränsen.** Andelen avrundas till nio decimaler innan den jämförs, så att en andel som är exakt
  gränsen, till exempel 11 av 20 vid 55 %, hamnar på rätt sida oavsett hur den räknats (`nKv / n * 100` ger
  55,00000000000001).
- **Mansdominerat** speglas: samma prövning på andelen män (100 − `pct`). Vid gränsen 60 är en grupp med *Mer än*
  mansdominerad under 40 % kvinnor, med *eller mer* vid 40 % eller mindre.

Valen heter efter lydelsen, inte efter en avsändare (ADR-72): namnen och texterna står i `KV_DEFINITIONER` i
`src/lib/aidbas.js` (`kvDefinitionNamn`, `kvDefinitionText`), och källan för båda lydelserna står i `lagrum.md`. Nycklarna
`'do'` och `'scb'` är historiska och står kvar, så att sparade konfigurationsfiler fortsätter att läsas.
- **Övriga** är blandade. `konsklass` ger `'kvinnodominerad'`, `'mansdominerad'`, `'blandad'`, eller `''` när
  andelen är okänd; `arKvinnodominerad` ger `false` för en okänd andel.

**Gränsen** är kvinnotröskeln, standard 60 % (`KVINNO_TROSKEL_STANDARD`; beslut 2026-10-19, källan i `lagrum.md`).

**Valet** görs i Likvärdigt arbetes inställningar och gäller hela verktyget: kvinnotröskeln
(`state.likvardighet.kvinnoTrosholdPct`) och definitionen (`state.likvardighet.kvDomDefinition`, standard `'do'`).
I appen läses de genom `aidbasDefinition()` och `aidbasGrans()`, och `konsklassNu(pct)` i
`45-aid-bas-tabeller.js` anropar definitionen med dem. Texterna säger gränsen med valets lydelse, *mer än 60 %
kvinnor* eller *60 % kvinnor eller mer*: i appen `kvDomGransText()` och i rapportunderlaget `avsnittBlock`, båda med
`kvDefinitionText`.

**Jämn könsfördelning är något annat.** Lönestrukturs tabell över könsfördelningen per BAS-intervall, rutan *Ojämn
könsfördelning* på Översikt och måttet på statistisk styrka räknar en grupp som jämn när båda könen är minst 40 %.
Den gränsen är fast och följer varken kvinnotröskeln eller valet; en grupp med exakt 60 % kvinnor är jämn där, men
kvinnodominerad med *X % eller mer* vid gränsen 60. Ordlistan (*Jämn könsfördelning*) säger det.

**Var definitionen används:**

- I modellen: `aggregeraOrgKvDom` och `klassificeraStatistik`, som följer kvinnotröskeln (orkestratorn skickar
  den som gräns) i stället för fasta 60 %.
- `dominans` i `src/lib/aidbas.js` (tabellerna per AID-kod och BAS-intervall, ADR-57, och Lika arbetes kolumn
  Dominans genom `src/lib/vymodell-lika-arbete.js`), med `arJamforelseKlass` för jämförelsemängden (avsnitt 4).
- `prognosutfall` i `src/lib/loneoversyn.js`: Löneöversynens *Varav till kvinnodominerade grupper*.
- I appen genom `aidbasDefinition`/`aidbasGrans` och `konsklassNu`: Löneöversynens massregel (`36-loneoversyn.js`), diagrammet Krav mot lön
  (`34-likvardigt-arbete.js`), Lönepolitikens diagram (`75-lonepolitik.js`) och uppslaget i den nationella statistiken
  (`nationellAidKlass`, avsnitt 4; likvärdighetsanalysen läser bara andelen därifrån).
- Prioriteringen klassar inga grupper efter könsdominans (dess jämställdhetsmått bygger på gapet) och berörs inte.

## 3. Steg 1: de kvinnodominerade grupperna

`aggregeraOrgKvDom(data, kvinnoThr, K, definition)` grupperar organisationens rader per AID × BAS (nyckeln
`aid|bas`). Rader utan AID, utan BAS eller utan lön över 0 räknas inte. Varje grupp får antal, antal kvinnor
(`kon` som innehåller `kvinna`), andel kvinnor, klass, medianlön, lönerna och åldrarna (parallellt med lönerna, `null`
när åldern saknas; ålder 0 räknas som saknad, som i resten av verktyget; de används av åldersjusteringen i avsnitt 5).
Namnet (etikettnamnet) är `yrkeLabel`, annars `yrke`, annars
AID, från den rad vars text står på flest av gruppens rader (vid lika många den första i lönefilen; `namnrader`,
ADR-89). En grupp är AID-koden i BAS-intervallet, som i hela verktyget (ADR-89): två texter med
samma kod är en grupp.

Grupper med klassen `'kvinnodominerad'` blir **`orgKvDom`**, analysens subjekt; **alla övriga** blir `orgIckeKv`,
organisationens jämförelseetiketter (avsnitt 4). Båda sorteras efter antal, störst först.

**Minsta gruppstorlek tillämpas inte i steget:** också små kvinnodominerade grupper ingår, eftersom lagen kräver att
kvinnodominerat arbete prövas också när gruppen är liten. `K` (adaptern skickar `kInstalld()`) används bara för att räkna dem i diagnostiken
(`kvDomMedNLessThanK`), som fliken visar. Undantaget och vad det innebär för fliken och dess export står i
`k-troskeln.md` §4.

## 4. Steg 2: jämförelseetiketterna

**Jämförelsemängden** är alla grupper som **inte är kvinnodominerade** enligt vald definition (ADR-60):
mansdominerade och blandade. Med *Mer än* och gränsen 60 betyder det högst 60 % kvinnor, med *eller mer* under 60 %. Klassen och
könsandelen står på varje par (`maKlass`, `maKvinnoPct`; `maKvAndel` bär samma andel), för interna och externa
jämförelseetiketter. Tolkningen att jämförelsemängden är alla som inte är kvinnodominerade är ett förslag, inte prövat av
jurist; lagens regler om kvinnodominerat arbete beskrivs i `lagrum.md`.

**Filtret** `jamforelse: 'alla' | 'mansdominerade'` (`state.likvardighet.jamforelse`, standard `'alla'`, rutan
*Jämför bara med mansdominerade AID-etiketter* i flikens avsnitt Inställningar) begränsar mängden till de mansdominerade
(`state.likvardighet.jamforelse = 'mansdominerade'`). Det tillämpas i orkestratorn **innan** paren byggs, på
organisationens AID-etiketter, på statistikens rader och per BAS-intervall i statistiken (ett intervall utan mansdominerade
rader tas bort), så att reserven till jämförelsestatistiken per BAS fungerar som utan filter. Med filtret på återskapas
urvalet före ADR-60.

**Samma mängd** används i kandidatparen, *Lägre krav, högre lön*, *Hierarkisk jämförelse* och sammanfattningen per
BAS-intervall i tabellerna per AID-kod och BAS-intervall (`arJamforelseKlass` i `src/lib/aidbas.js`).

**Organisationens jämförelseetiketter** är `orgIckeKv` ur steg 1, grupperade per BAS av `orgIckeKvPerBas`.

**Jämförelsestatistikens jämförelseetiketter.** `klassificeraStatistik(statistik, nationellKlass, { definition, grans })`
tar rader med AID, BAS och median över 0; en rad vars AID inte bara är siffror är en rubrik för en grupp av etiketter
och hoppas över. Andelen kvinnor tas i första hand ur statistikens egen könsfördelning (`andelKv` mellan 0 och 100,
källan `'lokal'`), annars ur reserven `nationellKlass` (källan `'nationell'`); ger ingen av dem en andel räknas raden som
oklassificerad. Kvinnodominerade rader hoppas över; övriga blir kandidater med klass och källa, grupperade per BAS
(`statByBas`) och sorterade efter andel kvinnor. Diagnostiken räknar `klass.kvDom`, `klass.ickeKv`, `klass.blandat`
(hur många av kandidaterna som är blandade) och `klass.oklassificerad`, och `klassKalla` hur många andelar som kom
ur statistiken respektive reserven (`lokal` och `nationell`). Paret bär källan i
`maKlassKort`: `'intern'`, `'lokal'` eller `'nationell'`. Namnen säger källan, inte en avsändare: reserven är SKR:s
personalstatistik, inte SCB, och syns för användaren som *nationell statistik (SKR)*.

**Reserven för kvinnoandel** är den nationella personalstatistiken (ADR-34). Adaptern skickar `nationellAidKlass`:
en sexsiffrig AID-kod slås upp med `skrKvinnoandel` i `src/lib/skrreferens.js` — etiketten och sedan prefixet (tre
första siffrorna) i den del som organisationstypen väljer (kommuner, regioner eller båda, `_skrDel()`), och sist
etiketten och prefixet i båda delarna — och en kod med tre siffror som prefix. Andelen avrundas till en decimal.

**BAS-läget** (standard, när lönefilen saknar poäng): `byggPar` jämför **inom samma BAS-intervall**. För varje
kvinnodominerad AID-etikett används i första hand organisationens **egna** jämförelseetiketter i intervallet (`jamforKalla`
`'intern'`). Saknas sådana i intervallet används **jämförelsestatistiken** som reserv (`'extern'`), och diagnostiken
räknar det i `basMedExternFallback`. Statistikens rad för **samma AID-kod** som den kvinnodominerade AID-etiketten hoppas
över: samma kod på båda sidor jämför löneläget (fliken Löneläget), inte likvärdigt arbete. Raden kan annars bli
jämförelseetikett när andelen kvinnor klassas olika hos organisationen och i statistiken. Den räknas inte i
`basMedExternFallback` eller `möjligaPar`; är den intervallets enda rad finns ingen reserv. Saknas båda bildas inga par
för AID-etiketten.

**Poängläget.** Har lönefilen kolumnen Poäng bygger `_harledArbetsvarderingUrData` en tabell `aid|bas` → poäng
(det första värdet per grupp) i `state.arbetsvardering.byKey`, och `byggParPoang` ersätter `byggPar`. En
jämförelseetikett kvalificerar när dess poäng är högst den kvinnodominerade AID-etikettens poäng × (1 + band / 100) — lika eller
lägre krav — **även över BAS-gränserna**. Bandet är standard 5 % (`state.likvardighet.poangBandPct`, fältet *Räkna som
lika krav inom ± … %* i avsnittet *Arbetsvärdering med poäng*, 0–50). Bara organisationens egna jämförelseetiketter jämförs:
jämförelsestatistiken har inga poäng och används inte i poängläget (ADR-76). En kvinnodominerad AID-etikett utan
jämförelseetikett som kvalificerar får inga par. En kvinnodominerad AID-etikett utan poäng får inga par och räknas i
`kvUtanPoang`, som fliken visar. Diagnostikens `kravProxy` är `'poäng'`
eller `'bas'`.

## 5. Steg 3: paren

**Ett par** bildas när jämförelseetikettens median är **högre** än den kvinnodominerade AID-etikettens och skillnaden i
procent av den kvinnodominerade AID-etikettens median, `gapPct` = (median jämf. − median kv) / median kv · 100, är minst minsta skillnaden.
Par där jämförelseetiketten ligger lika eller lägre räknas i diagnostiken (`statLägreEllerLika`) men visas inte. Varje par
får skillnaden i kronor (`gapKr`) och procent, och `allvarsindex` = |`gapKr`| · antalet i den kvinnodominerade AID-etiketten
(kolumnen *Summa för gruppen (kr/mån)*). Paren sorteras efter `gapPct`, störst först.

**Minsta skillnad och antal par** (ADR-61):

| Värde | I verktyget (`state.likvardighet`) | Fältet i fliken | Modulens eget standardvärde |
|---|---|---|---|
| `minGapPct` | **0 %**: alla par där jämförelseetiketten har högre lön | *Visa bara par med minst … % skillnad (0 = alla)*, 0–50 | 0 |
| `topN` | **20 par** | *Visa max: … par*, 10–500 | 100 |

Med `state.likvardighet.minGapPct` 0 visas alla par där jämförelseetiketten har högre lön, och 5 % är ett valbart filter i
fältet för minsta skillnad. Tabellen visar de `topN` största; finns fler står raden *Tabellen visar de N största
skillnaderna av M par* och knappen *Visa alla M par*, som sätter `topN` till antalet par (minst 10). Modulens egna
standardvärden, 0 % och 100 par, gäller bara när den anropas utan inställningar, som i enhetstesterna; adaptern faller
också tillbaka på 100 om `topN` saknas i tillståndet. Allt som läser paren utanför fliken läser samma urval (`pairs`).

**Före urvalet räknas** i `byggPar` och `byggParPoang` (`parAntal`, `_parAntal` i lib): `totalt` (alla par som klarat
minsta skillnaden), `overDirektiv` (par där den kvinnodominerade AID-etikettens median i procent av jämförelseetikettens får
direktivmarkeringen, `direktivMarkering` ur `src/lib/status.js`, det vill säga en ojusterad löneskillnad på minst 5 %)
och `sakra` (par vars hela konfidensintervall ligger över 0). Nyckeltalet *Par att titta närmare på* visar `totalt` med
*varav M med ojusterad löneskillnad ≥ 5 %, S med säker skillnad*, så att direktivnivån syns utan att paren under den
döljs. Rutan *Lägst lön i % av jämförelsen* visar den kvinnodominerade AID-etikettens median i procent av
jämförelseetikettens.

**Konfidensintervallet** är ett bootstrap-intervall på medianskillnaden i kronor, 1 000 omdragningar, 95 %:
`percentilintervall` i `src/lib/stat.js`, med lika många dragningar under den nedre gränsen som över den övre (25 på
var sida, ADR-86).

- Interna par (`bootstrapMedianskillnadKr`): båda gruppernas löner dras om. Kräver minst 3 löner på varje sida, annars
  `null`.
- Externa par (`bootstrapMedianMotKonstantKr`): den kvinnodominerade AID-etikettens löner dras om mot statistikens median som
  konstant, eftersom statistiken saknar individdata. Kräver minst 3 löner och en median över 0.
- **Reproducerbart:** utan en injicerad slumpgenerator seedas bootstrappen per par ur parets egna löner (`slumpFor` ur
  `src/lib/rng.js`; för externa par lönerna och statistikens median). Dragningarna görs ur lönerna sorterade stigande,
  så att intervallet inte beror på radordningen i filen (ADR-86). Två körningar på samma underlag ger samma
  intervall, också med raderna i en annan ordning, så att ett exporterat underlag går att återskapa. Orkestratorn skickar `opts.rng` vidare orört; bara
  testerna injicerar en egen.
- Fliken visar intervallet med märket *säker skillnad* (hela intervallet över 0) eller *inom slumpfel*, och ett streck
  när intervallet saknas.

**Huvudmåttet** är den råa medianskillnaden: lagen prövar lönenivån som sådan.

**Den åldersjusterade skillnaden** (`aldersjusteradSkillnad`) räknas bara för interna par. I jämförelseetiketten skattas
log(lön) = a + b · ålder med OLS. Kraven är minst 10 personer med ålder (`ALDERS_GOLV_STANDARD`, opts `aldersGolv`) och
minst 5 års åldersspridning (`ALDERS_SPRIDNING_MIN`), och att den kvinnodominerade AID-etiketten har någon med ålder;
annars `null`. Lönen prediceras vid varje person med känd ålder i den kvinnodominerade AID-etiketten; eftersom
prediktionen är monoton i åldern motsvarar medianen av prediktionerna (`medianJusterad`) standardisering till den
delmängdens medianålder. Skillnaden räknas i kronor och procent mot samma delmängds medianlön (så att den sammanfaller
med parets råa skillnad när alla har känd ålder). Den visar hur mycket av skillnaden som kan bero på åldersstruktur.
Paret bär också medelåldern per sida (`kvMedelAlder`, `maMedelAlder`; `maMedelAlder` bara för interna par). Externa
par får `null`: jämförelsestatistiken saknar individdata. Ett par utan justerad skillnad finns kvar.

Den justerade skillnaden står i flikens kolumn *Justerad för ålder* (verktygstipset säger varför den saknas),
bevis-popupen (med medelålder per sida), flikens CSV- och Excel-export (med en metodrad) och rapportunderlagets
parblock. Utanför fliken lyder den samma regel som paret (`k-troskeln.md` §2). Texterna läser kraven 10 och 5 ur lib
(`ALDERS_GOLV_STANDARD`, `ALDERS_SPRIDNING_MIN`), och varför skillnaden saknas är `justeradSaknas` i vymodellen.

## 6. Lägre krav, högre lön

Med BAS som mått på kraven bildas kandidatparen bara inom samma BAS-intervall. Listan *Lägre krav, högre lön*
(`byggParLagreKrav`, ADR-25) tar med de par där en kvinnodominerad AID-etikett har **lägre medianlön** än en av
**organisationens egna** jämförelseetiketter (samma mängd som kandidatparen, avsnitt 4) i ett **strikt lägre**
BAS-intervall.

- **Bara organisationens egna AID-etiketter**, ingen reserv ur jämförelsestatistiken.
- **Alla lägre BAS-intervall** ingår; varje par bär antalet BAS-steg (`basSteg`, rangskillnaden).
- Samma `minGapPct` och `topN` som kandidatparen, och samma bootstrapintervall för interna par, seedat per par.
  Intervallen räknas bara för de par som behålls; sorteringen beror inte på dem, så resultatet blir detsamma.
- Sortering: störst skillnad i procent först, vid lika fler BAS-steg först.
- Paren bär kandidatparens fält för AID-etiketterna, medianerna, klassen, könsandelen och skillnaden, men inga åldersfält, och
  `jamforKalla` är `'intern'`.
- **Poängläget räknar inte listan** (`lagreKrav` är tom): där jämför kandidatparen redan över BAS-gränserna, och
  fliken säger det.

**BAS-rangen.** `basRangordning(allaBas)` ger bokstavens plats i alfabetet: A = 1, B = 2 och så vidare genom hela
alfabetet, så att alla BAS-intervall ingår (ADR-21). Ett BAS-värde som inte är en enda bokstav läggs efter bokstäverna,
i alfabetisk ordning sinsemellan. Ordningen är fast och går inte att ändra i verktyget: ingen panel, inget tillstånd och
inget fält i konfigurationsfilen; ett `basRang` i anropet ignoreras.

**Antagandet** bakom rangen är att varje bokstav motsvarar ett lika brett poängintervall i arbetsvärderingen, så att
ett BAS-steg alltid är ett intervall: B → D är två steg även när C saknas i underlaget. Listan vilar helt på att
BAS-ordningen speglar kraven, och fliken och rapportunderlaget säger att BAS är ett grovt mått som bör prövas mot
befattningsbeskrivningarna. Regressionerna räknar inte BAS som ett tal; var rangen i övrigt används står i
`regressionsmodellen.md` §3.

## 7. Var resultatet visas och vad som följer med ut

**Fliken Likvärdigt arbete** visar överst nyckeltalen (kvinnodominerade AID-etiketter, jämförelseetiketter, par att
titta närmare på, största skillnaden; `vymodellLikvardigtArbete`) och diagrammet *Krav mot lön* (`vymodellKravMotLon`: en punkt per AID-etikett som når `kTroskel()`, krav mot medianlön,
form och färg efter `konsklassNu`; med poäng placeras en grupp utan poäng efter sitt BAS-intervall). Avsnittet *Par att
titta närmare på* har kandidatparen som bild (de 14 paren med störst `allvarsindex`, `kandidatparRader`), partabellen (jämförelseetikettens
andel kvinnor och klass i kolumnen *Könsandel*) med bevis-popup och listan *Lägre krav, högre lön*. Avsnittet
*AID-etiketterna bakom jämförelsen* visar Steg 1, Steg 2a (organisationens jämförelseetiketter) och Steg 2b
(statistikens), med klass och den
nationella andelen kvinnor som referensvärde. Därtill inställningarna (avsnitt 8), metoden och diagnostiken.

**Flikens export** är CSV och Excel med metodblad (`exportLikvardighetCSV`, `exportLikvardighet`), med bland annat
kolumnerna *Jämf. % kvinnor* och *Jämf. klass*, den justerade skillnaden och inställningarna i metadata. Fliken och
dess export är undantagna från tröskeln och märks med undantaget (`k-troskeln.md` §4).

**Utanför fliken** redovisas ett par bara när båda grupperna når tröskeln, med antalet utelämnade angivet
(`_parForRedovisning`; listan över utdata står i `k-troskeln.md` §2). Det gäller också *Lägre krav*.

- **Rapportunderlaget** har blocket *Likvärdigt arbete* (med definitionen, jämförelsemängden och könsandelen i
  jämförelseetiketten; metodtexten säger att AID-etiketterna jämförs med AID-etiketter på samma nivå som inte är
  kvinnodominerade och att
  könsandelen står i tabellen), ett block per kandidatpar (faktastycke, tabell, den justerade skillnaden och frågor till
  verksamheten) och blocket *Lägre krav, högre lön* efter Likvärdigt arbete, med BAS-steg och frågorna.
- **Rapporten** (Word-utkastet och PDF-rapporten) tar paren med könsandelen i jämförelseetiketten, och JPA-protokollet
  med andel och klass (*Jämf. klass*).
- **Att göra** tar upp till 20 par, med jämförelseetikettens andel kvinnor och klass i titeln; processöversiktens steg 4
  följer dem (ADR-29).
- Översikten, Lönestruktur, handlingsplanen, gruppdossiern, BAS-dossiern (också *Lägre krav*), Löneöversyn, årsbokslutet
  och robusthetspanelen i Exportera (`robusthetLikvardighet`, som kör om analysen med kvinnotrösklarna 55, 60 och 65 och
  återställer tillståndet) läser samma par.

## 8. Inställningar och vad som sparas

**`state.likvardighet`** (`12-tillstand.js`):

| Fält | Standard | Vad |
|---|---|---|
| `kvinnoTrosholdPct` | 60 | Kvinnotröskeln i procent; fältet *Kvinnotröskel*, 50–70 i steg om 5 |
| `kvDomDefinition` | `'do'` | Definitionen av kvinnodominerat, `'do'` (*Mer än X %*) eller `'scb'` (*X % eller mer*); gäller hela verktyget (avsnitt 2) |
| `jamforelse` | `'alla'` | Jämförelsemängden, `'alla'` eller `'mansdominerade'` (avsnitt 4) |
| `minGapPct` | 0 | Minsta skillnad i procent (avsnitt 5) |
| `topN` | 20 | Högst så många par i resultatet (avsnitt 5) |
| `poangBandPct` | 5 | Bandet i poängläget (avsnitt 4) |
| `result` | `null` | Det senaste resultatet; nollställs när data eller inställningar ändras och av *Rensa all data* |

Avsnittet *Inställningar* i fliken säger *Standardvärden* eller *Anpassade värden* efter kvinnotröskeln, minsta
skillnaden, antalet par, definitionen och jämförelsemängden.

**Konfigurationsfilen** bär `likvardighet` med `kvinnoTroskelPct`, `kvDomDefinition`, `jamforelse`, `minstaGapPct` och
`antalPar` (tillståndets `kvinnoTrosholdPct`, `minGapPct` och `topN`; en fil i version 2 med de namnen läses också,
ADR-96). Vid inläsning prövas att talen ligger inom fältens gränser (kvinnotröskeln 50–70, minsta skillnaden 0–50, antalet
par minst 1, utan övre gräns eftersom *Visa alla* sätter det till hela listan), att `likvardighet.kvDomDefinition` är
`do` eller `scb` och att `likvardighet.jamforelse` är `alla` eller `mansdominerade`; ett ogiltigt värde avvisar filen.
Fältet `source` i äldre filer hoppas över. Värdena läggs över tillståndet och resultatet nollställs. Bandet för poäng
bärs inte.

**Organisationspaketet** bär bara jämförelsemängden (`installningar.jamforelse`, prövad som i konfigurationsfilen). Det
bär inte minsta skillnaden (ADR-61), antalet par, kvinnotröskeln eller definitionen.

## 9. Vakter

| Fil | Prövar |
|---|---|
| `tests/likvardighet.test.js` | Modulen direkt: klassningen i steg 1 och 2 med båda definitionerna vid gränsen, reserven för kvinnoandel, parbygget (intern före extern, reserven per BAS, minsta skillnad, sortering och `topN`, `parAntal` före urvalet, `allvarsindex`, intervallen), orkestratorn, bootstrappen, poängläget (inga par mot statistiken), *Lägre krav* (BAS-ordningen fast, sorteringen, tom i poängläget, intervallen bara för paren som behålls), `basRangordning`, åldersjusteringen, den enda definitionen (också `dominans`) och jämförelsemängden med filtret |
| `tests/vymodeller.test.js` | Vymodellen (B5.11, B5.12, I9): om jämförelsen kan genomföras, antalen, det största paret, anpassade val, poängläget, parets säkerhet, den åldersjusterade skillnaden, felresultatet och diagnostiken, diagrammet över kandidatparen och *Krav mot lön* (grupperna med minst k vid 10 och 25, nivån, avståndet, namnen) |
| `tests/drift.test.js` | Att adaptern delegerar till lib och översätter tillståndet till anropet, att den ger ett strukturerat resultat när lib kastar, och att lib ger reproducerbara konfidensintervall |
| `tests/aidbas.test.js`, `tests/aidbas-app.test.js` | Definitionen och jämförelsemängden i tabellerna per AID-kod och BAS-intervall; definitionen och jämförelsemängden i konfigurationsfilen; att definitionernas namn säger lydelsen och inte en avsändare (ADR-72) |
| `tests/likvardigt-arbete-app.test.js` | Demot: ett par där båda grupperna når tröskeln, Systemutvecklare (blandad) som jämförelseetikett i BAS C, standardvärdet 0 % och filtret 5 %, filtret *bara mansdominerade*, nyckeltalet och *Visa alla*, rapportunderlagets parblock; att paren räknas en gång vid inläsning, flikbyten och protokollet, och att fliken och valen nollställer resultatet; partabellens intervall och märke, att ett par under 5 % syns utan att något ändrats och fältets text; poängläget i fliken och att resultatet nollställs; att BAS-ordningen inte har panel, tillstånd eller fält i konfigurationsfilen, och att robusthetspanelen prövar Likvärdigt arbete |
| `tests/ktroskel-exporter.test.js` | Antalet små kvinnodominerade grupper med gällande tröskel, och att ett tröskelbyte inte räknar om paren |
| `tests/granssnitt-vyer.test.js` | Partabellens kolumner och att Översiktens tal är flikens |
| `tests/organisationspaket-app.test.js` | Organisationspaketets jämförelsemängd |
| `tests/organisationspaket.test.js` | Fältet `installningar.jamforelse` i paketet |
| `tests/rapportunderlag.test.js`, `tests/kanonymitet.test.js` | Blocket *Lägre krav* och tröskeln för paren och listan utanför fliken (`k-troskeln.md` §9) |
| `tests/skrreferens.test.js` | Uppslaget i den nationella statistiken |
