// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
import { tolkaAnsvarskod } from '../lib/ansvar.js';
import { forhandskontrollGranser } from '../lib/forhandskontroll.js';
import { OBLIGATORISKA_ROLLER, profilFranMappning, valideraImportprofiler } from '../lib/importprofiler.js';
import { _avkodaCsv, _bedomAnsvarKolumn, _faltIRad, bladetsSlut, _gissaTabellformat, _hittaCsvRubrik, hittaRubrikrad, _pnrSampelSteg, delaRader, gissaKolumnmappning, hittaKansligaKolumner, rubrikgrupper, sallsyntaNamnrader, yrkeNamnNyckel } from '../lib/inlasning.js';
import { filStorlekFel } from '../lib/installningsgranser.js';
import { arKvinna, arMan } from '../lib/kon.js';
import { tolkaPaket } from '../lib/organisationspaket.js';
import { ordForAntal, stor } from '../lib/termer.js';
import { meddelaSkarmlasare, esc } from './01-html-och-tillganglighet.js';
import { doljLaddning, _importprofilFor, _importprofilKalla, _importprofilLista, importprofilText, laddaNer, rapporteraFel, visaLaddning } from './03-hjalpfunktioner.js';
import { ikon } from './03-ikoner.js';
import { _hittaAnsvarKolumn, _lonefilensRubriker, minimeraLonerad } from './06-uppgiftsminimering.js';
import { _kopplaNamnFalt, tillampaProfiletiketter, STANDARDPROFIL, sattJmfNamn, sattOrgNamn, synkaNamnFalt } from './07-standardinstallningar.js';
import { T } from './09-termer.js';
import { _rfUrvalGlom } from './10-diagramritare.js';
import { sattDiagramMarkering, nedborrningGlom } from './11-markering.js';
import { aterstallReferens, hamtaBasIntervall, state } from './12-tillstand.js';
import { raknaBootstrapKI, fyllValjare, ritaKartlaggningensSteg, ritaUnderlagetsKvalitet, ritaKravstatus, ritaNyckeltal } from './13-oversikt.js';
import { ritaExtremvarden } from './15-extremvarden-basrang.js';
import { ritaKonsistenskontroll, ritaValideringsrapport, synkaDatakvalitetspanel } from './16-inlasningskontroll.js';
import { _fkForFil, _fkPausa, _fkRaknaKon, _fkSlappVantande, _fkVantar, ritaForhandskontroll } from './17-forhandskontroll.js';
import { ritaAtgardslista } from './18-atgardslista.js';
import { _ritaDemoruta } from './20-demodata-diagnostik.js';
import { visningNy } from './23-exportgrind.js';
import { uppdateraDataskyddsbesked } from './25-dataskyddsinfo.js';
import { _aterstallInaktivitetstimer } from './28-vad-lagras-inaktivitet.js';
import { lasInInbakatPaket, _paketFilnamn, _synkaOrgTyp, _tomStatistik, skapaPaketMedImportprofil } from './29-organisationspaket.js';
import { _aktivFlik, _visaFilkortet, lasUppFlikar } from './31-navigering.js';
import { _fcGlomKnappresultat, _fcRensaParMal } from './36-loneoversyn.js';
import { ritaReferensKort } from './38-referensfiler.js';
import { ritaLoneoversikt } from './39-loneoversikt.js';
import { ritaAlderOchLon } from './40-alder-karriar.js';
import { lsBasVymodell, ritaLoneskillnadPerBas } from './41-lika-arbete.js';
import { korOLSRegression } from './51-lika-arbete-regressionskort.js';
import { _hpRensaDemoSkal } from './56-handlingsplan.js';

// ---- File Upload: Struktur CSV ----
// Radnummer i källfilen (Excel-numrering) på varje rårad — en Symbol, så att
// inläsningskontrollen och hamtaFalt inte ser den som en kolumn.
const _RADNR = Symbol('radnr');
const datafilFalt  = document.getElementById("file-input-data");
export const dataStatus = /** @type {HTMLElement} */ (document.getElementById("data-status"));

function kopplaSlappyta(dropId, inputId) {
    const drop = document.getElementById(dropId);
    const inp  = document.getElementById(inputId);
    if (!drop || !inp) return;
    // Input-elementet ligger INNE i drop-arean (HTML-struktur).
    // När användaren klickar på inputen triggar webbläsaren native fil-dialog,
    // OCH klicket bubblar upp till drop-arean som anropar inp.click() igen →
    // två dialoger öppnas. Därför: bortse från klick som har inputen som mål
    // (eller bubblar genom inputen) — då hanterar webbläsaren själv dialogen.
    drop.addEventListener("click", e => {
        if (e.target === inp || (inp.contains && inp.contains(/** @type {Node} */ (e.target)))) return;
        inp.click();
    });
    drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("drag-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag-over"));
    drop.addEventListener("drop", e => {
        e.preventDefault(); drop.classList.remove("drag-over");
        if (/** @type {DataTransfer} */ (e.dataTransfer).files.length) { /** @type {HTMLInputElement} */ (inp).files = /** @type {DataTransfer} */ (e.dataTransfer).files; inp.dispatchEvent(new Event("change")); }
    });
}

/**
 * Visar avvisningen när hittaKansligaKolumner har hittat en kolumn med personnummer eller namn.
 * @param {Array<{col:string, reason:string}>} sensitive
 */
function _ritaKansligAvvisning(sensitive) {
    const list = sensitive.map(s => `<li><code>${esc(s.col)}</code> – ${esc(s.reason)}</li>`).join('');
    dataStatus.innerHTML = `<div class="bak-varning-bg-gammal ram-v-3-kritisk rund-6 lh-1_55 marg-t-10 pad-14-16">
        <strong class="f-kritisk">${ikon('stopp')} Filen avvisad – uttaget är inte gallrat</strong><br>
        Följande kolumner verkar innehålla personnummer eller namn:
        <ul class="fs-sm marg-8-0-8-20">${list}</ul>
        <span class="text-dampad-sm">Ta bort kolumnerna i filen och försök igen. Verktyget kräver endast: ${T.niva.en}, ${T.enhet.en}, månadslön och kön (ålder är valfri). Personnummer och namn ska inte ingå i uttaget.</span>
    </div>`;
    dataStatus.className = "status-msg";
}

// Arbetsvärdering (poäng) härleds ur strukturdatans valfria Poäng-kolumn —
// en del av samma fil som BAS, INTE en separat uppladdning. Bygger samma
// interna struktur som likvärdighetsanalysen använder: Map "aid|bas" → poäng.
// Returnerar antal befattningar med poäng (0 = ingen kolumn → BAS-rank-proxy).
export function _harledArbetsvarderingUrData() {
    const byKey = new Map();
    let count = 0;
    for (const r of state.data) {
        if (r.poang == null || !isFinite(r.poang)) continue;
        const aid = (r.aid || r.yrke || '').toString().trim();
        if (!aid || !r.bas) continue;
        const key = aid + '|' + r.bas;
        if (!byKey.has(key)) { byKey.set(key, r.poang); count++; }
    }
    state.arbetsvardering = count > 0 ? { byKey, count, hasBas: true } : null;
    if (state.likvardighet) state.likvardighet.result = null;   // tvinga omberäkning
    return count;
}

/**
 * Glömmer det som gällde det förra underlaget när ett nytt läses in (en lönefil eller demot): urvalet och markeringen i
 * diagrammen, vägen tillbaka från en nedborrning, Löneöversyns knappresultat och sparade scenarier. Användarens egna
 * riktade rader står kvar (ADR-69); en rad på ett BAS-intervall som inte finns i underlaget märks i Löneöversyn.
 */
export function glomForraUnderlaget() {
    _rfUrvalGlom();
    sattDiagramMarkering(null);
    nedborrningGlom();
    _fcGlomKnappresultat();
    state.forecast.scenarios = { A: null, B: null };
}

/** Kör alla uppdateringar av gränssnittet som hör till en lyckad inläsning av lönefilen. */
function _efterInlastData() {
    // En riktig lönefil efter demot: demots namn, organisationstyp, ställningstagande och jämförelsestatistik
    // hör till den påhittade organisationen och tas bort (ADR-36).
    if (state.isDemo) {
        state.profile = { ...STANDARDPROFIL };
        // Demots sakliga skäl hör till demots grupper: en riktig fil kan ha samma AID och BAS.
        _hpRensaDemoSkal();
        // Klarmarkeringarna i Att göra bär demots AID och BAS.
        state._actionChecklistDone = new Set();
        if (state.policyKalla === 'demo') {
            aterstallReferens();
            aterstallFilruta('upload-cell-policy', 'upload-cell optional', 'Valfritt');
        }
        if (state.statistikKalla === 'demo') _tomStatistik();   // tömmer också filrutan
        synkaNamnFalt();
        _synkaOrgTyp();
        tillampaProfiletiketter();
        ritaReferensKort();
    }
    const varDemo = state.isDemo;
    state.isDemo = false;   // verklig uppladdning lämnar demoläge
    state.demoStort = false;
    // Organisationsfilens paket, som demot lade undan, gäller för den riktiga lönefilen som vid start.
    if (varDemo && state.paketInbakat && !state.paket) lasInInbakatPaket();
    glomForraUnderlaget();
    _ritaDemoruta();
    /** @type {HTMLElement} */ (document.getElementById("dashboard-summary")).style.display = "grid";
    const poangCount = _harledArbetsvarderingUrData();
    // Föreslagna riktade rader (kalla: 'par') prövas mot paren i den nya lönefilen, också när de lästs in ur en
    // konfigurationsfil innan det fanns en lönefil att pröva dem mot (ADR-69). Egna rader står kvar.
    _fcRensaParMal();
    lasUppFlikar();
    ritaNyckeltal();
    fyllValjare();
    ritaLoneoversikt();
    const bas = hamtaBasIntervall();
    dataStatus.textContent = `${state.data.length} rader · ${bas.length} BAS`;
    if (poangCount > 0) dataStatus.textContent += ` · arbetsvärdering: ${poangCount} befattningar (poängen mäter kraven i Likvärdigt arbete)`;
    dataStatus.className = "status-msg success";
    markeraFilrutaInlast('upload-cell-data', 'Inläst');
    ritaKravstatus();
    // Regressionen körs en gång i det här varvet och skickas vidare till underlagets kvalitet, processöversikten och
    // Att göra, som annars kör den var för sig på samma underlag (ADR-17: ett värde, ingen cache).
    const reg = korOLSRegression();
    ritaUnderlagetsKvalitet({ reg });
    ritaKartlaggningensSteg({ reg });
    uppdateraDataskyddsbesked();
    // Starta inaktivitetstimern (på som standard, kan stängas av)
    _aterstallInaktivitetstimer();
    ritaKonsistenskontroll();
    ritaExtremvarden();
    ritaValideringsrapport();
    ritaForhandskontroll();
    synkaDatakvalitetspanel({ reg });
    meddelaSkarmlasare(`Datafil inläst: ${state.data.length} personer i ${hamtaBasIntervall().length} ${ordForAntal(hamtaBasIntervall().length, T.niva)}. Analyserna är nu tillgängliga i menyn.`);
    doljLaddning();

    // Bootstrap-CI, åtgärdslista och skevhet tar merparten av inläsningstiden
    // vid stora underlag. De körs EFTER att gränssnittet målats (deferrade i två steg så
    // statusnotisen hinner synas). Flikbesök renderar ändå on-demand via
    // ritaFlik, och exporterna räknar själva det som saknas (se exportAlltTillExcel).
    _rensaBakgrundsTimers();
    const DEFER_NOTE = ' · förbereder analyser i bakgrunden…';
    const t1 = setTimeout(() => {
        const i1 = _bakgrundsTimers.indexOf(t1);
        if (i1 >= 0) _bakgrundsTimers.splice(i1, 1);
        if (dataStatus) dataStatus.textContent += DEFER_NOTE;
        const t2 = setTimeout(() => {
            const i2 = _bakgrundsTimers.indexOf(t2);
            if (i2 >= 0) _bakgrundsTimers.splice(i2, 1);
            try {
                ritaLoneskillnadPerBas(lsBasVymodell());
                ritaAlderOchLon("__ALLA__");
                raknaBootstrapKI();
                ritaAtgardslista();
            } finally {
                if (dataStatus) dataStatus.textContent = dataStatus.textContent.replace(DEFER_NOTE, '');
                visningNy();   // det som räknades i bakgrunden visas när fliken ritas om (ADR-81)
            }
        }, 50);
        _bakgrundsTimers.push(t2);
    }, 0);
    _bakgrundsTimers.push(t1);
}

// ---- CSV-mall: nedladdning ----
// Mallen som knappen laddar ner (uppstartFilinlasning): rubrikerna och tre påhittade exempelrader, så att den som
// börjar inte behöver gissa kolumnnamn. Mallens rubriker är rubriker som kolumnigenkänningen (TILLATNA_FALT) känner igen, alltså filens ord och inte
// verktygets; de byts inte med termerna (ADR-74).
const CSV_MALL_RUBRIKER = ['BAS-intervall', 'AID', 'Manadslon', 'Alder', 'Kon', 'Poang'];

// Beskedet för en gammal .xls-fil (formatet känns igen på sina första byte, _gissaTabellformat i src/lib/inlasning.js).
const XLS_FEL = 'Filen är i äldre Excel-format (.xls). Spara om som .xlsx eller .csv och försök igen.';

/**
 * Läser första bladet i en XLSX-buffer till rad-objekt (samma form som
 * PapaParse header:true ger), med rubrikradssökningen hittaRubrikrad (samma regel
 * som _hittaCsvRubrik — tål försättsrader i kalkylblad).
 * Cellvärden konverteras till strängar så resten av pipelinen (hamtaFalt,
 * tolkaTalStrikt, hittaKansligaKolumner) fungerar identiskt med CSV.
 *
 * @param {ArrayBuffer} buf
 * @param {Array<Array<string>>} synonymGroups - Som i _hittaCsvRubrik.
 * @param {number} [minHits=2]
 * @param {any[]} [profiler] - Importprofiler, som i _hittaCsvRubrik.
 * @returns {{headers:string[], rows:Array<Object<string,string>>, sheet:string}}
 * @throws {Error} om arbetsboken inte kan läsas eller saknar datarader.
 */
function _xlsxTillObjekt(buf, synonymGroups, minHits = 2, profiler = []) {
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellNF: true });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    // Tabellen byggs bara fram till de celler som har värden: ett uppblåst område i bladet låser annars fliken.
    const slut = bladetsSlut(ws);
    if (!slut) throw new Error('Excel-bladet är tomt.');
    if (ws['!ref']) {
        const omrade = XLSX.utils.decode_range(ws['!ref']);
        omrade.e = { r: Math.min(omrade.e.r, slut.r), c: Math.min(omrade.e.c, slut.c) };
        ws['!ref'] = XLSX.utils.encode_range(omrade);
    }
    const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    const refOmrade = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 } };
    const startRad = refOmrade.s.r;
    const startKol = refOmrade.s.c;
    if (!grid.length) throw new Error('Excel-bladet är tomt.');
    const hdrIdx = hittaRubrikrad(grid.map(r => [r || []]), synonymGroups, minHits, profiler).line;
    // En rubrik som återkommer döps om som PapaParse gör med CSV (Lön, Lön_1, …), så att den första kolumnen gäller i båda.
    const rubrikrad = (grid[hdrIdx] || []).map(h => String(h ?? '').trim());
    const antal = Object.create(null), anvanda = new Set(rubrikrad);
    const headers = rubrikrad.map(h => {
        if (!h || !antal[h]) { antal[h] = 1; return h; }
        let ny, t = antal[h]++;
        do { ny = h + '_' + t++; } while (anvanda.has(ny));
        anvanda.add(ny);
        return ny;
    });
    const rows = [];
    for (let i = hdrIdx + 1; i < grid.length; i++) {
        const r = grid[i];
        if (!r || !r.length) continue;
        const obj = {};
        let hasValue = false;
        headers.forEach((h, c) => {
            if (!h) return;
            const cell = ws[XLSX.utils.encode_cell({ r: startRad + i, c: startKol + c })];
            let s;
            if (cell && cell.t === 'n' && cell.z && XLSX.SSF?.is_date?.(cell.z)) {
                const d = XLSX.SSF.parse_date_code?.(cell.v);
                s = d && d.y && d.m && d.d
                    ? `${String(d.y).padStart(4, '0')}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`
                    : (r[c] == null ? '' : String(r[c]));
            } else {
                const v = r[c];
                s = v instanceof Date && !isNaN(v.getTime())
                    ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
                    : (v == null ? '' : String(v));
            }
            obj[h] = s;
            if (s.trim() !== '') hasValue = true;
        });
        obj[_RADNR] = startRad + i + 1;
        if (hasValue) rows.push(obj);
    }
    return { headers, rows, sheet: sheetName };
}

/**
 * Gemensam tabulär filläsning för uppladdningarna — CSV (alla kodningar,
 * preamble-tolerant, alla vanliga avgränsare) och Excel (.xlsx) via samma väg.
 * Callbacken får alltid ett resultatobjekt; ingen exception läcker ut.
 *
 * @param {File} file
 * @param {Array<Array<string>>} synonymGroups - Kolumnroller för rubrikradssökning.
 * @param {(res: {ok:true, format:string, encoding:string, headers:string[],
 *                rows:Array<Object<string,string>>}
 *             | {ok:false, error:string}) => void} utfall
 * @param {'stallningstagande'|'jamforelsestatistik'} typ - filtypen, som bestämmer storleksgränsen (FIL_MAX)
 */
export function lasTabellfil(file, synonymGroups, utfall, typ) {
    const nr = _nyLasning(typ);
    // En fil som blivit läst kan ändra det som visas, hur det än gick: ingen ritad flik visas igen som den är (ADR-81).
    // Ett fel i återanropet rapporteras; återanropet körs en gång per fil.
    /** @type {typeof utfall} */
    const callback = res => {
        try { utfall(res); }
        catch (err) { doljLaddning(); rapporteraFel(`inläsningen av ${typ === 'stallningstagande' ? 'ställningstagandet' : 'jämförelsestatistiken'}`, err); }
        finally { visningNy(); }
    };
    // Storleken prövas innan filen läses eller tolkas.
    const storlekFel = filStorlekFel(file.size, typ);
    if (storlekFel) { callback({ ok: false, error: storlekFel }); return; }
    const reader = new FileReader();
    // En fil som valdes efter den här gäller: den här läsningens resultat släpps.
    reader.onerror = () => { if (_senasteLasning(typ, nr)) callback({ ok: false, error: 'Kunde inte läsa filen.' }); };
    reader.onload = () => {
        if (!_senasteLasning(typ, nr)) return;
        /** @type {Parameters<typeof utfall>[0]} */
        let res;
        try {
            const buf = reader.result;
            const fmt = _gissaTabellformat(new Uint8Array(/** @type {ArrayBuffer} */ (buf)));
            if (fmt === 'xls-legacy') {
                res = { ok: false, error: XLS_FEL };
            } else if (fmt === 'xlsx') {
                const x = _xlsxTillObjekt(/** @type {ArrayBuffer} */ (buf), synonymGroups);
                res = { ok: true, format: `Excel (blad "${x.sheet}")`, encoding: 'XLSX', headers: x.headers, rows: x.rows };
            } else {
                const dec = _avkodaCsv(buf);
                const hdr = _hittaCsvRubrik(dec.text, synonymGroups);
                const csvText = hdr.line > 0
                    ? delaRader(dec.text).slice(hdr.line).join('\n')
                    : dec.text;
                // Rader med bara avgränsare (";;;") är tomma, som i Excel.
                const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: 'greedy', delimiter: hdr.delim });
                const rows = (parsed.data || []).filter(r => r && typeof r === 'object');
                const forsatt = hdr.line > 0 ? `, ${hdr.line} försättsrad${hdr.line > 1 ? 'er' : ''} överhoppad` : '';
                res = {
                    ok: true,
                    format: `CSV (avgränsare "${hdr.delim === '\t' ? 'TAB' : hdr.delim}"${forsatt})`,
                    encoding: dec.encoding,
                    headers: parsed.meta && parsed.meta.fields ? parsed.meta.fields.slice() : [],
                    rows
                };
            }
        } catch (err) {
            res = { ok: false, error: (err && err.message) ? err.message : 'Kunde inte tolka filen.' };
        }
        callback(res);
    };
    reader.readAsArrayBuffer(file);
}

// Läsningarna per filtyp ('lonefil', 'stallningstagande', 'jamforelsestatistik'): när två filer väljs i snabb följd gäller
// den som valdes sist, också om den första blir läst efter den.
/** @type {Object<string, number>} */
const _filLasningar = {};
function _nyLasning(typ) { _filLasningar[typ] = (_filLasningar[typ] || 0) + 1; return _filLasningar[typ]; }
function _senasteLasning(typ, nr) { return _filLasningar[typ] === nr; }

// Bakgrundstimers för uppskjutna beräkningar efter inläsning; töms vid omstart eller Rensa all data.
/** @type {ReturnType<typeof setTimeout>[]} */
const _bakgrundsTimers = [];
function _rensaBakgrundsTimers() {
    while (_bakgrundsTimers.length) clearTimeout(_bakgrundsTimers.pop());
}

/** Avbryter pågående bakgrundstimers och väntande filläsningar samt nollställer mappningens statusminnen. */
export function filinlasningRensa() {
    _rensaBakgrundsTimers();
    for (const typ of Object.keys(_filLasningar)) _filLasningar[typ] = (_filLasningar[typ] || 0) + 1;
    _senasteInlasningLyckades = false;
    _profilBesked = '';
}

/**
 * @param {File} file
 * @param {Object<string,string>|null} [kolumnmappning] - En ny kolumnmappning att läsa filen med (Tillämpa mappning,
 *   Återställ verktygets val). Den gäller när filen blir inläst; avvisas filen, går den inte att läsa eller väljs Avbryt
 *   gäller den förra mappningen igen.
 */
function lasInStrukturfil(file, kolumnmappning) {
    // Storleken prövas innan filen läses eller tolkas: en för stor fil lämnar det som var inläst orört.
    const storlekFel = filStorlekFel(file.size, 'lonefil');
    if (storlekFel) { dataStatus.textContent = storlekFel; dataStatus.className = 'status-msg'; return; }
    const nr = _nyLasning('lonefil');
    const franOversikt = _aktivFlik() === 'dashboard';
    // Behåll filreferensen (endast RAM) så "Tillämpa mappning & läs in igen"
    // alltid kan läsa om filen, även om filväljaren tömts. Nollas i rensaAllData.
    // Kolumnmappningen läser om den senast inlästa filen, också en som inte gav några rader; den sätts i finishLoad.
    visaLaddning();
    _profilBesked = '';
    /** @type {any} */
    let capturedHeaders = null;   // rubriker för kolumnmappnings-guiden

    // GDPR Art. 25.2: minimal data resident i minnet under parsning.
    // Streaming step-mode → en rad i taget. Var ⌈n/50⌉:e rad (_pnrSampelSteg) sparas
    // i en sample-buffer på högst 50 rader för hittaKansligaKolumner (värdebaserad upptäckt
    // över hela filen). Varje rad processas direkt till `parsed[]`, som bara har de
    // minimerade fälten; kontrollen körs när filen är läst, och fälls filen släpps allt.
    const SAMPLE_SIZE = 50;
    /** @type {any[]|null} */
    let sampleBuffer = [];
    const parsed = [];
    // Graderad räkning — distinguerar tomma fält
    // (legitima avsaknader) från ogiltiga fält (text där siffra förväntas).
    // Parse-spårning: vi loggar
    // separat per-anledning-räknare + upp till 3 exempel per anledning så
    // HR kan se exakt vilka mönster som föll ut. Inga PII sparas — bara
    // det specifika cell-värdet i den problematiska kolumnen (lönesiffran
    // eller åldersträngen) och dess maxlängd är 24 tecken.
    /** @type {{[k: string]: any, invalidLonExamples: string[], invalidAlderExamples: string[], missingKonExamples: string[]}} */
    const parseStats = {
        totalRaw: 0,
        excludedNoBas: 0,
        excludedZeroLon: 0,
        excludedMissingKon: 0,    // rec.kon tomt eller okänt format
        invalidLon: 0,            // icke-tom men oparsbar lön
        invalidAlder: 0,          // icke-tom men oparsbar ålder
        invalidAlderUtesluten: 0, // varav rader som ändå uteslöts (räknas inte två gånger i fullständigheten)
        alderFromBirthYear: 0,    // ålder tolkad om från födelseår (transparens)
        invalidLonExamples: [],   // upp till 3 exempel för audit-panelen
        invalidAlderExamples: [], // upp till 3 exempel
        missingKonExamples: [],   // upp till 3 exempel på okända kön-värden
        // Rader där fältet för AID-etikett ser ut att innehålla ett personnamn (namnmönster och sällsynt i filen,
        // sallsyntaNamnrader): bara antalet och de första radnumren (forhandskontrollGranser().namnRadnr), aldrig fältets text.
        // Sätts när filen är läst (_namnTillStats). Förhandskontrollen varnar på dem.
        yrkeNamn: 0,
        yrkeNamnRadnr: []
    };
    // Förhandskontrollen (17-forhandskontroll.js): de tio första raderna med filens råvärde och verktygets tolkning
    // (yrkets råvärde sparas inte), och kön-kolumnens värden med antal. Bara i minnet; släpps i finishLoad.
    const fkForsta = [];
    const fkKon = new Map();
    const FK_RADER = forhandskontrollGranser().antalRader;
    // Personnamn i fältet för AID-etikett: under inläsningen en räknare per text med namnmönster (yrkeNamnNyckel: texten
    // efter AID-koden i gemener) med antal och de första radnumren. Den töms i _namnTillStats när filen är läst, och när
    // filen avvisas eller inte går att läsa; kvar i parseStats blir bara antalet misstänkta rader och radnumren.
    const namnRaknare = new Map();
    const NAMN_RADNR = forhandskontrollGranser().namnRadnr;
    const _namnTillStats = () => {
        const s = sallsyntaNamnrader(namnRaknare, NAMN_RADNR);
        parseStats.yrkeNamn = s.antal;
        parseStats.yrkeNamnRadnr = s.radnr;
        namnRaknare.clear();
    };

    // AID:s ansvarskod (ADR-33): kolumnen väljs på första raden och godkänns
    // i finishLoad när hela filen är läst (≥ 95 % giltiga värden). Bara kolumnens värden
    // sparas under inläsningen, för bedömningen.
    let ansvarBedomd = false;
    const ansvarVarden = [];
    // Ansvarskolumnen sätts redan på första raden (minimeraLonerad behöver den). Fallerar
    // inläsningen efteråt ska den data som redan finns behålla sin kolumn.
    const tidigareAnsvarKolumn = state.ansvarKolumn;
    // Importprofilen (src/lib/importprofiler.js) väljs på filens rubriker innan första raden läses, så att kolumnuppslaget
    // och ansvarskolumnen använder den. Läses filen inte in gäller den förra filens profil igen.
    const tidigareImportprofil = state.importprofil;
    const valjImportprofil = headers => { state.importprofil = _importprofilFor(headers); };
    // Kolumnmappningen som filen läses med; den förra gäller igen om filen inte blir inläst (_aterstallTidigare).
    // En uttrycklig mappning (Tillämpa/Återställ) gäller genast; annars sätts den i _lasLonefil när läsningen inte har avbrutits.
    const tidigareKolumnmappning = state.columnMap;
    const nyKolumnmappning = kolumnmappning === undefined ? state.columnMap : kolumnmappning;
    if (kolumnmappning !== undefined) state.columnMap = nyKolumnmappning;
    const _aterstallTidigare = () => {
        state.ansvarKolumn = tidigareAnsvarKolumn;
        state.importprofil = tidigareImportprofil;
        state.columnMap = tidigareKolumnmappning;
    };
    // Kolumnen för varje fält slås upp på första raden, efter importprofilen; en ändrad mappning läser in filen på nytt.
    /** @type {any} */
    let rubriker = null;
    function processRow(row) {
        // Filens rubriker, inte radens nycklar: en kort rad i CSV saknar de sista kolumnerna.
        if (!rubriker) rubriker = _lonefilensRubriker(capturedHeaders);
        const falt = roll => _faltIRad(row, rubriker, roll);
        if (!ansvarBedomd) {
            ansvarBedomd = true;
            const kol = _hittaAnsvarKolumn(capturedHeaders);
            state.ansvarKolumn = kol ? { namn: kol } : null;
        }
        if (state.ansvarKolumn) ansvarVarden.push(row[state.ansvarKolumn.namn]);
        /** @type {any} */
        const rec = minimeraLonerad(row, rubriker);
        // Trunkera exempel-värden för att undvika att en hel rad fastnar
        const truncEx = v => {
            if (v == null) return '(tom)';
            const s = String(v).trim();
            if (!s) return '(tom)';
            return s.length > 24 ? s.slice(0, 24) + '…' : s;
        };
        // Spåra invalid-värden innan kasering — användaren ska se vad som gick fel
        if (rec._lonStatus === 'invalid') {
            parseStats.invalidLon++;
            if (parseStats.invalidLonExamples.length < 3) {
                parseStats.invalidLonExamples.push(truncEx(falt('lon')));
            }
        }
        if (rec._alderStatus === 'invalid') {
            parseStats.invalidAlder++;
            if (parseStats.invalidAlderExamples.length < 3) {
                parseStats.invalidAlderExamples.push(truncEx(falt('alder')));
            }
        }
        // Transparens: ålderskolumnen innehöll födelseår som räknats om till ålder
        if (rec._alderStatus === 'birthyear') parseStats.alderFromBirthYear++;
        // Personnamn i fältet för AID-etikett: råvärdet (före maskering och kortning) prövas på varje rad i filen, också
        // en rad som sedan faller bort. En text med namnmönster räknas i den tillfälliga räknaren; vilka som är sällsynta
        // nog att varna för avgörs när hela filen är läst (_namnTillStats).
        const namnNyckel = yrkeNamnNyckel(falt('yrke'));
        if (namnNyckel) {
            const v = namnRaknare.get(namnNyckel) || { antal: 0, radnr: [] };
            v.antal++;
            if (v.radnr.length < NAMN_RADNR) v.radnr.push(row[_RADNR] ?? null);
            namnRaknare.set(namnNyckel, v);
        }
        // Spåra rader utan användbart kön
        // (efter normalisering till lowercase utan icke-bokstäver).
        const konOk = typeof rec.kon === 'string' &&
                      (arKvinna(rec) || arMan(rec));
        const rawKon = falt('kon');
        if (!konOk && parseStats.missingKonExamples.length < 3) {
            parseStats.missingKonExamples.push(truncEx(rawKon));
        }
        _fkRaknaKon(fkKon, rawKon, konOk ? (arKvinna(rec) ? 'kvinna' : 'man') : null);
        /** @type {any} */
        let fkRad = null;
        if (fkForsta.length < FK_RADER) {
            const poangRa = falt('poang');
            const ansvarRa = state.ansvarKolumn ? row[state.ansvarKolumn.namn] : undefined;
            fkRad = {
                radnr: row[_RADNR] ?? null, anvands: false,
                ra: { bas: falt('bas'), lon: falt('lon'), alder: falt('alder'), kon: rawKon, poang: poangRa, ansvar: ansvarRa },
                tolkat: { bas: rec.bas, yrke: rec.yrke, lon: rec.lon, alder: rec.alder, kon: rec.kon, poang: rec.poang, ansvar: rec.ansvarsgrupp },
                status: { lon: rec._lonStatus, alder: rec._alderStatus,
                          poang: String(poangRa ?? '').trim() === '' ? 'empty' : rec.poang == null ? 'invalid' : 'ok',
                          ansvar: String(ansvarRa ?? '').trim() === '' ? 'empty' : tolkaAnsvarskod(ansvarRa) === null ? 'invalid' : 'ok' }
            };
            fkForsta.push(fkRad);
        }
        // Plocka bort spårningsfält innan state.data — Privacy by Design,
        // staten ska bara innehålla strikt minimerade fält
        const alderOgiltig = rec._alderStatus === 'invalid';
        delete rec._lonStatus;
        delete rec._alderStatus;
        const utesluts = () => { if (alderOgiltig) parseStats.invalidAlderUtesluten++; };
        if (!rec.bas)     { parseStats.excludedNoBas++; utesluts(); return; }
        if (rec.lon <= 0) { parseStats.excludedZeroLon++; utesluts(); return; }
        if (!konOk)       { parseStats.excludedMissingKon++; utesluts(); return; }
        rec.radnr = row[_RADNR] ?? null;
        if (fkRad) fkRad.anvands = true;
        parsed.push(rec);
    }

    function rejectFile(sensitive) {
        namnRaknare.clear();
        _aterstallTidigare();
        // Nolla bufferten direkt så raw rows blir GC-bara
        sampleBuffer = null;
        doljLaddning();
        _ritaKansligAvvisning(sensitive);
    }

    // Gemensam avslutning för CSV- och XLSX-vägen: committa state + UI.
    function finishLoad(metaText) {
        sampleBuffer = null;
        _namnTillStats();   // före förhandskontrollen, som varnar på antalet
        let ansvarNot = '';
        if (state.ansvarKolumn) {
            const b = _bedomAnsvarKolumn(state.ansvarKolumn.namn, ansvarVarden);
            if (b.godkand) {
                state.ansvarKolumn = { namn: b.namn, giltiga: b.giltiga };
                const antal = g => parsed.filter(r => r.ansvarsgrupp === g).length;
                ansvarNot = ` · ansvarskod: ${antal('ledning')} med ledningsansvar, ${antal('uppdrag')} med särskilt uppdrag`;
                const ogiltiga = ansvarVarden.filter(v => String(v ?? '').trim() !== '' && tolkaAnsvarskod(v) === null).length;
                if (ogiltiga) ansvarNot += `; ${ogiltiga} ${ogiltiga === 1 ? 'ogiltigt värde räknades' : 'ogiltiga värden räknades'} som inget särskilt ansvar`;
            } else {
                parsed.forEach(r => { r.ansvarskoder = null; r.ansvarsgrupp = null; });
                ansvarNot = ` · ansvarskod: kolumnen "${b.namn}" lästes inte (${b.giltiga == null ? 'inga värden' : Math.round(b.giltiga * 100) + ' % giltiga värden'}, minst 95 % krävs)`;
                state.ansvarKolumn = null;
            }
        }
        ansvarVarden.length = 0;
        // En fil utan användbara rader är inte inläst: den får inte låsa upp flikarna eller ersätta ett underlag som
        // redan ligger inne. Filen och dess rubriker behålls så att kolumnmappningen kan läsa om den.
        // Saknas en obligatorisk kolumn men raderna går att läsa läses filen in, och kolumnmappningen säger vad som saknas.
        const saknas = (capturedHeaders || []).length ? _kolumnerSomSaknas(capturedHeaders) : [];
        if (!parsed.length) {
            // Förhandskontrollen beskriver också en fil som inte lästes in: den visar varför raderna föll bort.
            // En fil som väntade på Läs in ersätts av den här.
            const fkEj = _fkForFil({ forsta: fkForsta, konVarden: fkKon, parseStats, headers: capturedHeaders || [], data: [], filnamn: file ? file.name : null });
            fkForsta.length = 0;
            fkKon.clear();
            _fkSlappVantande();
            state.forhandskontroll = { ...fkEj, ejInlast: true };
            ritaForhandskontroll();
            _aterstallInaktivitetstimer();   // de tio raderna på skärmen rensas också vid inaktivitet
            // Kolumnmappningen står kvar: med den pekar användaren ut kolumnerna i filen och läser in den igen.
            state.ansvarKolumn = tidigareAnsvarKolumn;
            state.importprofil = tidigareImportprofil;
            _senasteInlasningLyckades = false;
            state._lastStructureFile = file;
            state._dataHeaders = capturedHeaders || [];
            _visaEjInlast(saknas, parseStats);
            return;
        }
        // Förhandskontrollen byggs när ansvarskolumnen är bedömd; de insamlade råvärdena släpps direkt.
        const fk = _fkForFil({ forsta: fkForsta, konVarden: fkKon, parseStats, headers: capturedHeaders || [], data: parsed, filnamn: file ? file.name : null });
        fkForsta.length = 0;
        fkKon.clear();
        const nyAnsvarKolumn = state.ansvarKolumn, nyImportprofil = state.importprofil;
        const lasIn = () => {
            _fkSlappVantande();   // en fil som väntade på Läs in ersätts av den här
            state.ansvarKolumn = nyAnsvarKolumn;
            state.importprofil = nyImportprofil;
            state.columnMap = nyKolumnmappning;
            state.forhandskontroll = fk;
            state.data = parsed;
            state._lastStructureFile = file;
            state.filnamn = { ...(state.filnamn || {}), data: file ? file.name : null };
            state.dataAudit = parseStats;
            state._dataHeaders = capturedHeaders || [];
            _senasteInlasningLyckades = true;
            _efterInlastData();
            visaKolumnmappningOmBehov();   // visa guide om obligatoriska kolumner saknas
            // redovisa detekterat format (transparens)
            if (dataStatus) {
                dataStatus.textContent += ` · ${metaText}${ansvarNot}`;
                if (parseStats.alderFromBirthYear > 0) {
                    dataStatus.textContent += ` · ålder tolkad från födelseår (${parseStats.alderFromBirthYear} ${parseStats.alderFromBirthYear === 1 ? 'rad' : 'rader'})`;
                }
            }
        };
        // Stoppa och visa förhandskontrollen innan inläsning (Inställningar, standard av): filen väntar på Läs in,
        // och det tidigare underlaget behåller sin ansvarskolumn, importprofil och kolumnmappning så länge.
        if (state.forhandskontrollStopp) {
            _aterstallTidigare();
            _fkPausa(fk, lasIn);
            return;
        }
        lasIn();
    }
    function failLoad(msg) {
        sampleBuffer = null;
        namnRaknare.clear();
        _aterstallTidigare();
        doljLaddning();
        dataStatus.textContent = msg;
        dataStatus.className = 'status-msg';
    }

    // Läs bytes → sniffa format (XLSX/legacy XLS/text) → parsa via rätt väg.
    let detectedEnc = 'UTF-8', detectedDelim = ';';
    const _csvReader = new FileReader();
    // En fil som valdes efter den här gäller (_senasteLasning): den här läsningens resultat släpps.
    _csvReader.onerror = () => { if (!_senasteLasning('lonefil', nr)) return; failLoad('Kunde inte läsa filen.'); visningNy(); _beskedEfterOversikt(franOversikt); };
    // När filen är läst (inte bara när den valdes): ingen ritad flik visas igen som den är (ADR-81).
    _csvReader.onload = () => {
        if (!_senasteLasning('lonefil', nr)) return;
        try { _lasLonefil(); }
        catch (err) {
            // Ett oväntat fel får inte lämna laddningsrutan kvar. Lästes filen inte in, står det tidigare underlaget kvar.
            if (state.data === parsed) doljLaddning(); else failLoad('Lönefilen lästes inte in: ett internt fel avbröt inläsningen.');
            rapporteraFel('inläsningen av lönefilen', err);
        } finally { visningNy(); _beskedEfterOversikt(franOversikt); }
    };
    const _lasLonefil = () => {
      const buf = _csvReader.result;
      const fmt = _gissaTabellformat(new Uint8Array(/** @type {ArrayBuffer} */ (buf)));
      if (fmt === 'xls-legacy') {
          failLoad(XLS_FEL);
          return;
      }
      state.columnMap = nyKolumnmappning;
      if (fmt === 'xlsx') {
          // Excel-väg: hela bladet läses (kan inte strömmas), därefter exakt
          // samma pipeline som CSV — inläsningskontrollen på sample, sedan processRow.
          let x;
          try { x = _xlsxTillObjekt(/** @type {ArrayBuffer} */ (buf), rubrikgrupper(), 2, _importprofilLista()); }
          catch (err) { failLoad('Kunde inte läsa Excel-filen: ' + err.message); return; }
          capturedHeaders = x.headers.filter(h => h);
          valjImportprofil(capturedHeaders);
          parseStats.totalRaw = x.rows.length;
          const sensitive = hittaKansligaKolumner(x.rows, capturedHeaders);   // samplar själv jämnt över bladet
          if (sensitive.length > 0) { rejectFile(sensitive); return; }
          x.rows.forEach(processRow);
          x.rows.length = 0;   // släpp raw rows (GDPR: minimera residens)
          finishLoad(`Excel (blad "${x.sheet}")`);
          return;
      }
      // Text-/CSV-väg: avkoda → hitta rubrikrad (preamble-tolerant) → strömma.
      const _dec = _avkodaCsv(buf);
      detectedEnc = _dec.encoding;
      const hdrInfo = _hittaCsvRubrik(_dec.text, rubrikgrupper(), 2, _importprofilLista());
      detectedDelim = hdrInfo.delim || ';';
      // Filen delas i rader en gång: försättsraderna före rubriken tas bort, och filens
      // radnummer för varje datarad räknas ur samma rader. Papa hoppar över tomma rader och rader med bara
      // avgränsare och blanksteg (skipEmptyLines: 'greedy', som Excelvägen), så listan byggs med samma regel.
      // Citerade fält med radbrytning förskjuter numreringen (accepterad begränsning, ADR-23).
      const linjer = delaRader(_dec.text).slice(hdrInfo.line);
      const csvText = linjer.join('\n');
      const radLista = [];
      for (let j = 1; j < linjer.length; j++) if (linjer[j].split(detectedDelim).some(c => c.replace(/"/g, '').trim() !== '')) radLista.push(hdrInfo.line + j + 1);
      let radIdx = 0;
      // Var ⌈n/50⌉:e datarad sparas för inläsningskontrollen; n = filens icke-tomma datarader.
      const sampelSteg = _pnrSampelSteg(radLista.length);
      Papa.parse(csvText, {
        header: true, skipEmptyLines: 'greedy', delimiter: detectedDelim,
        step: (results) => {
            if (!capturedHeaders && results.meta && results.meta.fields) { capturedHeaders = results.meta.fields.slice(); valjImportprofil(capturedHeaders); }
            if (results.data) results.data[_RADNR] = radLista[radIdx++] ?? null;
            parseStats.totalRaw++;
            if (results.data && sampleBuffer && (radIdx - 1) % sampelSteg === 0 && sampleBuffer.length < SAMPLE_SIZE) sampleBuffer.push(results.data);
            processRow(results.data);
            // Defensivt: nolla referensen i results-objektet så PapaParse
            // inte kan retain'a raden i sin interna struktur.
            results.data = null;
        },
        complete: (results) => {
            if (!capturedHeaders && results?.meta?.fields?.length) {
                capturedHeaders = results.meta.fields.slice();
                valjImportprofil(capturedHeaders);
            }
            if (!capturedHeaders && linjer.length && linjer[0].trim()) {
                const hdrParsed = Papa.parse(linjer[0], { header: true, delimiter: detectedDelim });
                if (hdrParsed?.meta?.fields?.length) {
                    capturedHeaders = hdrParsed.meta.fields.slice();
                    valjImportprofil(capturedHeaders);
                }
            }
            // Inläsningskontrollen på samplet från hela filen; fälls filen släpps de lästa raderna.
            if (sampleBuffer && sampleBuffer.length > 0) {
                const sensitive = hittaKansligaKolumner(sampleBuffer, capturedHeaders);
                if (sensitive.length > 0) {
                    parsed.length = 0;
                    rejectFile(sensitive);
                    return;
                }
                sampleBuffer.length = 0; // släpp raw rows
            }
            const preambleNote = hdrInfo.line > 0 ? ` · ${hdrInfo.line} försättsrad${hdrInfo.line > 1 ? 'er' : ''} överhoppad` : '';
            finishLoad(`${detectedEnc} · avgränsare "${detectedDelim === '\t' ? 'TAB' : detectedDelim}"${preambleNote}`);
        },
        error: () => failLoad('Fel vid CSV-parsning. Kontrollera filen.')
      });
    };
    _csvReader.readAsArrayBuffer(file);
}
/**
 * Lönefilen valdes på Översikts startyta. Beskeden om filen står i lönefilskortet i Filer och kvalitet: lästes filen inte
 * in, visas kortet; saknar den en obligatorisk kolumn, visas kolumnmappningen. Har inläsningen redan visat Filer och
 * kvalitet (kolumnmappningen, förhandskontrollen) görs inget mer.
 */
function _beskedEfterOversikt(franOversikt) {
    if (!franOversikt || _aktivFlik() !== 'dashboard') return;
    if (!state.data.length) {
        _visaFilkortet('upload-cell-data', 'file-input-data', 'Lönefilen lästes inte in. Beskedet står i lönefilskortet under Filer och kvalitet.');
        return;
    }
    if (document.querySelector('#column-map-panel select.colmap-saknas')) _visaKolumnmappning();
}

// Kolumnmappnings-guide. Visas efter inläsning om en obligatorisk roll
// inte kunde auto-matchas mot någon CSV-rubrik (olika personalsystem döper
// kolumner olika). Låter användaren peka ut rätt kolumn och läsa in igen.
// Vilka roller som är obligatoriska står i OBLIGATORISKA_ROLLER (lib/importprofiler.js); ålder är valfri men
// rekommenderad (ADR-64).
export const KOLUMNMAPPNING_ROLLER = [
    { role: 'bas',    label: stor(T.niva.en) },
    // Fältet är AID-etiketten; kolumnen i lönefilen heter ofta något annat, och tipset säger det.
    { role: 'yrke',   label: stor(T.enhet.en), tips: 'i lönefilen ofta Yrke eller Befattning' },
    { role: 'lon',    label: 'Månadslön' },
    { role: 'alder',  label: 'Ålder' },
    { role: 'kon',    label: 'Kön' },
    { role: 'poang',  label: 'Arbetsvärdering (poäng)' },
    { role: 'ansvar', label: 'Ansvarskod (AID)' }
].map(r => ({ ...r, required: OBLIGATORISKA_ROLLER.includes(r.role) }));
/**
 * Vilka värden kolumnmappningen har för varje roll: det användaren valt, annars importprofilen som gäller för
 * rubrikerna (organisationspaketets, konfigurationsfilens, de inbyggda), annars det som känns igen på delsträng.
 */
export function _kolumnval(headers) {
    const auto = gissaKolumnmappning(headers), eff = {};
    const profil = _importprofilFor(headers);
    const prof = profil ? profil.mappning : {};
    KOLUMNMAPPNING_ROLLER.forEach(({ role }) => {
        const vald = state.columnMap && state.columnMap[role];   // en vald rubrik gäller bara om filen har den
        eff[role] = role === 'ansvar' && state.columnMap?.ansvar === '' ? '' : (vald && headers.includes(vald) ? vald : '') || prof[role] || auto[role] || '';
    });
    /** @type {{[roll: string]: string|null}} */
    const kand = { ...auto, ...prof };   // det som känns igen utan att användaren valt: profilen före delsträngarna
    return { auto: kand, eff, profil };
}

// ---- Spara en gjord mappning som importprofil ----
// Knappen visas när kolumnerna pekats ut för hand och filen därefter lästs in. Profilen bär bara filens rubriknamn
// (src/lib/importprofiler.js) och sparas för sessionen; konfigurationsfilen tar den med till nästa gång.
let _senasteInlasningLyckades = false;
let _profilBesked = '';
const IMPORTPROFIL_STANDARDNAMN = 'Vår personallista';
const IMPORTPROFIL_NAMNFEL = 'Profilen sparades inte: namnet ska vara högst 80 tecken och får inte likna ett personnummer.';

/** Den gjorda mappningen som profil (källan konfiguration), eller null när den inte går att spara. */
function _profilUrMappning(namn) {
    const headers = state._dataHeaders || [];
    return profilFranMappning({ namn, kalla: 'konfiguration', mappning: _kolumnval(headers).eff, rubriker: headers });
}
/** En sparad profil med samma rubriker som den gjorda mappningen, eller null. */
function _sparadProfilForMappning() {
    const p = _profilUrMappning(IMPORTPROFIL_STANDARDNAMN);
    if (!p) return null;
    const nyckel = JSON.stringify(p.rubriker);
    return (state.importprofiler || []).find(x => JSON.stringify(x.rubriker) === nyckel) || null;
}
/**
 * Sparar den gjorda mappningen som importprofil för sessionen (ersätter en egen profil med samma id).
 * @returns {{ok:true, profil:any}|{ok:false, fel:string}}
 */
function sparaImportprofil(namn) {
    const p = _profilUrMappning(String(namn ?? '').trim() || IMPORTPROFIL_STANDARDNAMN);
    if (!p) return { ok: false, fel: IMPORTPROFIL_NAMNFEL };
    const ovriga = (state.importprofiler || []).filter(x => !(x.kalla === 'konfiguration' && x.id === p.id));
    const egna = ovriga.filter(x => x.kalla === 'konfiguration');
    const kontroll = valideraImportprofiler([...egna, p], { kalla: 'konfiguration' });
    if (kontroll.fel) return { ok: false, fel: `Profilen sparades inte: ${kontroll.fel} Ta bort någon i Inställningar först.` };
    state.importprofiler = [...ovriga, p];
    return { ok: true, profil: p };
}
/**
 * Bygger ett nytt organisationspaket ur det inlästa paketets egna delar och profilen, och laddar ner det. Paketet
 * prövas som vid inläsning; formuläret Skapa paket läses inte.
 */
function laggTillImportprofilIPaket(profil) {
    if (!state.paket) return { ok: false, fel: 'Inget organisationspaket är inläst.' };
    // Paketet byggs ur det inlästa paketets delar; formuläret Skapa paket påverkar det inte och prövas inte här.
    const paket = skapaPaketMedImportprofil(profil);
    const kontroll = tolkaPaket(JSON.stringify(paket));
    if (!kontroll.ok) return { ok: false, fel: 'Paketet kan inte skapas: ' + kontroll.fel };
    const blob = new Blob([JSON.stringify(paket, null, 2)], { type: 'application/json' });
    return { ok: true, filnamn: laddaNer(blob, _paketFilnamn(paket.organisation.namn)) };
}
/** Rutan längst ned i kolumnmappningen: spara mappningen, eller vilken profil den redan är sparad som. */
function _importprofilRuta(missing) {
    if (!_senasteInlasningLyckades || !state.columnMap || missing.length || !state.data.length || !_profilUrMappning(IMPORTPROFIL_STANDARDNAMN)) return '';
    const sparad = _sparadProfilForMappning();
    const besked = `<p id="colmap-profil-status" class="text-dampad-sm marg-6-0" role="status">${esc(_profilBesked)}</p>`;
    const paketKnapp = state.paket ? ` <button id="colmap-till-paket" class="btn btn-secondary btn-sm" type="button">Lägg till i organisationspaketet</button>` : '';
    if (sparad) {
        return `<div class="colmap-profil ram-t-1-kant pad-t-10 marg-t-12">
            <p class="fs-sm marg-6-0">${ikon('bock')} Sparad som importprofil <strong>${esc(sparad.namn)}</strong> (${esc(_importprofilKalla(sparad.kalla))}).
            Spara konfigurationen i Spara och jämför år så följer den med till nästa gång.</p>
            ${state.paket && sparad.kalla !== 'organisationspaket' ? `<div class="rad-bryt gap-10">${paketKnapp.trim()}</div>` : ''}${besked}</div>`;
    }
    return `<div class="colmap-profil ram-t-1-kant pad-t-10 marg-t-12">
        <strong class="fs-sm">Spara mappningen</strong>
        <p class="text-dampad-sm lh-1_5 marg-6-0">Nästa gång en fil med samma rubriker läses in känns kolumnerna igen utan mappning. Profilen bär bara rubrikernas namn, inga värden ur filen. Den följer med när du sparar konfigurationen${state.paket ? ', och kan läggas till i organisationspaketet så att fler får den' : ''}.</p>
        <div class="rad-bryt botten gap-10">
            <label class="faltkolumn"><span>Profilens namn</span>
                <input type="text" id="colmap-profil-namn" class="form-select" maxlength="80" autocomplete="off" value="${esc(IMPORTPROFIL_STANDARDNAMN)}"></label>
            <button id="colmap-spara-profil" class="btn btn-primary btn-sm" type="button">Spara som importprofil</button>${paketKnapp}
        </div>${besked}</div>`;
}
/** De obligatoriska roller som ingen rubrik i filen svarar mot. */
function _kolumnerSomSaknas(headers) {
    const { eff } = _kolumnval(headers);
    return KOLUMNMAPPNING_ROLLER.filter(r => r.required && !eff[r.role]);
}
/**
 * Filen gav inget underlag: obligatoriska kolumner känns inte igen, eller ingen rad gick att använda. Filkortet säger
 * det i varningsfärg, flikarna låses inte upp, och kolumnmappningen rullas in i bild med fokus i första fältet som
 * saknar kolumn.
 */
function _visaEjInlast(saknas, stats) {
    doljLaddning();
    const harUnderlag = state.data.length > 0;
    const skal = [];
    if (saknas.length) skal.push(`filens rubriker kändes inte igen (${saknas.map(m => m.label).join(', ')} saknas)`);
    else {
        const n = (antal, text) => { if (antal) skal.push(`${antal} ${antal === 1 ? 'rad' : 'rader'} ${text}`); };
        n(stats.excludedNoBas, `utan ${T.niva.en}`);
        n(stats.excludedZeroLon, 'utan lön');
        n(stats.excludedMissingKon, 'utan kön');
        if (!skal.length) skal.push('filen har inga rader');
    }
    dataStatus.textContent = `Inga rader lästes in: ${skal.join(', ')}.`
        + (saknas.length ? ' Peka ut kolumnerna i kolumnmappningen nedan.' : '')
        + (harUnderlag ? ' Det tidigare inlästa underlaget ligger kvar.' : '');
    dataStatus.className = 'status-msg warning';
    if (!harUnderlag) {
        const badge = document.querySelector('#upload-cell-data .upload-badge');
        if (badge) {
            badge.classList.remove('required', 'optional', 'loaded');
            badge.classList.add('varning');
            badge.textContent = saknas.length ? 'Kolumnmappning behövs' : 'Inga rader lästa';
        }
    }
    visaKolumnmappningOmBehov();
    _visaKolumnmappning();
}
/** Fäller ut kolumnmappningen, rullar den in i bild och sätter fokus i första fältet som saknar kolumn. */
function _visaKolumnmappning() {
    const panel = document.getElementById('column-map-panel');
    if (!panel) return;
    // Mappningen står i Filer och kvalitet: fliken visas om filen lästes in medan en annan flik var öppen.
    const filer = document.querySelector('.nav-item[data-tab="filer"]');
    if (filer && !filer.classList.contains('active')) /** @type {HTMLElement} */ (filer).click();
    panel.querySelector('details')?.setAttribute('open', '');
    panel.scrollIntoView?.({ block: 'center' });
    /** @type {HTMLInputElement} */ ((panel.querySelector('select.colmap-saknas') || panel.querySelector('select')))?.focus?.({ preventScroll: true });
}
export function visaKolumnmappningOmBehov() {
    const headers = state._dataHeaders || [];
    let panel = document.getElementById('column-map-panel');
    // En fil som väntar på Läs in (förhandskontrollen) har inte tagit över rubrikerna: förra filens mappning visas inte.
    if (_fkVantar) { if (panel) panel.style.display = 'none'; return; }
    const row = document.getElementById('upload-row');
    if (!panel && row && row.parentNode) {
        panel = document.createElement('div');
        panel.id = 'column-map-panel';
        panel.style.marginTop = '12px';
        row.parentNode.insertBefore(panel, row.nextSibling);
    }
    if (!panel) return;
    if (!headers.length) { panel.style.display = 'none'; panel.innerHTML = ''; return; }

    const { auto, eff, profil } = _kolumnval(headers);
    const profilRad = profil ? `<p class="colmap-kand fs-sm marg-6-0">${esc(importprofilText(profil))}</p>` : '';
    const missing = KOLUMNMAPPNING_ROLLER.filter(r => r.required && !eff[r.role]);

    const selects = KOLUMNMAPPNING_ROLLER.map(({ role, label, required, tips }) => {
        const opts = ['<option value="">— ingen —</option>']
            .concat(headers.map(h => `<option value="${esc(h)}"${eff[role] === h ? ' selected' : ''}>${esc(h)}</option>`))
            .join('');
        const saknas = required && !eff[role];
        return `<label class="faltkolumn">
            <span>${esc(label)}${required ? ' <span class="f-kritisk">*</span>' : ' <span class="f-dampad">(valfri)</span>'}${tips ? ` <span class="f-dampad">(${esc(tips)})</span>` : ''}</span>
            <select data-colmap-role="${role}" class="form-select${saknas ? ' colmap-saknas' : ''}">${opts}</select>
        </label>`;
    }).join('');

    const head = missing.length
        ? `<strong class="f-kritisk">${ikon('statusVarning')} Kolumnmappning behövs</strong>
           <p class="fs-sm lh-1_5 marg-6-0">Verktyget kände inte igen ${missing.map(m => `<strong>${esc(m.label)}</strong>`).join(', ')}. Peka ut rätt kolumn nedan och läs in igen.</p>
           <p class="colmap-rubriker f-dampad fs-sm lh-1_5 marg-6-0">Filens rubriker: ${headers.map(h => `<code>${esc(h)}</code>`).join(', ')}</p>${profilRad}`
        : `<strong>${ikon('bock')} Kolumnerna kändes igen</strong>
           <p class="text-dampad-sm marg-6-0">Verktyget kände igen alla obligatoriska kolumner. Justera vid behov om någon matchats fel.</p>${profilRad}`;

    panel.innerHTML = `
        <details class="card${missing.length ? ' ram-v-3-kritisk' : ''}" open>
            <summary class="pekare fw-600 pad-6-0">Kolumnmappning (filens kolumner till verktygets fält)</summary>
            <div class="pad-t-10">
                ${head}
                <div class="rutnat gap-12 kolumner-auto-200 marg-10-0">${selects}</div>
                <div class="rad-bryt gap-10">
                    <button id="colmap-apply" class="btn btn-primary btn-sm" type="button">Tillämpa mappning &amp; läs in igen</button>
                    <button id="colmap-reset" class="btn btn-secondary btn-sm" type="button">Återställ verktygets val</button>
                </div>
                ${_importprofilRuta(missing)}
            </div>
        </details>`;
    panel.style.display = 'block';

    const namnFalt = () => /** @type {HTMLInputElement|null} */ (panel.querySelector('#colmap-profil-namn'));
    const visaBesked = text => { _profilBesked = text; visaKolumnmappningOmBehov(); meddelaSkarmlasare(text); };
    panel.querySelector('#colmap-spara-profil')?.addEventListener('click', () => {
        const r = sparaImportprofil(namnFalt()?.value);
        visaBesked(r.ok ? `Importprofilen ${r.profil.namn} är sparad för sessionen.` : r.fel);
    });
    panel.querySelector('#colmap-till-paket')?.addEventListener('click', () => {
        // Rutan har namnfältet tills profilen är sparad; därefter gäller den sparade profilen.
        let profil = _sparadProfilForMappning();
        if (namnFalt()) {
            const r = sparaImportprofil(namnFalt()?.value);
            if (!r.ok) { visaBesked(r.fel); return; }
            profil = r.profil;
        }
        if (!profil) { visaBesked(IMPORTPROFIL_NAMNFEL); return; }
        const n = laggTillImportprofilIPaket(profil);
        visaBesked(n.ok ? `Ett nytt organisationspaket med importprofilen ${profil.namn} är nedladdat (${n.filnamn}). Dela det i stället för det förra.` : n.fel);
    });

    panel.querySelector('#colmap-apply')?.addEventListener('click', () => {
        const map = {};
        panel.querySelectorAll('[data-colmap-role]').forEach(sel => {
            const role = sel.getAttribute('data-colmap-role');
            if (/** @type {HTMLInputElement} */ (sel).value) map[role] = /** @type {HTMLInputElement} */ (sel).value;
            // Ansvarskoden är valfri personuppgift: ett aktivt "— ingen —" ska stå sig mot autoigenkänningen.
            else if (role === 'ansvar' && auto.ansvar) map.ansvar = '';
        });
        const nyMappning = Object.keys(map).length ? map : null;
        const f = state._lastStructureFile;
        if (f) lasInStrukturfil(f, nyMappning);
        else { state.columnMap = nyMappning; dataStatus.textContent = 'Läs in filen igen för att tillämpa mappningen.'; dataStatus.className = 'status-msg'; }
    });
    panel.querySelector('#colmap-reset')?.addEventListener('click', () => {
        const f = state._lastStructureFile;
        if (f) lasInStrukturfil(f, null);
        else state.columnMap = null;
    });
}

// ---- Markera upload-cell som "loaded" + visuell badge ----
export function markeraFilrutaInlast(cellId, badgeText) {
    const cell = document.getElementById(cellId);
    if (!cell) return;
    cell.classList.remove('required', 'optional');
    cell.classList.add('loaded');
    const badge = cell.querySelector('.upload-badge');
    if (badge) {
        badge.classList.remove('required', 'optional', 'varning');
        badge.classList.add('loaded');
        badge.innerHTML = `${ikon('bock', 12)} ${esc(badgeText || 'Inläst')}`;   // bocken är en linjeikon, texten säger resten
    }
    const inl = cell.querySelector('.upload-inlast');
    if (inl) /** @type {HTMLElement} */ (inl).hidden = false;
    ritaFilrutor();
}
export function aterstallFilruta(cellId, originalClass, originalBadge) {
    const cell = document.getElementById(cellId);
    if (!cell) return;
    // classList.add kastar på tokens med mellanslag ("upload-cell required") —
    // splitta så "Rensa all data" inte avbryts halvvägs.
    const tokens = String(originalClass || '').split(/\s+/).filter(Boolean);
    cell.classList.remove('loaded');
    if (tokens.length) cell.classList.add(...tokens);
    const badge = cell.querySelector('.upload-badge');
    if (badge) {
        badge.classList.remove('loaded', 'varning');
        // Badgen ska bara ha badge-varianten (required/optional), inte cell-klasser
        const badgeTokens = tokens.filter(t => t === 'required' || t === 'optional');
        if (badgeTokens.length) badge.classList.add(...badgeTokens);
        badge.textContent = originalBadge;
    }
    const inl = cell.querySelector('.upload-inlast');
    if (inl) /** @type {HTMLElement} */ (inl).hidden = true;
    ritaFilrutor();
}

// Filnamnsraden i varje inläst filruta (ADR-36).
export function ritaFilrutor() {
    const fn = state.filnamn || {};
    const rad = (cellId, text) => {
        const el = document.querySelector(`#${cellId} .upload-filnamn`);
        if (el) el.innerHTML = text ? `${ikon('bock', 14)} ${esc(text)}` : '';
    };
    rad('upload-cell-data', state.isDemo ? (state.demoStort ? 'Demodata, stort demo' : 'Demodata') : fn.data);
    rad('upload-cell-policy', state.policyKalla === 'paket' ? 'Ur organisationspaketet' : state.policyKalla === 'demo' ? 'Demots ställningstagande' : fn.policy);
    rad('upload-cell-stat', state.statistikKalla === 'paket' ? 'Ur organisationspaketet' : state.statistikKalla === 'demo' ? 'Demots jämförelsestatistik' : fn.statistik);
    // Lönefilens importprofil: "Känd uppsättning: Namn (källa)". Demodatan läses inte ur en fil.
    const ip = /** @type {HTMLElement|null} */ (document.querySelector('#upload-cell-data .upload-importprofil'));
    if (ip) {
        const t = !state.isDemo && state.data.length ? importprofilText(state.importprofil) : '';
        ip.textContent = t;
        ip.hidden = !t;
    }
}

/** Det som körs vid laddning, i filens ordning; src/app/index.js anropar delarnas uppstart i sifferordning. */
export function uppstartFilinlasning() {
    kopplaSlappyta("drop-area-data", "file-input-data");
    // Startytan på Översikt (före inläsning) öppnar lönefilskortets filväljare: en fil därifrån läses in på samma väg.
    kopplaSlappyta("drop-area-start", "file-input-data");
    kopplaSlappyta("drop-area-policy", "file-input-policy");
    kopplaSlappyta("drop-area-stat", "file-input-stat");
    document.getElementById('btn-download-csv-template')?.addEventListener('click', () => {
        // Poang är valfri: arbetsvärderingspoäng per befattning (krav-proxy i likvärdighetsanalysen).
        // Lämnas tom om ingen arbetsvärdering gjorts — BAS-rank används då.
        const headers = CSV_MALL_RUBRIKER;
        const examples = [
            ['E', '101011 Ledning, ekonomi',         '52000', '47', 'Kvinna', '480'],
            ['D', '152012 Administrator personal/HR', '34500', '38', 'Man',    '350'],
            ['C', '207009 Underskoterska, hemtjanst', '29800', '54', 'Kvinna', '']
        ];
        // Använd semikolon-separator (svensk Excel-default), CRLF radslut
        const csv = [headers, ...examples].map(row =>
            row.map(cell => {
                const s = String(cell);
                // Citera om cellen innehåller separator, citationstecken eller radslut
                // Citattecknet skrivs \u0022 i reguljäruttrycken, så att vakterna som läser källans strängar inte tappar takten.
                return /[;\u0022\r\n]/.test(s) ? '"' + s.replace(/\u0022/g, '""') + '"' : s;
            }).join(';')
        ).join('\r\n');

        // UTF-8 BOM så Excel öppnar med korrekt encoding
        const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
        laddaNer(blob, 'lonefil_mall.csv');
        meddelaSkarmlasare('CSV-mall nedladdad: lonefil_mall.csv');
    });
    /** @type {HTMLElement} */ (datafilFalt).addEventListener("change", e => {
        const fil = /** @type {HTMLInputElement} */ (e.target).files?.[0];
        /** @type {HTMLInputElement} */ (e.target).value = '';   // samma fil ska kunna väljas igen, också efter en avvisning
        if (fil) lasInStrukturfil(fil);
    });
    // "Byt fil" öppnar respektive filväljare direkt.
    document.addEventListener('click', e => {
        const b = /** @type {HTMLElement} */ (e.target).closest('[data-byt-fil]');
        if (b) document.getElementById(/** @type {HTMLElement} */ (b).dataset.bytFil || '')?.click();
    });
    document.getElementById('btn-kolumnmappning')?.addEventListener('click', () => {
        // Panelen byggs av visaKolumnmappningOmBehov; knappen fäller ut den och visar den.
        visaKolumnmappningOmBehov();
        _visaKolumnmappning();
    });
    _kopplaNamnFalt('org-namn', sattOrgNamn);
    _kopplaNamnFalt('jmf-namn', sattJmfNamn);
}
