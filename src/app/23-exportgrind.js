// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ====================================================================
// 23-exportgrind.js — Exportgrinden (ADR-40)
//
// Flera exporter läser tabeller och diagram ur sidan. När minsta gruppstorlek ändras ritas en flik om först när
// den öppnas, och grinden här ser till att ingen export kan läsa ur en flik som inte är ritad med det som gäller nu.
//
// Två saker tillsammans:
//  1. När tröskeln ändras TÖMS varje flik som inte syns (tomFlikarUtom): tabellkroppar, diagram och flikens topp.
//     En flik som inte syns bär alltså aldrig tal från en tröskel som inte längre gäller, hur den än ritades.
//  2. En räknare (generationen) ökar vid samma tillfälle, och varje flik minns vid vilken generation
//     ritaFlik senast ritade den. De två funktioner som ALL export av tabeller respektive diagram går genom
//     (_tabellkopiaForExport och _diagramexportUnderlag) frågar grinden först: en flik som ritades före
//     ändringen ritas om innan något läses ur den. Går det inte, exporteras ingenting ur den — hellre en utebliven
//     export än en med fel tröskel.
// tests/ktroskel.test.js prövar varje exportväg mot detta.
// ====================================================================
// ---- Exportläget (ADR-51) ----
// På skärmen maskeras inget (kTroskel() är 1). Allt som lämnar verktyget ritas och räknas i exportläget, där
// kTroskel() är den inställda tröskeln. Ett byte av läge är som en ändrad tröskel: generationen ökar, så att
// grinden ritar om varje flik som läses, och efteråt ritas skärmen tillbaka. De två funktioner all export av
// tabeller och diagram går genom (_tabellkopiaForExport, _diagramexportUnderlag) går själva in i
// exportläget om anroparen inte redan gjort det, så ingen väg kan läsa skärmens omaskade tal.
import { flikInaktuellVid, skaRitasForeExport } from '../lib/exportgrind.js';
import { rapporteraFel } from './03-hjalpfunktioner.js';
import { _omritningForsok, _omritningssteg, _ritaOmAllaFlikar, _ritaOmAllaFlikarStegvis } from './06-k-troskel.js';
import { _rfBehallare, _rfZoomAterge, _rfZoomSpara, rensaFigur } from './10-diagramritare.js';
import { state } from './12-tillstand.js';
import { RENSA_BEHALLARE, RENSA_OVRIGT, RENSA_TABELLER } from './22-lonedatabehallare.js';
import { PANELGRUPPER, ritaFlik } from './31-navigering.js';
import { _exportSakraKopia, arDiagramKopia, utAllaDiagramEfterExport } from './74-alla-diagram.js';
export function iExportLage() { return state.kLage === 'export'; }
function _bytKLage(lage, { tur = false } = {}) {
    state.kLage = lage;
    // Allt som är ritat bär det andra läget. En exports tur och retur (tur) ändrar inget som visas när den är klar:
    // visningsversionen står kvar, och en flik som ritades om under exporten känns igen på sin generation (31-navigering.js).
    ritGenerationNy({ tur });
    // Inget räknat släpps: Lika arbetes minne har ett rum per tröskel (skärmens och exportens), bootstrap-KI:t och
    // styrkan läses per golv (statGolv är K_STANDARD på skärmen och kan vara högre i exportläget, ADR-103;
    // bootstrapKIGallande och styrkaGallande i 13-oversikt.js), och paren i likvärdigt arbete läser ingen tröskel. Livscykelns
    // bevisunderlag hör till det som är ritat.
    state._lifecycleCache = null;
}
const _ALLTID_EXPORT = new Set(['dokumentera', 'rapporttext', 'arbetet']);
/**
 * Ritar skärmen tillbaka efter en export: Översikts delar och den öppna fliken, när grinden ritade dem i exportläget
 * (`ritade`: flikarna som ritades under exporten), utom de tre dokumentationsflikarna (_ALLTID_EXPORT), som alltid ritas i
 * exportläget. Det som inte ritades under exporten visar fortfarande skärmens tal och rörs inte — de flikarna i sig ritar inga
 * andra flikar, och att rita om Översikt kostar sekunder på stora underlag. Flikar som inte syns töms inte: det de
 * bär är ritat med den inställda tröskeln (försiktigare än skärmen), och de ritas om när de öppnas.
 * @param {Set<string>} ritade
 */
function _ritaOmEfterExport(ritade) {
    if (!state.data.length) return;
    for (const [namn, flik, fn] of _omritningssteg()) {
        const ska = namn === 'gruppdossiern' || (!!flik && !_ALLTID_EXPORT.has(flik) && ritade.has(flik));
        if (ska) _omritningForsok(namn, fn);
    }
    // En kopia i Alla diagram som exporterades bär källans figur ur exportläget: samlingen ritas om på skärmen.
    _omritningForsok('Alla diagram', utAllaDiagramEfterExport);
}
/** Flikarna som är ritade i den generation som gäller nu (under en export: de som ritades i exportläget). */
function _ritadeNu() { return new Set([..._ritadVid].filter(([, g]) => g === _ritGeneration).map(([f]) => f)); }
/**
 * Kör fn i exportläget och går tillbaka till skärmläget efteråt (också när fn ger ett löfte eller kastar).
 * Nästlade anrop byter inte läge. Fn:s värde returneras.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
export let _exportDjup = 0;   // pågående exporter (nästlade eller överlappande i tid): skärmen ritas tillbaka när den sista är klar
let _exportBytteLage = false; // läget byttes av den export som började när ingen pågick, inte utifrån
let _exportZoom = new Map();  // skärmens utsnitt per behållar-id, bara medan en export pågår
export function medExportLage(fn) {
    // Den export som börjar när ingen pågår byter läge; när den sista pågående är klar, vilken som än började först, går
    // läget tillbaka och skärmen ritas tillbaka. Ett läge som satts utifrån (state.kLage = 'export') rörs inte.
    // Skärmens utsnitt (zoom) sparas när läget byts och läggs tillbaka när skärmen är ritad igen; i exportläget ritas allt utan dem.
    if (_exportDjup === 0 && !iExportLage()) { _exportZoom = _rfZoomSpara(); _bytKLage('export', { tur: true }); _exportBytteLage = true; }
    _exportDjup++;
    let synk = true;
    const tillbaka = () => {
        _exportDjup = Math.max(0, _exportDjup - 1);
        if (_exportDjup === 0 && _exportBytteLage) {
            _exportBytteLage = false;
            const ritade = _ritadeNu(), zoom = _exportZoom;
            _exportZoom = new Map();
            _bytKLage('skarm', { tur: true });
            _ritaOmEfterExport(ritade);
            _rfZoomAterge(zoom);
        }
    };
    try {
        const r = fn();
        if (r && typeof /** @type {any} */ (r).then === 'function') { synk = false; return /** @type {any} */ (r).finally(tillbaka); }
        return r;
    } finally { if (synk) tillbaka(); }
}

// ---- Förhandsvisning: skärmen i exportläget ----
/**
 * Visar flikarna som i det som lämnar verktyget: läget byts till export och det som syns ritas om (Översikts delar
 * och den öppna fliken; flikar som inte syns töms och ritas när de öppnas). Av igen ritar tillbaka på samma sätt.
 * Medan förhandsvisningen är på byter exporterna inte läge (de är redan i det). En export som pågår går före:
 * då byts inget. Svarar om läget byttes.
 * @param {boolean} pa
 * @param {{stegvis?: boolean}} [val] stegvis: med förloppsruta, som när tröskeln ändras från gränssnittet
 */
function sattForhandsvisning(pa, { stegvis = false } = {}) {
    if (_exportDjup > 0 || pa === iExportLage()) return false;
    _bytKLage(pa ? 'export' : 'skarm');
    document.body.classList.toggle('forhandsvisning', pa);
    const knapp = document.getElementById('btn-forhandsvisa');
    if (knapp) knapp.setAttribute('aria-pressed', String(pa));
    const banner = document.getElementById('forhandsvisning-banner');
    if (banner) banner.hidden = !pa;
    if (state.data.length) {
        if (stegvis) _ritaOmAllaFlikarStegvis();
        else _ritaOmAllaFlikar();
    }
    return true;
}
export function iForhandsvisning() { return document.body.classList.contains('forhandsvisning'); }

let _ritGeneration = 1;
export const _ritadVid = new Map();     // flik → generationen då den senast ritades klart
// Visningsversionen (ADR-81) ökar vid allt som kan ändra något som visas: varje inmatning i sidan utom ren navigering
// (31-navigering.js), varje ny generation utom en exports tur och retur, inläsning, rensning, en konfigurationsfil, ett
// paket och varje bakgrundsberäkning som blir klar. En färdigritad flik visas igen utan omritning bara när
// visningsversionen är densamma som när den ritades. Hellre en ökning för mycket än en för lite.
let _visningsversion = 0;
/** Något som kan ändra det som visas har hänt: ingen ritad flik visas igen som den är. */
export function visningNy() { _visningsversion++; }
export function visningsversion() { return _visningsversion; }
export const _ritasNu = new Set();      // flikar som ritas just nu (ritningen får läsa sina egna diagram)

/**
 * Något som styr vad som får visas har ändrats: allt som är ritat hittills är inaktuellt. Visningsversionen ökar
 * också, utom när det är en exports tur och retur (`tur`, se _bytKLage).
 * @param {{tur?: boolean}} [val]
 */
export function ritGenerationNy({ tur = false } = {}) { _ritGeneration++; if (!tur) visningNy(); }
export function ritGeneration() { return _ritGeneration; }
/** Ritades fliken före den senaste ändringen, utan att ha ritats om sedan dess? */
export function flikInaktuell(flik) { return flikInaktuellVid(_ritadVid.get(flik), _ritGeneration); }

/** Fliken som äger ett element, eller null för det som ligger utanför flikarna (dialoger, sidhuvud). */
export function _egFlikFor(el) {
    const panel = el && el.closest ? el.closest('.view-panel') : null;
    if (!panel) return null;
    const id = panel.id.replace(/^view-/, '');
    for (const [flik, paneler] of Object.entries(PANELGRUPPER)) if (paneler.includes(id)) return flik;
    return id;
}

/**
 * Ser till att fliken som äger elementet är ritad med det som gäller nu. Svarar sant när elementet får läsas:
 * fliken är aktuell (eller ritas just nu) och elementet sitter kvar i sidan. En omritning kan ha ersatt
 * elementet — då är det gamla inte längre i sidan, och svaret är falskt.
 */
export function exportSakra(el) {
    if (!el) return false;
    // En kopia i Alla diagram (74-alla-diagram.js) går till sin källa: källans flik säkras och kopian får dess figur.
    if (arDiagramKopia(el)) return _exportSakraKopia(el);
    const flik = _egFlikFor(el);
    if (!flik) return el.isConnected !== false;   // utanför flikarna (en dialog) — eller ett element som inte sitter kvar i sidan
    // Regeln (skaRitasForeExport, src/lib/exportgrind.js): en inaktuell flik ritas i det läge som gäller nu — i
    // exportläget också en flik som ritats direkt av en vy, så att skärmens tal aldrig läses som export (ADR-51).
    if (skaRitasForeExport(_ritadVid.get(flik), _ritGeneration, { ritasNu: _ritasNu.has(flik), exportLage: iExportLage() })) {
        try { ritaFlik(flik); } catch (e) { rapporteraFel(`exportgrinden (${flik})`, e); }
        // Fliken gick inte att rita om (också en som aldrig ritats genom navigeringen): ingenting exporteras ur den.
        if (_ritadVid.get(flik) !== _ritGeneration) return false;
    }
    return el.isConnected !== false;
}

/** Elementet med det id:t, efter att dess flik har säkrats. Null om det saknas eller inte får läsas. */
export function exportElement(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    if (!exportSakra(el)) { const ny = document.getElementById(id); return ny && ny !== el && exportSakra(ny) ? ny : null; }
    return document.getElementById(id);
}

/** Ritar om varje flik som har ritats någon gång men inte är aktuell — före en export som tar "allt som är ritat" (ZIP). */
export function exportSakraAlla() {
    for (const flik of [..._ritadVid.keys()]) {
        if (!skaRitasForeExport(_ritadVid.get(flik), _ritGeneration, { ritasNu: _ritasNu.has(flik) })) continue;
        try { ritaFlik(flik); } catch (e) { rapporteraFel(`exportgrinden (${flik})`, e); }
    }
}

/**
 * Tömmer det ritade innehållet i varje flik utom dem i `utom` (den öppna fliken och Översikt, som ritas om direkt).
 * Anropas när tröskeln ändras: en flik som inte syns ska inte bära tal från en tröskel som inte längre gäller —
 * varken i tabeller, i diagrammens figurer eller i flikens topp. Fliken ritas på nytt när den öppnas eller när en
 * export behöver den. Behållarna står i 22-lonedatabehallare.js; sidans fasta texter rörs inte.
 */
export function tomFlikarUtom(utom = new Set()) {
    visningNy();   // det som töms visas inte igen som det var (31-navigering.js)
    const ska = el => { const flik = _egFlikFor(el); return !!flik && !utom.has(flik); };
    for (const id of [...RENSA_BEHALLARE, ...RENSA_OVRIGT]) { const el = document.getElementById(id); if (el && ska(el)) el.innerHTML = ''; }
    for (const id of RENSA_TABELLER) { const tb = document.querySelector(`#${id} tbody`); if (tb && ska(tb)) tb.innerHTML = ''; }
    document.querySelectorAll('.view-panel table.data-table tbody').forEach(tb => { if (ska(tb) && !tb.closest('#hp-samverkan')) tb.innerHTML = ''; });
    for (const el of [..._rfBehallare]) if (!el.isConnected || ska(el)) { rensaFigur(el); el.innerHTML = ''; }
    document.querySelectorAll('.view-panel [id^="chart-"]:not(.chart-export-meny), .view-panel [id$="-diagram"], .view-panel .insight-box').forEach(el => { if (ska(el)) el.innerHTML = ''; });
    document.querySelectorAll('.view-panel .slutsatser, .view-panel .urvalsrad:not(#ak-urval)').forEach(el => { if (ska(el)) el.innerHTML = ''; });
    { const t = document.getElementById('ak-urval-text'); if (t && ska(t)) t.textContent = ''; }   // väljaren i samma rad hör till sidan
    document.querySelectorAll('.view-panel .avsnitt-nyckel').forEach(el => { if (ska(el)) { el.textContent = ''; el.classList.remove('ar-kritisk', 'ar-granska'); } });
    const tryck = document.getElementById('print-report');
    if (tryck) tryck.innerHTML = '';     // en färdig utskrift bär kopior av tabellerna
}

/** Det som körs vid laddning, i filens ordning; src/app/index.js anropar delarnas uppstart i sifferordning. */
export function uppstartExportgrind() {
    document.getElementById('btn-forhandsvisa')?.addEventListener('click', () => sattForhandsvisning(!iForhandsvisning(), { stegvis: true }));
    document.getElementById('btn-forhandsvisa-av')?.addEventListener('click', () => sattForhandsvisning(false, { stegvis: true }));
}
