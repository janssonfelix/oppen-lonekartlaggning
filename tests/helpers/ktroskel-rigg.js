/**
 * Gemensam rigg för k-tröskel-testerna (tests/ktroskel*.test.js).
 *
 * Samma idé som kanonymitet.test.js: grupper där alla har samma "omöjliga" lön, så att
 * varje gruppaggregat är lika med det värdet. Här finns två storlekar: MELLAN (20 personer)
 * ska synas vid tröskeln 10 och saknas vid 25; SMÅ (6 personer) ska synas först vid 5.
 *
 * Utbruten ur ktroskel.test.js när sviten delades i åtta filer, så att Vitest fördelar dem över arbetare.
 */
import { readFileSync } from 'node:fs';
import * as espree from 'espree';
import { createAppWindow } from './app-harness.js';
import { attributtext, egenText } from './attributtext.js';

export const STORA = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'], TOPP = 'S7';
export const MELLAN = ['A', 'B', 'C', 'D'], SENT_MELLAN = [31417, 32719, 33827, 34513];
export const SMA = ['E', 'F'], SENT_SMA = [35291, 36107];
export const FLIKAR = ['dashboard', 'filer', 'bestammelser', 'benchmark', 'matrix', 'likvardighet', 'struktur', 'kon', 'demografi',
                'prioritering', 'loneoversyn', 'handlingsplan', 'rapporttext', 'kvalitet', 'rapport', 'arbetet', 'info', 'forvaltare'];

export function byggDataset() {
    const rader = [];
    const rad = (bas, i, lon, aid, namn) => ({ bas, kon: i % 2 === 0 ? 'kvinna' : 'man', lon,
        alder: 25 + ((i * 7) % 40), yrke: `${aid} ${namn}`, aid: String(aid), yrkeLabel: namn, enhet: '' });
    STORA.forEach((bas, b) => { for (let i = 0; i < 150; i++) rader.push(rad(bas, i, 24000 + b * 800 + ((i * 37) % 900), 6000 + b, `Säkeryrke ${b}`)); });
    for (let i = 0; i < 150; i++) rader.push(rad(TOPP, i, 50000 + ((i * 37) % 900), 6900, 'Toppyrke'));
    MELLAN.forEach((bas, g) => { for (let i = 0; i < 20; i++) rader.push(rad(bas, i, SENT_MELLAN[g], 5300 + g, `Mellanyrke ${g}`)); });
    SMA.forEach((bas, g) => { for (let i = 0; i < 6; i++) rader.push(rad(bas, i, SENT_SMA[g], 5400 + g, `Småyrke ${g}`)); });
    return rader;
}
export const normalisera = t => t.replace(/(\d)[\s  ](?=\d)/g, '$1').replace(/[\u00a0\u202f]/g, ' ');

// Likvärdighetsanalysens par och yrkestabeller i fliken Likvärdigt arbete är undantagna från k (fliken prövar alla
// grupper, också små; exporten stämplas "undantag: Likvärdigt arbete"). Sedan ADR-60 är också små blandade grupper
// jämförelseyrken där. Diagrammet Krav mot lön och tabellerna per AID och BAS i samma flik prövas fortfarande.
export const LV_UNDANTAG = '#avsnitt-lv-par, #avsnitt-lv-underlag';
// Vyerna som är undantagna från k också i exportläget: Utforska (ADR-14), Personer att granska (ADR-23) och
// likvärdighetsanalysens par och underlag (LV_UNDANTAG).
export const EXPORTLAGE_UNDANTAG = `#view-utforska, #personer-att-granska, ${LV_UNDANTAG}`;
// Sentinelvärden som syns utanför de undantagna vyerna.
export function synliga(win, varden) {
    const ut = new Set();
    for (const el of [win.document.body, ...win.document.body.querySelectorAll('*')]) {
        if (el.closest(EXPORTLAGE_UNDANTAG)) continue;
        const text = normalisera(`${egenText(el)} ${attributtext(el)}`);
        for (const v of varden) if (text.includes(String(v))) ut.add(v);
    }
    return [...ut].sort();
}
/** Sätter fönstret i exportläget (ADR-51): vyerna ritas då med den inställda tröskeln, som exporterna läser dem. */
export const iExport = w => { w.__state.kLage = 'export'; return w; };
export function fonster(k = null, rader = byggDataset()) {
    const win = createAppWindow();
    if (k !== null) win.eval(`sattKTroskel(${k}, { fraga: false })`);
    win.__state.data = rader;
    win.__state.policy = [...STORA, TOPP, ...MELLAN, ...SMA].map(b => ({ bas: b, p10: 22000, med: 30000, p90: 52000 }));
    win.eval('fyllValjare(); lasUppFlikar();');
    return win;
}
// En liten fixtur för tester som bara prövar en stämpel eller en mening om tröskeln (utskriften, Word-utkastets
// sidfot, ZIP-filens bilder och Excel-fil, CSV, urklipp, diagramdata, gruppdossiern och rapportunderlaget), inte vilka
// grupper som syns: att bygga utdata på de ~1 150 raderna i
// fonster() tar flera sekunder per test. Samma radform och samma referens per BAS, men 116 rader: S1–S3 med 30
// personer var (båda könen; når tröskeln också vid 25), A med 20 (MELLAN: syns vid 10, saknas vid 25) och E med 6
// (SMA: under 10). Lönerna i A och E är deras sentinelvärden, som i byggDataset().
export const LITEN_BAS = [...STORA.slice(0, 3), MELLAN[0], SMA[0]];
export function byggLitetDataset() {
    const rader = [];
    const rad = (bas, i, lon, aid, namn) => ({ bas, kon: i % 2 === 0 ? 'kvinna' : 'man', lon,
        alder: 25 + ((i * 7) % 40), yrke: `${aid} ${namn}`, aid: String(aid), yrkeLabel: namn, enhet: '' });
    STORA.slice(0, 3).forEach((bas, b) => { for (let i = 0; i < 30; i++) rader.push(rad(bas, i, 24000 + b * 800 + ((i * 37) % 900), 6000 + b, `Säkeryrke ${b}`)); });
    for (let i = 0; i < 20; i++) rader.push(rad(MELLAN[0], i, SENT_MELLAN[0], 5300, 'Mellanyrke 0'));
    for (let i = 0; i < 6; i++) rader.push(rad(SMA[0], i, SENT_SMA[0], 5400, 'Småyrke 0'));
    return rader;
}
export function fonsterLitet(k) {
    const win = createAppWindow();
    if (k !== null) win.eval(`sattKTroskel(${k}, { fraga: false })`);
    win.__state.data = byggLitetDataset();
    win.__state.policy = LITEN_BAS.map(b => ({ bas: b, p10: 22000, med: 30000, p90: 52000 }));
    win.eval('fyllValjare(); lasUppFlikar();');
    return win;
}
export const ritaAlla = win => { for (const f of FLIKAR) win.__ritaFlik(f); };
// Öppnar fliken som användaren gör, genom menyn. Bara den öppna fliken ritas om
// när tröskeln ändras; övriga töms och ritas när de öppnas eller när en export behöver dem (23-exportgrind.js).
export const oppnaFlik = (win, flik) => { const n = win.document.querySelector(`.nav-item[data-tab="${flik}"]`); n.disabled = false; n.click(); };

// ===================================================================================
// Kön under tröskeln inuti en grupp över den.
//
// Fixturerna ovan ser inte de här läckorna: varje liten grupp har EN lön och jämn
// könsfördelning, så ett könsuppdelat mått går inte att skilja från gruppens eget. Här har
// grupperna olika lön per kön, och varje värde som inte får synas är unikt:
//
//  Y1–Y3  30 kvinnor på en lön och 1, 2 respektive 3 män på en annan (KON_MA). Gruppen ligger
//         över tröskeln vid både 10 och 25; männens lön, gapet och kostnaden får aldrig synas.
//         Kvinnornas löner ligger UNDER den säkra befolkningen, så att ingen percentil för
//         hela organisationen kan hamna på ett värde som ska vara dolt.
//  X      2 kvinnor och 2 män med var sin lön (ett 2-mot-2-gap).
//  7001   en ensam person i ett stort BAS, med rad i jämförelsestatistiken.
//  7300   en kvinna och en man i ett stort BAS (kostnaden att lyfta henne = hans lön minus hennes).
//  J      JPA-protokollets båda blad: 7500 med 30 kvinnor och 30 män, kvinnorna omkring 4 % lägre (Värt att granska, en
//         rad i blad 2), och 7501 med 3 kvinnor på en lön (J_KV) och 30 män. Intervallet har en säkerställd skillnad
//         (en rad i blad 3). Intervallets medelvärde för kvinnor i blad 3 minus 7500:s i blad 2 är de 3 kvinnornas
//         medellön, om inte protokollet undertrycker det (ADR-91).
//
// Jämförelsestatistik finns för varje AID och ställningstagande för varje BAS.
// ===================================================================================
export const KON_BAS = ['Y1', 'Y2', 'Y3'];
export const KON_KV = [22157, 22391, 22613];
export const KON_MA = [44519, 45613, 46817];
export const ENSAM = 31973, X_KV = 33211, X_MA = 41077, PAR_KV = 29417, PAR_MA = 38963;
export const J_KV = 22191;
export const KON_GAP = KON_BAS.flatMap((_, i) => {
    const pct = (KON_KV[i] / KON_MA[i] - 1) * 100, kvot = KON_KV[i] / KON_MA[i] * 100;
    return [pct.toFixed(2), kvot.toFixed(2)].flatMap(s => [s.replace('-', ''), s.replace('-', '').replace('.', ',')]);
});
// Samma gap med en decimal, som Word-utkastet och utskriften skriver det. Bara med tecken: "50.2" ensamt
// är för kort för en textsökning. Plustecknet är direktivets form (EU-lönerapporten, rapportens avsnitt om
// lönetransparens), där kvinnor lägre är ett positivt tal.
export const KON_GAP_1 = KON_BAS.map((_, i) => new RegExp('[-−+]' + ((1 - KON_KV[i] / KON_MA[i]) * 100).toFixed(1).replace('.', '[.,]') + '(?!\\d)'));
// En Excel-rad för Y1–Y3 med gapet eller kvoten med en decimal och utan tecken i en egen cell (EU-lönerapportens tal
// enligt direktivet, "Y1 | 31 | 22157 | 97 | 50.2"). Bara på gruppens egen rad: ensamt är talet för kort, och samma tal
// förekommer lagligt i andra celler (kvartilernas andel kvinnor). Cellerna är åtskilda med " | ".
export const KON_GAP_CELL = KON_BAS.flatMap((bas, i) => [(1 - KON_KV[i] / KON_MA[i]) * 100, KON_KV[i] / KON_MA[i] * 100]
    .map(v => new RegExp(`(?:^|\\| )${bas} \\|[^\\n]*\\| [-−+]?${v.toFixed(1).replace('.', '[.,]')}(?= \\||$)`, 'm')));
// Kostnaden att lyfta de 30 kvinnorna i Y1–Y3 till männens median: 30 × (männens lön − kvinnornas).
export const KON_KOSTNAD = KON_BAS.map((_, i) => 30 * (KON_MA[i] - KON_KV[i]));
// Kostnaderna avrundade som verktyget skriver kronor i tusental: «671 tkr» (Prioritering) och hela tusental (kostnaden i
// src/lib/prioritering.js). Formen «0,7 Mkr» är för kort för en textsökning och söks inte.
export const KON_KOSTNAD_TUSENTAL = KON_KOSTNAD.flatMap(v => [`${Math.round(v / 1000)} tkr`, Math.round(v / 1000) * 1000]);
// Får aldrig synas utanför undantagen vid 10 eller högre: enskildas och små gruppers löner, männens i Y1–Y3, de tre
// kvinnornas i 7501 (J_KV: ett kön under tröskeln i en grupp över den, med kvinnorna som det lilla könet) och
// kostnader som räknats ur dem.
export const KON_DOLDA = [...KON_MA, J_KV, ENSAM, X_KV, X_MA, PAR_KV, PAR_MA, ...KON_KOSTNAD, ...KON_KOSTNAD_TUSENTAL];

export function byggKonDataset() {
    const rader = byggDataset();
    const rad = (bas, kon, lon, aid, namn, alder = 40) => ({ bas, kon, lon, alder, yrke: `${aid} ${namn}`, aid: String(aid), yrkeLabel: namn, enhet: '' });
    KON_BAS.forEach((bas, g) => {
        for (let i = 0; i < 30; i++) rader.push(rad(bas, 'kvinna', KON_KV[g], 7101 + g, `Kvdom ${g + 1}`, 28 + i));
        for (let i = 0; i <= g; i++) rader.push(rad(bas, 'man', KON_MA[g], 7101 + g, `Kvdom ${g + 1}`, 41 + i));
    });
    rader.push(rad('X', 'kvinna', X_KV, 7002, 'Litet'), rad('X', 'kvinna', X_KV, 7002, 'Litet'), rad('X', 'man', X_MA, 7002, 'Litet'), rad('X', 'man', X_MA, 7002, 'Litet'));
    rader.push(rad('S1', 'kvinna', ENSAM, 7001, 'Ensamyrke'));
    rader.push(rad('S3', 'kvinna', PAR_KV, 7300, 'Parjobb'), rad('S3', 'man', PAR_MA, 7300, 'Parjobb'));
    // J: rader i JPA-protokollets blad 2 (7500) och blad 3 (intervallet), och 3 kvinnor i 7501 utanför blad 2.
    // Kvinnorna ligger omkring 4 % under männen: säkerställt och minst 3 %, men ingen kvinna mer än 5 % under männens
    // median (Löneöversyns individnivå), och de 3 kvinnorna i 7501 inte heller. Lönerna ligger under den säkra
    // befolkningen, som i Y1–Y3, så att organisationens percentiler inte flyttas till ett dolt värde.
    for (let i = 0; i < 30; i++) rader.push(rad('J', 'kvinna', 22100 + i * 10, 7500, 'Jpayrke', 28 + i), rad('J', 'man', 23000 + i * 10, 7500, 'Jpayrke', 29 + i));
    for (let i = 0; i < 30; i++) rader.push(rad('J', 'man', 23000 + i * 10, 7501, 'Restyrke', 30 + i));
    for (let i = 0; i < 3; i++) rader.push(rad('J', 'kvinna', J_KV, 7501, 'Restyrke', 35 + i * 4));
    return rader;
}
export const KON_ALLA_BAS = [...STORA, TOPP, ...MELLAN, ...SMA, ...KON_BAS, 'X', 'J'];
export function fonsterKon(k) {
    const win = createAppWindow();
    if (k !== null) win.eval(`sattKTroskel(${k}, { fraga: false })`);
    const data = byggKonDataset();
    win.__state.data = data;
    win.__state.policy = KON_ALLA_BAS.map(b => ({ bas: b, p10: 22000, med: 30000, p90: 52000 }));
    // En rad per AID×BAS; medianen ligger över varje lön i underlaget, så att varje grupp hamnar "under jämförelsen".
    const sedda = new Set();
    win.__state.statistik = data.filter(r => !sedda.has(r.aid + '|' + r.bas) && sedda.add(r.aid + '|' + r.bas))
        .map(r => ({ aid: r.aid, bas: r.bas, median: 61700, p10: 55000, p90: 71000 }));
    win.eval('fyllValjare(); lasUppFlikar();');
    return win;
}
export const harNagon = (text, varden) => varden.filter(v => text.includes(String(v)));
// Som harNagon men som ett eget tal: ingen siffra (eller siffra och tusentalsmellanrum) före och ingen siffra efter.
// För korta tal som könsgapen ("50,23"), som annars hittas inuti ett större belopp ("26 050,23" kr, ADR-105).
const _reTal = v => new RegExp(`(?<!\\d[\\s\u00a0\u202f]?)${String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`);
export const harNagonTal = (text, varden) => varden.filter(v => _reTal(v).test(text));
// ISO-tidsstämplar (konfigurationsfilen, exporternas metadata) tas bort innan utdata söks igenom: sekunder och
// millisekunder kan se ut som ett dolt värde ("…:48.30Z", "…:57.785Z" mot 57.7), och då föll testet bara när klockan
// råkade stå rätt.
export const utanTid = t => t.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g, '');
export async function laddaXlsx(w) {
    const { readFileSync } = await import('node:fs');
    w.eval(readFileSync(new URL('../../vendor/xlsx.mini.min.js', import.meta.url), 'utf8'));
    w.alert = () => {};
}
// ---- Vägarna ut, härledda ur bygget ----
// Ett anrop som lämnar verktyget: en nedladdning (laddaNer och diagrammens bildlänk), en arbetsbok, urklippet, ett
// utskriftsfönster och webbläsarens utskrift av PDF-rapporten. Sökningen går i dist/app.js, som fönstren kör, så att
// anropsstacken (noteraUtvag) och källan har samma rader.
const UTVAG = /(?<!function )\bladdaNer\(|\.download = |XLSX\.write(?:File)?\(|navigator\.clipboard\.write(?:Text)?\(|execCommand\(["']copy["']\)|window\.open\(|window\.print\(/g;
let _bygget = null;
/** dist/app.js med varje funktions läge (också de anonyma) och radernas början. */
function _byggetsFunktioner() {
    if (_bygget) return _bygget;
    const src = readFileSync(new URL('../../dist/app.js', import.meta.url), 'utf8');
    const funktioner = [];
    const ga = (n, namn = null) => {
        if (!n || typeof n.type !== 'string') return;
        if (/Function/.test(n.type)) funktioner.push({ namn: n.id?.name ?? namn, fran: n.range[0], till: n.range[1] });
        const barnNamn = n.type === 'VariableDeclarator' ? n.id.name : (n.type === 'Property' || n.type === 'MethodDefinition') ? n.key.name : null;
        for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach(c => ga(c, barnNamn)); else if (v && typeof v.type === 'string') ga(v, barnNamn);
    };
    ga(espree.parse(src, { ecmaVersion: 'latest', sourceType: 'script', range: true }));
    const radStart = [0, ...[...src.matchAll(/\n/g)].map(m => m.index + 1)];
    return (_bygget = { src, funktioner, radStart });
}
/** Den innersta funktionen som omsluter ett läge i bygget. */
const _innersta = (funktioner, i) => funktioner.filter(f => f.fran <= i && i < f.till).sort((x, y) => (x.till - x.fran) - (y.till - y.fran))[0] ?? null;
/** Varje väg ut i appen: källfilen, funktionen som gör anropet (namnet, när den har ett) och dess läge i bygget. */
export function utvagarIKallan() {
    const { src, funktioner } = _byggetsFunktioner();
    const moduler = [...src.matchAll(/^\/\/ (src\/[\w/.-]+\.js)$/gm)];
    return [...src.matchAll(UTVAG)].map(m => {
        const f = _innersta(funktioner, m.index);
        return { fil: moduler.filter(x => x.index < m.index).at(-1)[1].replace('src/app/', ''), funktion: f?.namn ?? '(anonym)', fran: f?.fran ?? -1 };
    });
}
/** Noterar funktionerna i appen på anropsstacken när något lämnar verktyget (w.__utvagar: deras lägen i bygget). */
export function noteraUtvag(w) {
    const { funktioner, radStart } = _byggetsFunktioner();
    w.__utvagar ??= new Set();
    for (const m of new Error().stack.matchAll(/app\.js:(\d+):(\d+)/g)) {
        const f = _innersta(funktioner, radStart[Number(m[1]) - 1] + Number(m[2]) - 1);
        if (f) w.__utvagar.add(f.fran);
    }
}

/**
 * Utgångar i src/app/ (funna av utvagarIKallan) som medvetet inte körs av samlaUtdata:
 * icke-löneexporter eller dokumenterade undantag. Varje annan utgång ska nås av riggen.
 */
export const RIGG_UTVAG_UNDANTAG = {
    '11-diagramexport.js': 'diagrambilden (SVG/PNG): bilders innehåll prövas inte i riggen (avsnitt 11); diagramdatan prövas av __diagramexportRader',
    '12-tillstand.js reserv': 'reserven när webbläsaren saknar urklippets API: samma text som kopieraTextTillUrklipp',
    '29-organisationspaket.js': 'organisationspaketet och verktygsfilen: inställningar och referens, inget ur lönefilen',
    '32-filinlasning.js': 'CSV-mallen och paketet ur organisationsfilen: rubriker och inställningar, inget ur lönefilen',
    '32-kolumnmappning.js laggTillImportprofilIPaket': 'importprofilen i organisationspaketet: rubriker och rader utan lönemått',
    '34-likvardigt-arbete.js': 'fliken Likvärdigt arbete är ett dokumenterat undantag från tröskeln (avsnitt 4)',
    '86-installningar.js': 'importprofilen som JSON: rubriknamn, inga lönemått (innehållet prövas av importprofilExport i samlaUtdata)',
};

let _senasteUtvagar = null;
export const senasteUtvagar = () => _senasteUtvagar;
/** Utgångar i källan utan täckning i `utvagar` eller `RIGG_UTVAG_UNDANTAG`, samt undantag som inte längre finns i källan. */
export function tackningUtvagar(utvagar) {
    const kalla = utvagarIKallan();
    const undantagen = u => RIGG_UTVAG_UNDANTAG[u.fil] || RIGG_UTVAG_UNDANTAG[`${u.fil} ${u.funktion}`];
    return {
        saknade: kalla.filter(u => !undantagen(u) && !utvagar.has(u.fran)).map(u => `${u.fil} ${u.funktion}`),
        oanvandaUndantag: Object.keys(RIGG_UTVAG_UNDANTAG).filter(n => !kalla.some(u => [u.fil, `${u.fil} ${u.funktion}`].includes(n))),
    };
}

// Varje arbetsbok som en export skriver, som { filnamn: text } (ett blad per stycke, celler åtskilda med " | ").
export function fangaBocker(w, kor) {
    const ut = {};
    w.XLSX.writeFile = (wb, namn) => {
        noteraUtvag(w);
        ut[namn] = normalisera(wb.SheetNames.map(b => `[${b}]\n` + w.XLSX.utils.sheet_to_json(wb.Sheets[b], { header: 1, raw: true })
            .map(r => r.map(c => String(c ?? '')).join(' | ')).join('\n')).join('\n'));
    };
    kor();
    return ut;
}
// Varje export som skriver en Excel-arbetsbok (XLSX.writeFile), som [namn, kör]. ZIP-filens arbetsbok skrivs med XLSX.write.
export const ARBETSBOCKER = [
    ['Excel alla flikar', w => w.eval('exportAlltTillExcel()')], ['protokollet', w => w.eval('exportJPAProtokoll()')],
    ['EU-lönerapporten', w => w.eval('exportEuRapport()')], ['handlingsplanen', w => w.eval('exportHandlingsplan()')],
    ['jämförelseexporten', w => w.eval('exportJamforelseExcel()')], ['Löneöversyn', w => w.eval('exportPrognos()')],
    ['Löneöversikten', w => w.document.getElementById('btn-export-excel').click()],
    ['prioriteringslistan', w => w.document.getElementById('btn-export-prio-excel').click()],
];
/** Det som en mallflik skriver till sitt utskriftsfönster (window.open) när `kor` körs. */
export function utskriftsfonster(w, kor) {
    let html = '';
    const d = w.document, open = w.open;
    w.open = () => (noteraUtvag(w), { document: { write: h => { html += h; }, close() {}, head: d.createElement('head'), createElement: t => d.createElement(t) }, focus() {}, print() {} });
    try { kor(); } finally { w.open = open; }
    return html;
}
export const utskriftAv = async (w, mall) => {
    // Urvalet ur rapportmodellen: 'komplett' betyder hela dokumentationen.
    w.eval(`sattRapportUrval(${JSON.stringify(mall === 'komplett' ? 'hela' : mall)})`);
    await w.eval('byggUtskriftsrapport()');
    return w.document.getElementById('print-report');
};


// Hjälpfunktioner för invarianten I4 och R1: skärmtexten utanför undantagen och varje utdataväg (se
// ktroskel-invarianter.test.js för vad som prövas och inte).
// Låddiagrammet per kön (avvikarna är enskilda löner).
export const INDIVIDDIAGRAM = new Set(['chart-kon-boxplot']);
export const UNDANTAGNA_VYER = '#view-utforska, #view-likvardighet, #personer-att-granska, #outliers-container';

export function skarmtext(w) {
    const ut = [];
    for (const el of [w.document.body, ...w.document.body.querySelectorAll('*')]) {
        if (el.closest(UNDANTAGNA_VYER) || el.closest('#print-report')) continue;
        ut.push(`${egenText(el)} ${attributtext(el)}`);
    }
    return ut.map(normalisera).join('\n');   // var för sig: annars läses två celler "26 833" och "27 198" som ett tal
}

// Förhandskontrollens råvärden (de tio första raderna i filen): märkord som inte finns någon annanstans i underlaget.
export const FK_RA = ['FKBAS', 'FKLON', 'FKALDER', 'FKKON', 'FKKOLUMN'];

// Vyerna vars diagram inte söks igenom (se I4): Likvärdigt arbete, Personer att granska och extremvärdeslistan.
const DIAGRAM_UNDANTAGNA_VYER = '#view-likvardighet, #personer-att-granska, #outliers-container';
/** Skälet till att ett ritat diagram inte prövas av I4 (ett namngivet undantag), eller null när det ska prövas. En kopia i
 *  Alla diagram har källans skäl. */
export function diagramUndantag(w, el) {
    const kalla = w.arDiagramKopia(el) ? w.diagramKopiaKalla(el) : el;
    if (!kalla) return null;
    if (kalla.closest(DIAGRAM_UNDANTAGNA_VYER)) return 'undantagen vy';
    if (INDIVIDDIAGRAM.has(kalla.id)) return 'INDIVIDDIAGRAM';
    if (!w.__exportTillaten(kalla)) return 'markeraUtanExport';
    return null;
}
// Diagramdatan som text, eller varför det inte finns någon: diagrammet ritas inte i exportläget, eller det ritas men allt i
// det hör till grupper under tröskeln.
const diagramText = (rader, ritat) => (rader.length ? rader.map(r => r.join(' | ')).join('\n')
    : ritat ? 'inget att exportera: allt i diagrammet hör till grupper under tröskeln' : 'inget att exportera: diagrammet ritas inte i exportläget (ADR-51)');
/** Varje diagram som diagramkärnan har ritat och som sitter i sidan, ur kärnans eget register (_rfBehallare, ADR-39),
 *  inte ur en väljare: id, om det är en kopia i Alla diagram, flik och undantaget. `steg` säger när det lästes. */
const ritadeDiagram = (w, steg) => w.__rfBehallare().filter(el => el.isConnected)
    .map(el => ({ id: el.id || '(utan id)', flik: w._egFlikFor(el), kopia: w.arDiagramKopia(el), steg, undantag: diagramUndantag(w, el) }));

export async function samlaUtdata(w) {
    const d = w.document;
    const ut = [];
    // Tidsstämplarna tas bort här, så att varje sökning i utdata slipper dem (utanTid).
    const lagg = (namn, text) => ut.push([namn, utanTid(String(text ?? '')).split('\n').map(normalisera).join('\n')]);
    await laddaXlsx(w);
    w.URL.createObjectURL = () => 'blob:x';
    let zipKlar = false;
    w.HTMLAnchorElement.prototype.click = function () { noteraUtvag(w); if (/\.zip$/.test(this.download)) zipKlar = true; };
    w.print = () => { noteraUtvag(w); };
    w.ClipboardItem = class { constructor(delar) { this.delar = delar; } };
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: {
        writeText: () => { noteraUtvag(w); return Promise.resolve(); },
        write: async () => { noteraUtvag(w); } } });
    // Förhandskontrollen som efter en inläsning: tio rader med märkorden som råvärden, en oanvänd kolumn och två
    // varningar (personnamn i fältet för AID-etikett, med antal och radnummer, och ålder ur födelseår), så att de syns i
    // Filer och kvalitet och i Att göra.
    w.eval(`state.forhandskontroll = byggForhandskontroll({
        rader: Array.from({ length: 10 }, (_, i) => ({ radnr: i + 2, anvands: true,
            ra: { bas: 'FKBAS', lon: 'FKLON', alder: 'FKALDER', kon: 'FKKON' },
            tolkat: { bas: 'S1', yrke: '6000 Säkeryrke 0', lon: 24000, alder: 40, kon: 'kvinna' },
            status: { lon: 'ok', alder: 'birthyear' } })),
        data: state.data, konVarden: [{ 'rå': 'FKKON', tolkat: 'kvinna', antal: state.data.length }],
        parseStats: { totalRaw: state.data.length, alderFromBirthYear: 10, yrkeNamn: 2, yrkeNamnRadnr: [3, 7] },
        headers: ['BAS', 'AID', 'Lön', 'Ålder', 'Kön', 'FKKOLUMN'],
        mappning: { bas: 'BAS', yrke: 'AID', lon: 'Lön', alder: 'Ålder', kon: 'Kön' }, k: kInstalld() })`);
    // Översikt som efter en inläsning, och en prognos i Löneöversyn så att utfallstabellen finns.
    w.eval('tomStatistikcacher(); ritaAtgardslista(); ritaKartlaggningensSteg(); ritaExtremvarden(); ritaValideringsrapport(); uppdateraAktivFlik();');
    // Två målbilder baserade på fixturens policy så att målbildsjämförelsens konsekvenstabeller ritas i Löneläget.
    w.__state.malbildJmf = {
        a: w.__state.policy.map(p => ({ ...p })),
        aNamn: 'Målbild A',
        aFilnamn: 'malbild_a.csv',
        b: w.__state.policy.map(p => ({ ...p, p10: p.p10 + 500, med: p.med + 500, p90: p.p90 + 500 })),
        bNamn: 'Målbild B',
        bFilnamn: 'malbild_b.csv'
    };
    w.eval('synkaJamforelseFlik();');
    // Påslaget är 100 %: då är varje grupps kostnad lika med gruppens lönesumma, och kostnaden för en
    // ensam person hennes lön — så att en omaskerad kostnad syns i textsökningen.
    Object.assign(w.__state.forecast, { generell: { mode: 'pct', value: 100 }, years: 3 });
    // En ögonblicksbild sparas och jämförs (Spara och jämför år), som användaren gör med knapparna, så att jämförelsen och
    // dess diagram (chart-snapshot-lutning) ritas; annars finns diagrammet aldrig i registret nedan.
    w.prompt = () => '';
    d.getElementById('btn-snapshot-save').click();
    d.getElementById('btn-snapshot-compare').click();
    const flikar = [...d.querySelectorAll('.nav-item[data-tab]')].map(e => e.getAttribute('data-tab'));
    for (const f of flikar) { w.__ritaFlik(f); await new Promise(r => setTimeout(r, 0)); }
    // Det som ritas efter flikens ritning: kvantilregressionens intervall i bakgrunden (_regKvantilKlar, som ritar om
    // regressionskortet) och det som skärmen ritar i nästa bildruta (livscykelns kurva). En bildruta som begärs efter
    // deras körs efter dem.
    await w.eval('_regKvantilKlar()');
    await new Promise(r => w.requestAnimationFrame(() => r()));
    const ritade = ritadeDiagram(w, 'skärmen');
    ut.diagram = ritade;
    w.eval('_fcAtgard(); _fcKanslighet();');
    d.getElementById('explore-inkludera-sma').checked = false;
    w.__ritaUtforska();
    // Robusthetspanelen (Dokumentera & exportera) räknas bara på knapptryck; här körs den direkt.
    w.eval("_ritaRobusthetResultat(document.getElementById('robusthet-body'))");
    lagg('robusthetspanelen', d.getElementById('robusthet-body').textContent);
    ut.push(['skärm: alla flikar', skarmtext(w)]);
    // Alla flikar ritade i exportläget: det som läget "Som i exporten" visar och det exporterna läser (ADR-51), med
    // Löneöversyns prognos som ovan. Samma undantag som i synliga(), och extremvärdeslistan (enskilda rader, som
    // Personer att granska; se I4); vägen prövas som en export. Läget återställs av medExportLage, och flikarna som
    // ritades i exportläget är inaktuella tills de öppnas eller en export behöver dem (23-exportgrind.js), som efter en export.
    lagg('skärm i exportläget: alla flikar', w.eval('medExportLage')(() => {
        for (const f of flikar) w.__ritaFlik(f);
        w.eval('_fcAtgard(); _fcKanslighet();');
        const rader = [];
        for (const el of [d.body, ...d.body.querySelectorAll('*')]) {
            if (el.closest(EXPORTLAGE_UNDANTAG) || el.closest('#outliers-container, #print-report')) continue;
            rader.push(normalisera(`${egenText(el)} ${attributtext(el)}`));
        }
        // Tabellerna i samma ritning, rad för rad, för differensprovet (tests/helpers/differens.js): löptexten ovan
        // har inga kolumner. Inga nya ritningar.
        ut.tabeller = [];
        for (const t of d.body.querySelectorAll('table')) {
            if (t.closest(EXPORTLAGE_UNDANTAG) || t.closest('#outliers-container, #print-report')) continue;
            const flik = t.closest('[id^="view-"]')?.id?.slice(5) ?? '';
            ut.tabeller.push({ namn: `skärm i exportläget: ${flik}${t.id ? ` #${t.id}` : ''}`, blad: normalisera(t.querySelector('caption')?.textContent ?? '').trim(),
                rader: [...t.querySelectorAll('tr')].map(tr => [...tr.children].flatMap(c => [normalisera(c.textContent).replace(/\s+/g, ' ').trim(),
                    ...Array(Math.max(0, (Number(c.getAttribute('colspan')) || 1) - 1)).fill('')])) });
        }
        return rader.join('\n');
    }));
    // Statistikens matchning i Löneläget: sammanfattningen ovanför tabellen och Beräkning & urval, ritade i exportläget
    // (där grupperna under tröskeln inte finns i raderna). Kolumnen Matchning följer med i tabellens CSV, Excel och
    // utskriften och i jämförelseexporten, som prövas nedan.
    lagg('Löneläget: statistikens matchning', w.eval(`medExportLage(() => { byggJamforelse(); return document.getElementById('benchmark-matchning-info').textContent
        + '\\n' + document.querySelector('details.audit-panel[data-audit-id="benchmark"] .audit-content').textContent; })`));

    lagg('Word-utkastet', w.__docDraftHtml());
    // Rapporttextens utkast: textrutans värde (skärmtexten läser inte en textrutas värde), med delen per BAS-intervall,
    // och rapportens avsnitt Lönekartläggning per BAS-intervall för sig (det står också i Word-utkastet och utskriften).
    w.__ritaFlik('rapporttext');
    lagg('rapportutkastet', d.getElementById('struktur-narrative').value);
    lagg('rapportmodell: basintervall', w.eval("(m => rmTillHtml({ ...m, avsnitt: m.avsnitt.filter(a => a.id === 'basintervall') }))(rapportModell())"));
    for (const b of w.__rapportunderlagBlock()) lagg(`rapportunderlag: ${b.id}`, w.__ruTillWordHtml(b) + '\n' + w.__ruTillText(b));
    lagg('Att göra-punkter', w.eval('JSON.stringify(medExportLage(() => byggAtgardslista()))'));
    w.eval('window.__csv = null; window.__csvOrig = _laddaNedCSV; _laddaNedCSV = rows => { window.__csv = rows; }');
    d.getElementById('btn-export-checklist')?.click();
    lagg('Att göra-CSV', (w.__csv || []).map(r => r.join(' | ')).join('\n'));
    w.eval('_laddaNedCSV = window.__csvOrig');

    // Alla diagram (74-alla-diagram.js): ingen ny utdata, men en ny väg till den. Varje grupp öppnas och varje kopias
    // diagramdata prövas som en egen väg; testet "kopiorna i Alla diagram" kräver att den är källans, rad för rad.
    // Kopior av de undantagna diagrammen hoppas över, som källorna nedan. Före ZIP-filen, som annars kan pågå (exportläget).
    const forra = d.querySelector('.nav-item.active[data-tab]')?.getAttribute('data-tab');
    oppnaFlik(w, 'utforska');
    d.getElementById('ut-flik-alla').click();
    for (const g of d.querySelectorAll('#ut-alla-grupper > details')) { g.open = true; g.dispatchEvent(new w.Event('toggle')); }
    ritade.push(...ritadeDiagram(w, 'Alla diagram').filter(e => e.kopia));
    // Alla kopior läses i ett och samma exportläge (som ZIP-filen gör): varje källflik ritas då en gång i exportläget.
    // Kopiorna tas ur kärnans register; en kopia vars källa inte ritas i exportläget får en väg som säger det.
    let kopior = 0;
    w.eval('medExportLage')(() => {
        for (const el of w.__rfBehallare().filter(e => e.isConnected && w.arDiagramKopia(e))) {
            if (diagramUndantag(w, el)) continue;
            kopior++;
            const rader = w.__diagramexportRader(el);
            lagg(`diagramdata (Alla diagram): ${el.id}`, diagramText(rader, !!w.diagramKopiaKalla(el)?._figur));
        }
    });
    if (kopior < 5) throw new Error(`för få kopior i Alla diagram (${kopior}) prövades`);
    d.getElementById('ut-flik-egna').click();
    if (forra) oppnaFlik(w, forra);

    for (const [namn, kor] of ARBETSBOCKER) {
        const bocker = fangaBocker(w, () => kor(w));
        if (!Object.keys(bocker).length) throw new Error(`${namn}: ingen arbetsbok skrevs`);
        for (const [fil, text] of Object.entries(bocker)) lagg(`${namn} (${fil})`, text);
    }
    // ZIP-filens Excel-fil (alla flikar): arbetsboken fångas när den skrivs till zip-filen.
    const zipBocker = [];
    const skriv = w.XLSX.write;
    w.XLSX.write = (wb, opt) => { noteraUtvag(w); zipBocker.push(wb); return skriv(wb, opt); };
    w.JSZip = class { file() {} generateAsync() { return Promise.resolve(new w.Blob(['x'])); } };
    // ZIP-filen ritar flikar och bilder i flera steg: vägarna nedan väntar tills den är nedladdad, annars ritar den om
    // flikar medan rapportens bilder görs.
    d.getElementById('btn-export-zip').click();
    for (let i = 0; i < 3000 && !zipKlar; i++) await new Promise(r => setTimeout(r, 20));
    if (!zipKlar) throw new Error('ZIP: filen laddades inte ner');
    w.XLSX.write = skriv;
    if (!zipBocker.length) throw new Error('ZIP: Excel-filen skrevs inte');
    for (const wb of zipBocker) lagg('ZIP Excel-filen', wb.SheetNames.map(b => `[${b}]\n` + w.XLSX.utils.sheet_to_json(wb.Sheets[b], { header: 1, raw: true }).map(r => r.join(' | ')).join('\n')).join('\n'));
    // Övriga utgångar som samlaUtdata annars läser via modellfunktioner, så att alla exportvägar noteras i __utvagar.
    d.getElementById('btn-config-save').click();
    await w.eval('exportWordUtkast()');
    d.querySelector('[data-csv-table]')?.click();
    d.getElementById('struktur-narrative-copy').click();
    const origBild = w.figurTillBild;
    w.figurTillBild = () => Promise.resolve('data:image/png;base64,AAAA');
    try {
        for (const sel of ['#btn-ru-kopiera-avsnitt', '[data-rapport-kopiera]', '[data-rapport-diagram]']) {
            d.querySelector(sel)?.click();
            await new Promise(r => setTimeout(r, 50));
        }
    } finally { w.figurTillBild = origBild; }

    // Varje tabell med CSV-knapp och varje ritat diagram, utom de undantagna vyerna (Utforska prövas med rutan av).
    const undantagen = el => !!el.closest(DIAGRAM_UNDANTAGNA_VYER);
    let tabeller = 0, diagram = 0;
    for (const knapp of d.querySelectorAll('[data-csv-table]')) {
        const id = knapp.getAttribute('data-csv-table');
        const t = d.getElementById(id);
        if (!t || undantagen(t)) continue;
        tabeller++;
        lagg(`tabell-CSV: ${id}`, w.__tabellTillMatris(id).map(r => r.join(' | ')).join('\n'));
    }
    // Varje diagram som diagramkärnan har ritat, ur dess register (_rfBehallare, ADR-39), inte ur en väljare: de som
    // skärmen ritade (efter bakgrundsräkningen och nästa bildruta, ovan) och de som exportläget ritar. Alla läses i ett
    // och samma exportläge, sedan varje ritad flik har ritats om i det (exportSakraAlla, som ZIP-filen gör): läses de ett
    // och ett ritas fliken om för varje, och en behållare som omritningen har ersatt hoppas då tyst över. Löneläget ritas
    // med statistiken i fixturen, så Överblickens diagram över statistikens spann (chart-jmf-statlage) är med; testet
    // kräver det. Ett diagram som inte får lämna verktyget (markeraUtanExport: Översiktens kopior, Personer att granska)
    // ger ingen diagramdata alls och räknas därför inte som en väg; att det förblir så prövar tests/alla-diagram.test.js.
    w.eval('medExportLage')(() => {
        w.exportSakraAlla();
        ritade.push(...ritadeDiagram(w, 'exportläget').filter(e => !e.kopia));
        const undantagna = new Set(ritade.filter(e => e.undantag).map(e => e.id));
        for (const id of new Set(ritade.filter(e => !e.kopia && !undantagna.has(e.id)).map(e => e.id))) {
            diagram++;
            // Ett diagram som finns på skärmen men inte i exportläget (t.ex. lönehistogrammet per kön) ger ingen
            // diagramdata: vägen noteras så att tystnaden inte ser ut som en läcka.
            const el = d.getElementById(id);
            const rader = el ? w.__diagramexportRader(el) : [];
            lagg(`diagramdata: ${id}`, diagramText(rader, !!d.getElementById(id)?._figur));
        }
    });
    if (tabeller < 5 || diagram < 5) throw new Error(`för få tabeller (${tabeller}) eller diagram (${diagram}) prövades`);


    // Gruppdossiern: textkopian lämnar verktyget (exportläget); det som visas på skärmen maskeras inte (ADR-51). En grupp
    // under tröskeln har ingen dossier i exportläget och kopieras inte (Kopiera säger det): den är ingen väg ut.
    for (const g of w.__gruppdossierKandidater()) {
        const text = w.medExportLage(() => { const dos = w.byggGruppdossier(g.key); return dos ? w.gruppdossierSomText(dos) : null; });
        if (text !== null) lagg(`gruppdossier ${g.key}`, text);
    }
    // BAS-dossiern: textkopian byggs i exportläget (basdossierText), för varje intervall som når den inställda tröskeln.
    for (const { bas } of w.eval('medExportLage(() => basdossierKandidater())')) lagg(`basdossier ${bas}`, w.basdossierText(bas));
    // Bilagan med gruppdossierer (förvald av): kryssas i här, och prövas i Word-utkastets HTML och i utskriften.
    w.eval("sattRapportUrval({ ordning: rapportUrval().ordning, med: [...RM_URVAL.hela.med, 'dossierer'] })");
    lagg('rapportmodell: dossierer', w.eval("(m => rmTillHtml({ ...m, avsnitt: m.avsnitt.filter(a => a.id === 'dossierer') }))(rapportModell())"));
    lagg('utskrift: med gruppdossierer', (await w.eval('byggUtskriftsrapport()'), d.getElementById('print-report').innerHTML.replace(/src="data:[^"]*"/g, '')));
    w.eval("sattRapportUrval('hela')");
    for (const mall of ['komplett', 'ledning', 'facklig']) lagg(`utskrift: ${mall}`, (await utskriftAv(w, mall)).innerHTML.replace(/src="data:[^"]*"/g, ''));
    // Utskriften av en mallflik (handlingsplanen och checklistan, skrivUtMallflik): varje knapp med data-print-view, som
    // användaren trycker på; det som skrivs till utskriftsfönstret.
    for (const knapp of d.querySelectorAll('[data-print-view]')) lagg(`utskrift av mallen: ${knapp.getAttribute('data-print-view')}`, utskriftsfonster(w, () => knapp.click()));
    // Förra årets bokslut (årets, ett år bakåt): rapportunderlagets block om förra året med tabellen Löneutveckling per
    // BAS-intervall, rapportens avsnitt och BAS-hantelns diagramdata. Sist, eftersom inläsningen ändrar tillståndet.
    // Importprofilerna lämnar verktyget som JSON (Exportera JSON i Inställningar) och i konfigurationsfilen: bara
    // rubriknamn, inga lönemått. En profil sparas som efter en mappning i kolumnmappningen.
    w.eval(`state.importprofiler = [profilFranMappning({ namn: 'Vår personallista', kalla: 'konfiguration',
        mappning: { bas: 'BAS', yrke: 'AID', lon: 'Månadslön', alder: 'Ålder', kon: 'Kön' }, rubriker: ['BAS', 'AID', 'Månadslön', 'Ålder', 'Kön'] })]`);
    lagg('importprofilerna (Exportera JSON)', w.eval('importprofilExport()'));
    const cfg = JSON.parse(JSON.stringify(w.__byggKonfiguration()));
    lagg('konfigurationsfilen: importprofilerna', JSON.stringify(cfg.importprofiler));
    lagg('konfigurationsfilen (hela)', JSON.stringify(cfg));
    // Konfigurationsfilens årsbokslut (nyckeltal, yrkesgrupper och BAS-intervall med lönespridningen) lämnar verktyget i filen.
    lagg('konfigurationsfilen: årsbokslutet', JSON.stringify(cfg.arsbokslut));
    cfg.arsbokslut.ar -= 1; cfg.arsbokslut.skapat = `${cfg.arsbokslut.ar}-11-01`;
    w.__cfg = cfg; w.eval("tillampaKonfiguration(window.__cfg); sattRapportUrval('hela')");
    const ars = w.__rapportunderlagBlock().find(b => b.id === 'arsjamforelse');
    if (!ars || !ars.tabeller) throw new Error('blocket om förra året saknar tabellen per BAS-intervall');
    lagg('rapportunderlag: arsjamforelse (med bokslut)', w.__ruTillWordHtml(ars) + '\n' + w.__ruTillText(ars));
    lagg('rapportmodell: arsjamforelse (med bokslut)', w.eval("(m => rmTillHtml({ ...m, avsnitt: m.avsnitt.filter(a => a.id === 'arsjamforelse') }))(rapportModell())"));
    w.__ritaFlik('arbetet');
    ritade.push(...ritadeDiagram(w, 'bokslut').filter(e => e.flik === 'arbetet'));
    const hantel = d.getElementById('chart-arsjamforelse-bas');
    if (!hantel || !hantel._figur) throw new Error('BAS-hanteln ritades inte');
    // Diagrammen i fliken med bokslutet inläst (BAS-hanteln och de andra), som ovan ur registret och i ett exportläge.
    w.eval('medExportLage')(() => {
        w.__ritaFlik('arbetet');
        ritade.push(...ritadeDiagram(w, 'bokslut').filter(e => e.flik === 'arbetet'));
        const bokslut = ritade.filter(e => e.steg === 'bokslut');
        for (const id of new Set(bokslut.filter(e => !bokslut.some(u => u.id === e.id && u.undantag)).map(e => e.id))) {
            const el = d.getElementById(id);
            lagg(`diagramdata: ${id} (med bokslut)`, diagramText(el ? w.__diagramexportRader(el) : [], !!d.getElementById(id)?._figur));
        }
    });
    _senasteUtvagar = w.__utvagar ?? new Set();
    ut.utvagar = _senasteUtvagar;
    return ut;
}

// ===================================================================================
// Differensprovet i invarianten (differensprov i tests/helpers/differens.js).
//
// Varje tabell i riggens utdata vars rubrikrad har en kolumn med medel, summa eller kostnad deklareras här: med
// kolumnerna för antal och mått och raden som är totalen, eller som inget att dela upp, med skälet. En rubrikrad utan
// deklaration fäller invarianten, och det är så en ny utdata får provet: Definition of Done kräver att den deklareras
// (.github/CONTRIBUTING.md punkt 3). Medianer och percentiler är aldrig mått här: de går inte att dela upp linjärt.
// En deklaration som inte längre känner igen någon tabell fäller också, så att den inte tyst slutar gälla.
// ===================================================================================
const TABELLERNA_PER_BAS = /^(Word-utkastet|utskrift: |Excel alla flikar|ZIP Excel-filen)/;
const ANDEL_KV = /^Andel kvinnor/;
export const DIFFERENS_DEKLARATIONER = [
    // Tabellerna per BAS-intervall (ADR-83): raden Alla räknas på hela underlaget, också de utelämnade intervallen.
    // Medellön och medelålder per kön har sitt antal som andel kvinnor av antalet.
    { namn: 'per BAS-intervall: Löneskillnader inom likvärdigt arbete', vag: TABELLERNA_PER_BAS,
        rubrik: /^BAS \| Antal \| Medellön alla \| Medellön män \| Medellön kvinnor \|/, antal: 'Antal', total: /^Alla$/,
        matt: [{ kolumn: 'Medellön alla' }, { kolumn: 'Medellön män', antal: { andel: ANDEL_KV, komplement: true } },
            { kolumn: 'Medellön kvinnor', antal: { andel: ANDEL_KV } }, { kolumn: 'Medelålder alla' },
            { kolumn: 'Medelålder män', antal: { andel: ANDEL_KV, komplement: true } }, { kolumn: 'Medelålder kvinnor', antal: { andel: ANDEL_KV } }] },
    // Medellönen per åldersgrupp prövas inte: antalet per åldersgrupp skrivs inte ut (k-troskeln.md avsnitt 2).
    { namn: 'per BAS-intervall: Löneskillnader i åldersgrupper', vag: TABELLERNA_PER_BAS,
        rubrik: /^BAS \| Antal \| Medelålder \| Medellön alla \| Medellön –34 år/, antal: 'Antal', total: /^Alla$/,
        matt: [{ kolumn: 'Medellön alla' }, { kolumn: 'Medelålder' }] },
    // JPA-protokollet: en rad per grupp (AID-etikett i BAS-intervall, ADR-89) eller BAS-intervall som redovisas, utan
    // totalrad; medelvärdet per kön har antalet per kön. Riggens intervall J ger en rad i varje blad, så att varje blad
    // för sig har för få rader för en delmängd; bladen mot varandra prövas av deklarationen efter dem.
    { namn: 'protokollet: Lika arbete (AID)', vag: /^protokollet/, blad: /^2\. Lika arbete/,
        rubrik: /^Nr \| AID-etikett \| BAS-intervall \| N totalt \| N kvinnor \| N män \|/, antal: 'N totalt', etikett: 'AID-etikett', total: 'delmängd', kanSaknaTotal: true,
        matt: [{ kolumn: 'Medelvärde kvinnor (kr)', antal: { kolumn: 'N kvinnor' } }, { kolumn: 'Medelvärde män (kr)', antal: { kolumn: 'N män' } }] },
    { namn: 'protokollet: Likvärdigt arbete (BAS)', vag: /^protokollet/, blad: /^3\. Likvärdigt arbete/,
        rubrik: /^Nr \| BAS-intervall \| N totalt \| N kvinnor \| N män \|/, antal: 'N totalt', etikett: 'BAS-intervall', total: 'delmängd', kanSaknaTotal: true,
        matt: [{ kolumn: 'Medelvärde kvinnor (kr)', antal: { kolumn: 'N kvinnor' } }, { kolumn: 'Medelvärde män (kr)', antal: { kolumn: 'N män' } }] },
    // Bladen mot varandra (ADR-91): intervallets medelvärde per kön i blad 3 minus gruppernas i samma intervall i blad 2
    // lämnar intervallets övriga personer av det könet, som inte får vara 1 till k − 1. Riggens intervall J har 3 kvinnor
    // utanför blad 2.
    { namn: 'protokollet: blad 3 minus blad 2 per BAS-intervall', vag: /^protokollet/,
        korsblad: { total: { blad: /^3\. Likvärdigt arbete/, rubrik: /^Nr \| BAS-intervall \| N totalt \|/, nyckel: 'BAS-intervall' },
                    delar: { blad: /^2\. Lika arbete/, rubrik: /^Nr \| AID-etikett \| BAS-intervall \| N totalt \|/, nyckel: 'BAS-intervall' } },
        matt: [{ kolumn: 'Medelvärde kvinnor (kr)', antal: 'N kvinnor' }, { kolumn: 'Medelvärde män (kr)', antal: 'N män' }] },
    // Löneöversyns fördelning per grupp: med riggens påslag på 100 % är kostnaden gruppens lönesumma. Tabellen har ingen
    // totalrad; varje rad prövas som total för andra. Summan mot bladet Sammanfattning (Använt) står i ett annat blad
    // och prövas i tests/ktroskel-loneoversyn-summor.test.js (ADR-70).
    { namn: 'Löneöversyn: Fördelning', vag: /^Löneöversyn/, blad: /^Fördelning$/,
        rubrik: /^BAS \| AID-kod \| n \| Andel kvinnor \(%\) \| Gammal median \| Ny median \| Förändring \(%\) \| Kostnad \(kr\/mån\)$/,
        antal: 'n', etikett: 'AID-kod', total: 'delmängd', matt: [{ kolumn: 'Kostnad (kr/mån)', typ: 'summa' }] },
    { namn: 'Löneöversyn: utfallstabellen i exportläget', vag: /^skärm i exportläget: loneoversyn/,
        rubrik: /^BAS \| AID-kod \| n \| Andel kv \| Gammal median \| Ny median \| Δ \| Kostnad \|/,
        antal: 'n', etikett: 'AID-kod', total: 'delmängd', matt: [{ kolumn: 'Kostnad', typ: 'summa' }] },
    { namn: 'Löneöversyn: Sammanfattning', vag: /^Löneöversyn/, blad: /^Sammanfattning$/, rubrik: /^Budgetläge \| % av lönesumman$/,
        inget: 'nyckel och värde för hela löneöversynen, inga grupper; summan mot bladet Fördelning prövas i tests/ktroskel-loneoversyn-summor.test.js' },
    { namn: 'Löneöversyn: kostnaden per år', vag: /^skärm i exportläget: loneoversyn/, rubrik: /^År \| Andel infört \| Ack\. kostnad/,
        inget: 'en rad per år för hela organisationen, inga grupper' },
    // Handlingsplanen och Prioritering: kostnaden att nå referensen per grupp som når tröskeln, en rad per grupp och
    // ingen totalrad. Kostnaden är (referens − median) × antal × 12 × påslaget, alltså en median och inget medel.
    { namn: 'handlingsplanen i rapporten', vag: /^(Word-utkastet|utskrift: )/, rubrik: /^Grupp \| Antal berörda \| Underlag \| Uppskattad kostnad \|/,
        inget: 'kostnaden att nå referensen per grupp som når tröskeln (en median), ingen totalrad' },
    { namn: 'handlingsplanen i rapportunderlaget och Rapporttext', vag: /^(rapportunderlag: |skärm i exportläget: rapporttext)/,
        rubrik: /^Åtgärd \| Grupp \| Antal berörda \| Underlag \| Uppskattad kostnad per år/,
        inget: 'kostnaden att nå referensen per grupp som når tröskeln (en median), ingen totalrad' },
    { namn: 'handlingsplanen i Excel', vag: /^handlingsplanen/, blad: /^Handlingsplan$/,
        rubrik: /^Åtgärd \| Grupp \(AID-etikett och BAS-intervall\) \| Antal berörda \|.*Beräknad kostnad \(kr\/år, inkl\. PO\)/,
        inget: 'kostnaden att nå referensen per grupp som når tröskeln (en median), ingen totalrad' },
    { namn: 'handlingsplanen i utskriften av mallen', vag: /^utskrift av mallen: view-handlingsplan/,
        rubrik: /^Åtgärd \| Grupp \(AID-etikett och BAS-intervall\) \| Antal berörda \|.*Beräknad kostnad \(kr\/år\)/,
        inget: 'kostnaden att nå referensen per grupp som når tröskeln (en median), ingen totalrad' },
    { namn: 'handlingsplanen i exportläget', vag: /^skärm i exportläget: handlingsplan/,
        rubrik: /^Åtgärd och grupp \| Grupp \(AID-etikett och BAS-intervall\) \| Antal berörda \|.*Beräknad kostnad \(kr\/år\)/,
        inget: 'kostnaden att nå referensen per grupp som når tröskeln (en median), ingen totalrad' },
    { namn: 'Prioritering i Excel', vag: /^(Excel alla flikar|prioriteringslistan|ZIP Excel-filen)/, blad: /^Prioritering$/,
        rubrik: /^Prioriteringsindex \(0–100, högt = först\) \| AID-etikett/,
        inget: 'medianer och kostnaden att nå referensen (en median) per grupp som når tröskeln, ingen totalrad' },
    { namn: 'Prioritering: tabellen', vag: /^(tabell-CSV: prio-table|skärm i exportläget: prioritering)/, rubrik: /^Prio \| AID-etikett \| BAS \| Status \| Antal \|/,
        inget: 'medianer och kostnaden att nå referensen (en median) per grupp som når tröskeln, ingen totalrad' },
    { namn: 'Prioritering: kostnadsdiagrammet', vag: /^diagramdata( \(Alla diagram\))?: (chart-prio-pareto|ut-diagram-chart-prio-pareto)/,
        rubrik: /^Serie \| Kostnad per (år|\d+ mån) \(kr\)/, inget: 'kostnaden att nå referensen per grupp som når tröskeln, ingen total' },
    { namn: 'Målbildsjämförelse: konsekvens per kön', vag: /^(skärm i exportläget: benchmark #malbild-konsekvens-kon-table|tabell-CSV: malbild-konsekvens-kon)$/,
        rubrik: /^Påverkan per kön \| N \(gemensamt spann\) \|/, inget: 'andelar och rörelser över P10/P90 per kön, inga medelvärden; kompletterande undertryckning prövas i malbild-jamforelse.test.js' },
    { namn: 'Målbildsjämförelse: konsekvens per grupp', vag: /^(skärm i exportläget: benchmark #malbild-konsekvens-table|tabell-CSV: malbild-konsekvens)$/,
        rubrik: /^.+ \| BAS \| N \| .+ \(under\/inom\/över\) \|/, inget: 'antal under/inom/över spann och medianläge per grupp över k, inga medelvärden' },
    // Var uppstår löneskillnaden (trappan): delar av skillnaden mellan könens medellöner, inte medel per grupp. Små
    // grupper räknas samman innan delarna räknas (ADR-87); ekvationssystemet prövas med lösaren i
    // tests/ktroskel-differens.test.js.
    { namn: 'Var uppstår löneskillnaden: trappans diagramdata', vag: /^diagramdata( \(Alla diagram\))?: /,
        rubrik: /^Serie \| x \| Skillnad i medellön \(kr\/månad\) \| Undre \| Övre \| Skillnad \(kr\/mån\)$/,
        inget: 'delar av löneskillnaden mellan könen, inga medel per grupp; prövas med lösaren i tests/ktroskel-differens.test.js (ADR-87)' },
    // Förklaringstext med nyckel och text.
    { namn: 'metodbladen', vag: /^(Excel alla flikar|ZIP Excel-filen|prioriteringslistan|handlingsplanen|protokollet)/,
        blad: /^(Metodik|Vägledning|5\. Metodik & rättslig grund)$/, rubrik: /./, inget: 'förklaringstext, inga tal' },
];

/**
 * Riggens små grupper, för differensprovets meddelanden och för tabeller utan totalrad: varje BAS-intervall,
 * AID-etikett och AID-etikett inom BAS-intervall med 1 till k − 1 personer, i hela gruppen och per kön.
 * @param {any[]} rader
 * @param {number} k
 */
export function smaGrupper(rader, k) {
    const ut = [];
    for (const [falt, nyckel] of [['BAS', r => r.bas], ['AID', r => r.aid], ['AID och BAS', r => `${r.aid} ${r.bas}`]]) {
        for (const [kon, urval] of [['', () => true], [', kvinnor', r => r.kon === 'kvinna'], [', män', r => r.kon === 'man']]) {
            const grupper = new Map();
            for (const r of rader.filter(urval)) { const g = grupper.get(nyckel(r)) ?? []; g.push(r.lon); grupper.set(nyckel(r), g); }
            for (const [namn, l] of grupper) if (l.length < k) ut.push({ namn: `${falt} ${namn}${kon}`, n: l.length, medel: l.reduce((s, v) => s + v, 0) / l.length });
        }
    }
    return ut;
}

// Texten närmast ett funnet värde, för ett felmeddelande som går att följa.
export const sammanhang = (text, v) => { const i = text.indexOf(String(v)); return text.slice(Math.max(0, i - 70), i + 30).replace(/\s+/g, ' '); };

// ===================================================================================
// Ett litet kön i regressionen, Löneöversyn, egna riktade rader och Ålder & karriär.
// ===================================================================================
// 60 kvinnor i två BAS och ett valfritt antal män med olika löner: organisationen är stor nog för
// regressionen (fast golv 5 per kön), men männen kan ligga under redovisningströskeln.
export const SJU_MAN = [41417, 42313, 43719, 44621, 45827, 46933, 47119];
export function fonsterMan(k, manLoner) {
    const w = createAppWindow();
    if (k !== null) w.eval(`sattKTroskel(${k}, { fraga: false })`);
    const rad = (bas, kon, lon, alder) => ({ bas, kon, lon, alder, yrke: '6000 Yrke', aid: '6000', yrkeLabel: 'Yrke', enhet: '' });
    const r = [];
    for (let i = 0; i < 60; i++) r.push(rad(i < 30 ? 'S1' : 'S2', 'kvinna', 25000 + i * 10 + (i % 7) * 130, 30 + (i * 3) % 25));
    manLoner.forEach((l, i) => r.push(rad(i % 2 ? 'S2' : 'S1', 'man', l, 38 + i * 3)));
    w.__state.data = r;
    w.eval('fyllValjare(); lasUppFlikar(); uppdateraAktivFlik();');
    return w;
}
// Ett tal som det skrivs med två decimaler, med punkt och med komma, utan tecken.
// Ett dolt lönegap får inte synas i någon av de former verktyget skriver det i: som skillnad (två decimaler) och,
// som kvinnors lön i procent av mäns (100 + skillnaden, en eller två decimaler) — med punkt
// eller komma.
export const tvaDec = v => { const s = Math.abs(v).toFixed(2), a1 = (100 + v).toFixed(1), a2 = (100 + v).toFixed(2); return [...new Set([s, a1, a2].flatMap(t => [t, t.replace('.', ',')]))]; };
export const somTal = v => new RegExp(String(v).replace('-', '[-\u2212]').replace('.', '[.,]'));
export const andelText = v => (100 + v).toFixed(1).replace('.', ',');

/** Elementets text med blanktecken hopslagna; tom sträng när elementet saknas. */
export const elementText = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

// Likvärdigt arbete i liten skala: ett kvinnodominerat yrke (5300) med 6 personer som bara blir ett
// kandidatpar vid tröskeln 5, och ett stort yrke (6000) för en egen rad.
export function fonsterParLikvardigt(k = 5) {
    const w = createAppWindow();
    const rader = [];
    const lagg = (n, kon, lon, bas, aid) => { for (let i = 0; i < n; i++) rader.push({ bas, kon, lon: lon + (i % 3) * 10,
        alder: 30 + (i * 7) % 30, yrke: `${aid} Yrke ${aid}`, aid, yrkeLabel: `Yrke ${aid}`, enhet: '' }); };
    lagg(30, 'kvinna', 25000, 'A', '6000'); lagg(30, 'man', 25500, 'A', '6000');
    lagg(20, 'man', 50000, 'C', '6100'); lagg(4, 'kvinna', 50000, 'C', '6100');
    lagg(6, 'kvinna', 36421, 'C', '5300');
    w.__state.data = rader;
    w.eval(`fyllValjare(); lasUppFlikar(); sattKTroskel(${k}, { fraga: false });`);
    w.alert = () => {};
    return w;
}
