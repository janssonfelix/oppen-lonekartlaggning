// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ====================================================================
// 51-regression-paneler.js — Underpaneler och bakgrundsdiagram för regressionen
// ====================================================================
import { talformat } from '../lib/figur.js';
import { arKvinna } from '../lib/kon.js';
import { kvinnorOchMan } from '../lib/namn.js';
import { liknarPersonuppgift } from '../lib/organisationspaket.js';
import { kvantilBootstrap, osakerhetKonstanter } from '../lib/osakerhet.js';
import { bortvaltNotering } from '../lib/rapportunderlag.js';
import { forklaringsmodellArStandard, kvantilDesign, modellFras, tillforGransPp } from '../lib/regression.js';
import { froAvTal } from '../lib/rng.js';
import { svPct, svTal, svTecken } from '../lib/talformat.js';
import { artikel, stor } from '../lib/termer.js';
import { perBasNiva, sistaSteg } from '../lib/vymodell-regressionskort.js';
import { behallFokus, esc } from './01-html-och-tillganglighet.js';
import { antalRubrik, rapporteraFel } from './03-hjalpfunktioner.js';
import { ikon } from './03-ikoner.js';
import { provaEnskiltText, statGolv } from './06-k-troskel.js';
import { T, termText } from './09-termer.js';
import { rensaFigur, ritaFigur } from './10-diagramritare.js';
import { PALETT, URVAL } from './10-diagramtema.js';
import { markeringFor } from './11-markering.js';
import { hamtaData, state } from './12-tillstand.js';
import { iExportLage, visningNy } from './23-exportgrind.js';
import { _RG_STEG_BAS, _RG_STEG_YRKE, forklaringsmodell, harAlder, korBlinderOaxaca, korKvantilregressionAllaTau, sattForklaringsmodell } from './50-regressionsmodeller.js';
import { korOLSRegression, ritaRegressionskort } from './51-lika-arbete-regressionskort.js';

/**
 * Per-BAS-diagram: det justerade (åldersrensade) gapet per BAS-intervall som
 * punkter med 95 % KI mot nollinjen. Tabellen finns kvar som a11y-alternativ.
 */
export function _ritaPerBasGapDiagram(perBas, bhQByBas) {
    const el = document.getElementById('chart-perbas-gap');
    if (!el) return;
    const ok = (perBas || []).filter(p => p.status === 'ok' && isFinite(p.gapPct));
    if (ok.length < 2) {
        rensaFigur(el);
        el.innerHTML = `<p class="text-dampad-sm marg-8-0">För få ${T.niva.fl} med tillräcklig könsbalans för ett diagram — se tabellen nedan.</p>`;
        return;
    }
    ritaFigur(el, _perBasFigur(ok.slice().sort((a, b) => a.gapPct - b.gapPct), bhQByBas));
}

// Figuren (diagramkärnan, ADR-39): en punkt med 95 % konfidensintervall mot nollinjen (inget oförklarat gap). Det som
// ska läsas är om intervallet når noll, och det syns direkt. Statusen är en serie med egen symbol — färgen bär den
// inte ensam (förbättring 7). Säkerställt och minst 3 % är samma regel som *Värt att granska* (ADR-59) och har därför
// samma lila; rött används inte för en skillnad i procent (10-diagramtema.js, GAP_STATUS). Regressionens tal är
// justerade och bär aldrig direktivmarkeringen.
// `sorted` är bara BAS med status 'ok' (tillräcklig könsbalans); inga andra når figuren.
const _PERBAS_STATUS = [
    { serie: 'Säkerställt, minst 3 %', farg: 'granska', symbol: 'romb' },
    { serie: 'Säkerställt', farg: 'varning', symbol: 'kvadrat' },
    { serie: 'Inte säkerställt', farg: 'neutral', symbol: 'cirkel' }
];
function _perBasDoman(sorted) {
    const lag = Math.min(0, ...sorted.map(p => Math.min(p.ciLow, p.gapPct))), hog = Math.max(0, ...sorted.map(p => Math.max(p.ciHigh, p.gapPct)));
    const luft = Math.max(0.5, (hog - lag) * 0.06);
    return [Math.floor((lag - luft) * 2) / 2, Math.ceil((hog + luft) * 2) / 2];
}
function _perBasFigur(sorted, bhQByBas) {
    const status = p => _PERBAS_STATUS[{ titta: 0, dokumentera: 1 }[perBasNiva(p, (bhQByBas || {})[p.bas])] ?? 2];
    const pkt = p => ({ y: 'BAS ' + p.bas, x: +p.gapPct.toFixed(2), fel: { lag: Math.min(p.ciLow, p.gapPct), hog: Math.max(p.ciHigh, p.gapPct) },
                        n: p.n, kvN: p.kvN, maN: p.maN, bas: p.bas, markering: markeringFor(p.bas) });
    const tips = d => [[d.y], ['Oförklarad skillnad', `${talformat(d.x, 'tal2')} %`],
        ['95 % KI', `${talformat(d.fel.lag, 'pct', { enhet: false })} – ${talformat(d.fel.hog, 'pct')}`],
        ['Antal', `${d.n} (${d.kvN} kv / ${d.maN} mä)`]];
    return { beskrivning: `Oförklarad löneskillnad per ${T.niva.en} med 95 % konfidensintervall. Samma siffror finns i tabellen under diagrammet.`,
        // Noll ska ligga INOM axeln med luft på båda sidor, så att nollinjen syns också när alla gap har samma tecken.
        x: { skala: 'linjar', titel: 'Oförklarad skillnad (%), negativt = kvinnor lägre', nollinje: true, doman: _perBasDoman(sorted) },
        urval: URVAL.bas, y: { skala: 'band', ordning: sorted.map(p => 'BAS ' + p.bas) },
        hojd: Math.max(170, 104 + sorted.length * 30),
        lager: _PERBAS_STATUS.map(s => ({ marke: 'punkt', riktning: 'liggande', symbol: s.symbol, storlek: 6, serie: s.serie, farg: PALETT.semantic[s.farg],
            data: sorted.filter(p => status(p) === s).map(pkt), tips }))
            .filter(l => l.data.length) };
}

// ---- Trappan: hur lönegapet förklaras steg för steg ----
// Visas bara när ALLA steg får visas (trappaVisas i src/lib/vymodell-regressionskort.js, R1).
const _REG_TRAPPSTEG = { [_RG_STEG_BAS]: stor(T.niva.en), '+ Ålder': 'Ålder', [_RG_STEG_YRKE]: `${stor(T.enhet.en)} inom BAS` };
/** @param {any[]} seqOk @param {any} [yrkesSteg] yrkesgruppssteget efter huvudtalet (när det inte är valt in i modellen) @param {string} [fras] */
export function _regTrappaFigur(seqOk, yrkesSteg = null, fras = `ålder och ${T.niva.en}`) {
    const forst = seqOk[0], sist = seqOk[seqOk.length - 1];
    const yrke = yrkesSteg && yrkesSteg.status === 'ok' && typeof yrkesSteg.gapPct === 'number' ? yrkesSteg : null;
    const pct = v => `${svTecken(v, 1)}${svPct(v, 1)}`;
    const pp = v => `${svTecken(v, 1)}${svTal(v, 1)} procentenheter`;
    const kategorier = ['Ojusterad skillnad', ...seqOk.slice(1).map(s => _REG_TRAPPSTEG[s.name] || s.name.replace(/^\+ /, '')), 'Oförklarad skillnad', ...(yrke ? [_REG_TRAPPSTEG[_RG_STEG_YRKE]] : [])];
    // Som trappan i Var uppstår löneskillnaden?: helheten först, sedan stegen, och färgen säger vad stapeln
    // betyder (PALETT.uppdelning), inte åt vilket håll den går. Den ojusterade skillnaden är neutral, stegen är struktur
    // och den oförklarade skillnaden får lönesättningens färg — inte grönt och gult: att ett gap FÖRKLARAS av ålder
    // eller nivå är ingen bedömning av att det är bra.
    const steg = seqOk.slice(1).map((s, i) => {
        const fore = seqOk[i].gapPct, efter = s.gapPct;
        return { x: kategorier[i + 1], lag: Math.min(fore, efter), hog: Math.max(fore, efter), fore, efter, andring: efter - fore };
    });
    const helhet = (x, v) => ({ x, lag: Math.min(+v.toFixed(2), 0), hog: Math.max(+v.toFixed(2), 0), varde: +v.toFixed(2) });
    // Nivåns värde står utanför stapeln, vid den ände där strecket står: under strecket när stapeln (eller steget) går
    // uppåt från det, annars över. Så täcker värdet inte stapeln, också när den nästan inte syns.
    const niva = (x, v, fore = 0) => ({ x, y: +v.toFixed(2), etikett: pct(v), etikettLage: v < fore ? 'under' : 'over' });
    const efterHuvudtalet = yrke ? ` Räknas också ${T.enhet.en} inom BAS bort blir ${pct(yrke.gapPct)} kvar; det steget ingår inte i huvudtalet.` : '';
    const stegTips = d => [[d.x], ['Ändrar skillnaden med', pp(d.andring)], ['Skillnad före', pct(d.fore)], ['Skillnad efter', pct(d.efter)]];
    return { beskrivning: `Hur löneskillnaden förklaras steg för steg: först den ojusterade skillnaden ${pct(forst.gapPct)}, sedan ett steg för varje variabel som räknas in, och sist det oförklarade ${pct(sist.gapPct)} när ${fras} räknas in.${efterHuvudtalet} Negativ skillnad betyder att kvinnor har lägre lön. Samma tal står i förklaringsbudgeten.`,
        hojd: 320,
        x: { skala: 'band', ordning: kategorier }, y: { skala: 'linjar', titel: 'Löneskillnad (%)', nollinje: true },
        lager: [
            { marke: 'intervall', serie: 'Ojusterad skillnad', farg: PALETT.uppdelning.helhet, tjocklek: 44,
              data: [helhet('Ojusterad skillnad', forst.gapPct)], tips: d => [[d.x], ['Löneskillnad', pct(d.varde)]] },
            { marke: 'intervall', serie: 'Förklaras av', farg: PALETT.uppdelning.struktur, tjocklek: 44, data: steg, tips: stegTips },
            { marke: 'intervall', serie: 'Oförklarad skillnad', farg: PALETT.uppdelning.lonesattning, tjocklek: 44,
              data: [helhet('Oförklarad skillnad', sist.gapPct)], tips: d => [[d.x], ['Löneskillnad', pct(d.varde)]] },
            // Yrkesgruppssteget (ADR-46) efter huvudtalet, ljusare: det ingår inte i huvudtalet.
            ...(yrke ? [{ marke: 'intervall', serie: 'Utöver huvudtalet', farg: PALETT.uppdelning.strukturLjus, tjocklek: 44,
              data: [{ x: _REG_TRAPPSTEG[_RG_STEG_YRKE], lag: Math.min(sist.gapPct, yrke.gapPct), hog: Math.max(sist.gapPct, yrke.gapPct), fore: sist.gapPct, efter: yrke.gapPct, andring: yrke.gapPct - sist.gapPct }],
              tips: d => [[d.x], ['Ändrar skillnaden med', pp(d.andring)], ['Skillnad före', pct(d.fore)], [`Kvar efter ${T.enhet.bf}`, pct(d.efter)], ['Ingår inte i huvudtalet', '']] }] : []),
            // Nivån efter varje steg, med sitt värde: ett streck och en etikett.
            { marke: 'punkt', symbol: 'streck', serie: 'Skillnad efter steget', legend: false, farg: PALETT.semantic.mork, storlek: 11,
              data: [niva('Ojusterad skillnad', forst.gapPct), ...seqOk.slice(1).map((s, i) => niva(kategorier[i + 1], s.gapPct, seqOk[i].gapPct)), niva('Oförklarad skillnad', sist.gapPct),
                     ...(yrke ? [niva(_REG_TRAPPSTEG[_RG_STEG_YRKE], yrke.gapPct, sist.gapPct)] : [])] }
        ] };
}

// ---- Gapet längs lönefördelningen ----
// Kvantilregressionens tre skattningar (P10, median, P90): är strecket längst i toppen är gapet störst bland de
// högst betalda (glastak), längst i botten bland de lägst betalda (klibbigt golv). Samma tal som tabellen under.
/** @type {any[]|null} */
let _regKvantilSenast = null;
export function _sattRegKvantilSenast(v) { _regKvantilSenast = v; }
export function _hamtaRegKvantilSenast() { return _regKvantilSenast; }
// Bootstrap-KI på könskoefficienten och på skillnaden P90 − P10 (ADR-63): B omsamplingar av raderna, percentilintervall, seedat ur datat (slumpFor) så
// att intervallet är detsamma varje gång. Över REG_KVANTIL_KI_MAX_N personer räknas inget intervall (tiden), och
// tabellen säger det. IRLS-skattningen (kvantilregression i src/lib/regression.js) är en approximation av
// kvantillösningen; intervallet bootstrappar den approximationen, inte den exakta LP-lösningen.
const REG_KVANTIL_KI_B = osakerhetKonstanter().KVANTIL_KI_B, REG_KVANTIL_KI_MAX_N = osakerhetKonstanter().KVANTIL_KI_MAX_N;
// Minne för senaste beräkning: kortet ritas om vid varje flikbyte, och bootstrappen är det dyra (uppmätt ~0,5 s
// på demodatat, ~11 s på 5 000 rader, därav gränsen 2 000 ≈ 4 s). Nyckeln är datats eget frö (antal och lönesummor per kön) plus ålderssumman.
/** @type {{nyckel: string, ut: any}|null} */
let _regKvantilMinne = null;
// Intervallet räknas i bakgrunden efter att kortet ritats (setTimeout), som bootstrap-KI:t vid inläsning: kortet
// står med punktskattningarna och raden "räknas i bakgrunden" tills dess, och ritas om när intervallet finns. Det
// gäller också i exportläget (ADR-51): en bild eller utskrift som görs innan intervallet är klart bär kortet utan det,
// som nyckeltalen utan bootstrap-KI strax efter en inläsning. Minnet är per underlag, så ett intervall som en gång
// räknats följer med i allt som ritas sedan. `direkt: true` tvingar en direkt beräkning (tester).
/** @type {Promise<void>|null} */
let _regKvantilBakgrund = null;
/** @type {(() => void)|null} */
let _regKvantilAvbryt = null;
/** Löftet för den pågående bakgrundsberäkningen, eller ett uppfyllt när ingen pågår (tester väntar in det). */
export function _regKvantilKlar() { return _regKvantilBakgrund || Promise.resolve(); }
/** Rensa all data: skattningarna och intervallen gällde det rensade underlaget, och en väntande beräkning stryks. */
export function regKvantilSlapp() {
    _regKvantilAvbryt?.();
    _regKvantilSenast = null;
    _regKvantilMinne = null;
}
/**
 * Kvantilregressionens tre skattningar (korKvantilregressionAllaTau) med ett percentil-bootstrap-KI per τ och för
 * skillnaden P90 − P10 (ADR-63). Designen är kvantilDesign — samma byggare och samma radurval som punktskattningen
 * (huvudmodellens variabler enligt förklaringsmodellen, utan yrkesgrupp). Varje omsampling drar rader med
 * återläggning och bygger designen på nytt ur dem, så att referensintervallet är det första som finns i
 * omsamplingen och ett intervall som inte kom med inte ger en nollkolumn; könskoefficienten beror inte på
 * referensen eller centreringen.
 * @param {{direkt?: boolean}} [val]
 * @returns {null | {results: Array<{tau:number, konPct?:number, error?:boolean, ki?:{lag:number, hog:number}|null}>,
 *   diff: {varde:number|null, ki:{lag:number, hog:number}|null}, n:number, nKv:number, nMa:number, kiB:number,
 *   kiUtelamnad:string, kiVantar?: boolean, nyckel?: string}}
 */
export function _regKvantilBerakna({ direkt = false } = {}) {
    const qr = korKvantilregressionAllaTau();
    if (!qr) return null;
    const results = qr.results.map(r => ({ ...r, ki: null }));
    const diff = { varde: qr.diffP90P10, ki: null };
    if (qr.n > REG_KVANTIL_KI_MAX_N) {
        return { results, diff, n: qr.n, nKv: qr.nKv, nMa: qr.nMa, kiB: 0, kiUtelamnad: `Konfidensintervallet räknas inte vid fler än ${svTal(REG_KVANTIL_KI_MAX_N, 0)} personer (tiden för ${REG_KVANTIL_KI_B} omsamplingar).` };
    }
    const modell = forklaringsmodell();
    const raw = kvantilDesign(hamtaData(), modell).rader;
    const arKv = arKvinna;
    const nyckel = `${froAvTal(raw.filter(arKv).map(d => d.lon), raw.filter(d => !arKv(d)).map(d => d.lon), raw.map(d => d.alder || 0))}|${raw.length}|${qr.kolumner.join(',')}|${results.map(r => r.konPct).join(',')}`;
    if (_regKvantilMinne && _regKvantilMinne.nyckel === nyckel) return _regKvantilMinne.ut;
    const rakna = () => { const ut = _regKvantilBootstrap(raw, modell, results.map(r => ({ ...r })), arKv); _regKvantilMinne = { nyckel, ut: { ...ut, kiUtelamnad: '', diff: { varde: diff.varde, ki: ut.diffKi }, n: qr.n, nKv: qr.nKv, nMa: qr.nMa } }; return _regKvantilMinne.ut; };
    if (direkt) return rakna();
    if (!_regKvantilBakgrund) {
        _regKvantilBakgrund = new Promise(resolve => {
            const klar = () => { _regKvantilBakgrund = null; _regKvantilAvbryt = null; resolve(); };
            const t = setTimeout(() => {
                try {
                    if (!(_regKvantilMinne && _regKvantilMinne.nyckel === nyckel)) rakna();
                    // Kortet ritas om bara om det fortfarande visar samma underlag, och inte mitt i en export (den ritar själv).
                    const kort = document.getElementById('regression-card');
                    if (kort && kort.dataset.kvantilNyckel === nyckel && state.data.length && !iExportLage()) ritaRegressionskort();
                } catch (e) { rapporteraFel('kvantilregressionens intervall', e); }
                finally { klar(); visningNy(); }   // intervallet är klart: Lönestruktur ritas om nästa gång (ADR-81)
            }, 0);
            _regKvantilAvbryt = () => { clearTimeout(t); klar(); };
        });
    }
    return { results, diff, n: qr.n, nKv: qr.nKv, nMa: qr.nMa, kiB: REG_KVANTIL_KI_B, kiUtelamnad: '', kiVantar: true, nyckel };
}
// Omsamplingarna och percentilintervallen är kvantilBootstrap i src/lib/osakerhet.js (B = REG_KVANTIL_KI_B, seedad ur
// lönerna per kön).
function _regKvantilBootstrap(raw, modell, results, arKv) {
    return kvantilBootstrap(raw, modell, results, arKv);
}
// Tre skattningar är ingen trend: en rad per del av lönefördelningen, med gapet som ett streck från
// nollinjen (inget gap) till värdet — axeln börjar i noll, så avstånden går att jämföra.
export function _regKvantilFigur(resultat) {
    const namn = { 0.1: 'P10 (lägst betalda)', 0.5: 'Median', 0.9: 'P90 (högst betalda)' };
    const pct = v => `${svTecken(v, 1)}${svPct(v, 1)}`;
    const data = resultat.map(r => ({ y: namn[r.tau] || `P${Math.round(r.tau * 100)}`, x: +r.konPct.toFixed(2),
        ...(r.ki ? { fel: { lag: +r.ki.lag.toFixed(2), hog: +r.ki.hog.toFixed(2) } } : {}) }));
    const kanter = data.flatMap(d => d.fel ? [d.x, d.fel.lag, d.fel.hog] : [d.x]);
    const lag = Math.min(0, ...kanter), hog = Math.max(0, ...kanter), luft = Math.max(0.5, (hog - lag) * 0.12);
    const medKi = data.some(d => d.fel);
    const fras = modellFras({ ...forklaringsmodell(), yrkesgrupp: false });
    return { beskrivning: `Löneskillnaden i olika delar av lönefördelningen: vid P10, medianen och P90${fras ? `, efter kontroll för ${fras}` : ''}, som avstånd från nollinjen. Negativ skillnad betyder att kvinnor har lägre lön.`
            + (medKi ? ' Strecket genom punkten är ett 95-procentigt bootstrap-konfidensintervall.' : ''),
        legend: false, y: { skala: 'band', ordning: data.map(d => d.y) }, x: { skala: 'linjar', titel: 'Löneskillnad (%), negativt = kvinnor lägre', nollinje: true, doman: [lag - luft, hog + luft] },
        hojd: 200,
        lager: [{ marke: 'intervall', riktning: 'liggande', serie: 'Avstånd från noll', farg: PALETT.serie[0], opacitet: 0.5, tjocklek: 3, data: data.map(d => ({ y: d.y, lag: Math.min(0, d.x), hog: Math.max(0, d.x) })) },
                // Liggande: punktens intervall (`fel`) ligger längs värdeaxeln x. Utan riktning lästes gränserna som
                // kategorier på bandaxeln och skrevs ut som råa tal (U4, ADR-63).
                { marke: 'punkt', riktning: 'liggande', serie: 'Löneskillnad', farg: PALETT.serie[0], storlek: 6, etikettLage: 'vanster', data: data.map(d => ({ ...d, etikett: pct(d.x) })),
                  tips: d => [[d.y], ['Löneskillnad', pct(d.x)], ...(d.fel ? [['95 % KI (bootstrap)', `${pct(d.fel.lag)} till ${pct(d.fel.hog)}`]] : [])] }] };
}

// ---- Modellpanelen (ADR-56) ----
// Vilka variabler som räknas bort, vad var och en tillför (alltid mot fullmodellen), verktygets förslag, skälet
// utanför siffrorna och noteringen om det bortvalda. Ritas av ritaRegressionskort med samma regressionsresultat.
export const _FM_ETIKETT = { bas: stor(T.niva.en), alder: 'Ålder', yrkesgrupp: `${stor(T.enhet.en)} inom BAS` };
// Samma variabler inne i en mening. Termerna gemenas inte: en term kan ha versaler (AID-etikett).
export const _FM_I_MENING = { bas: T.niva.en, alder: 'ålder', yrkesgrupp: `${T.enhet.en} inom BAS` };
/**
 * Formuleringarna i kortet för en vald modell (ADR-56). Standardmodellen ger dagens texter.
 * @param {{bas:boolean, alder:boolean, yrkesgrupp:boolean}} m
 */
export function _fmTexter(m) {
    const fras = modellFras(m);
    const lista = (delar, skilj = ' och ') => (delar.length <= 1 ? delar.join('') : `${delar.slice(0, -1).join(', ')}${skilj}${delar[delar.length - 1]}`);
    const forklarasAv = lista([...(m.alder ? ['åldersfördelning'] : []), ...(m.bas ? ['BAS-placering'] : []), ...(m.yrkesgrupp ? [_FM_I_MENING.yrkesgrupp] : [])]);
    const samma = m.alder || m.bas ? `i ${lista([...(m.alder ? ['samma ålder'] : []), ...(m.bas ? [`samma ${T.niva.en}`] : []), ...(m.yrkesgrupp ? [`samma ${T.enhet.en}`] : [])])}` : `oavsett ålder och ${T.niva.en}`;
    const motiv = `att kvinnor ${lista([...(m.alder ? ['är yngre'] : []), ...(m.bas ? [`arbetar i andra ${T.niva.fl}`] : []), ...(m.yrkesgrupp ? [`har andra ${T.enhet.fl}`] : [])], ' eller ')}`;
    const variabler = ['kön', ...(m.alder ? ['ålder'] : []), ...(m.bas ? [_FM_I_MENING.bas] : []), ...(m.yrkesgrupp ? [_FM_I_MENING.yrkesgrupp] : [])];
    const antalOrd = ['', 'en sak', 'två saker', 'tre saker', 'fyra saker'][variabler.length];
    const sista = sistaSteg(m);
    return { fras, nar: fras ? `när ${fras} räknats bort` : 'utan att något räknats bort', forklarasAv, samma, motiv, variabler, antalOrd, sista };
}
/** Noteringen om en bortvald variabel, som den står i panelen och i rapporten (ren text). */
function _fmNoteringText(b) {
    return bortvaltNotering(b).replace('ingår inte i siffrorna.', 'ingår inte i siffrorna nedan.');
}
export function ritaForklaringsmodellPanel(r) {
    const wrap = document.getElementById('forklaringsmodell-panel');
    if (!wrap) return;
    if (!r || r.error) { wrap.innerHTML = ''; return; }
    // Kryssrutorna visar valet; när "endast kön" spärrats (modellVarning) visas och lagras modellen som faktiskt gäller,
    // så att konfigurationsfilen inte bär ett val som inte kan användas.
    const visad = r.modellVarning ? r.modell : r.modellVald;
    if (r.modellVarning && state.forklaringsmodell && (!state.forklaringsmodell.bas && !state.forklaringsmodell.alder)) {
        const ny = { ...state.forklaringsmodell, bas: true, alder: true };
        state.forklaringsmodell = forklaringsmodellArStandard(ny) ? null : ny;
    }
    const harYrke = r.tillfor.rader.some(x => x.variabel === 'yrkesgrupp');
    const fmtGap = v => (typeof v === 'number' && isFinite(v) ? `${svTecken(v, 1)}${svPct(v, 1)}` : '–');
    const kryss = (v, text, pa, { disabled = false, title = '' } = {}) =>
        `<label class="fs-sm rad-mitt gap-6"><input type="checkbox" data-fm="${v}"${pa ? ' checked' : ''}${disabled ? ' disabled' : ''}${title ? ` title="${esc(title)}"` : ''}> ${esc(text)}</label>`;
    const rader = r.tillfor.rader.map(x => {
        const bedomning = x.status !== 'ok' ? 'Gick inte att pröva'
            : x.variabel === 'yrkesgrupp' ? (x.tillforLite ? 'Tillför lite (ingår inte i standard)' : 'Tillför (ingår inte i standard)')
            : x.tillforLite ? 'Tillför lite' : 'Behövs';
        return `<tr><td>${esc(_FM_ETIKETT[x.variabel])}</td>
            <td class="t-tal">${x.status === 'ok' ? `+${svTal(x.deltaR2pp, 1)} procentenheter` : '–'}</td>
            <td class="t-tal ingen-radbrytning">${x.status === 'ok' ? `${fmtGap(x.gapUtan)} till ${fmtGap(x.gapMed)}` : '–'}</td>
            <td>${esc(bedomning)}</td></tr>`;
    }).join('');
    const tabort = r.tillfor.forslag.tabort.filter(v => visad[v]);
    const forslagHtml = tabort.length
        ? `<div class="bak-ok-bg rund-6 fs-sm lh-1_55 pad-10-12 marg-t-10"><strong>Förslag:</strong> ${tabort.map(v => _FM_I_MENING[v]).join(' och ')} kan lämnas utanför. ${tabort.length === 1 ? stor(artikel(tabort[0] === 'bas' ? T.niva : tabort[0] === 'alder' ? { genus: 'utrum' } : T.enhet, { bestamd: true })) : 'De'} har kontrollerats och förklarar ${tabort.map(v => svTal(r.tillfor.rader.find(x => x.variabel === v).deltaR2pp, 1)).join(' respektive ')} procentenheter av lönespridningen.
            <button type="button" class="btn btn-secondary btn-sm marg-l-8" data-fm-forslag="${tabort.join(',')}">Ta bort ${tabort.map(v => _FM_I_MENING[v]).join(' och ')}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-fm-behall>Behåll</button></div>`
        : `<p class="text-dampad-sm marg-t-10">${r.bortvalt.length ? 'Det som är kvar i modellen tillför.' : 'Alla variabler tillför; fullmodellen behålls.'}</p>`;
    const yrkesKryss = harYrke ? kryss('yrkesgrupp', _FM_ETIKETT.yrkesgrupp, visad.yrkesgrupp)
        : `<span class="text-dampad-sm">${esc(termText('{Enhet.en} inom BAS kan inte väljas: lönefilen saknar {kod.en} och {namn.en}.'))}</span>`;
    const notering = r.bortvalt.length
        ? `<p class="text-dampad-sm lh-1_55 marg-t-8" data-fm-notering data-hjalptext>${r.bortvalt.map(b => esc(_fmNoteringText(b))).join(' ')}</p>`
        : '';
    // Ett val i panelen ritar om den: fokus står kvar på kryssrutan eller fältet (behallFokus).
    behallFokus(wrap, () => { wrap.innerHTML = `
        <div class="card" role="region" aria-label="Förklaringsmodell">
            <h3 class="marg-0-0-6">Förklaringsmodell
                <span class="info-tip" data-tooltip="Vilka skillnader mellan kvinnor och män räknas bort innan löneskillnaden mäts? Fullmodellen (${T.niva.en} och ålder) är utgångsläge. Ta bort en variabel som tillför lite, så blir avsnittet enklare att läsa; den redovisas ändå som kontrollerad, också i rapporten.">${ikon('info', 14)}</span>
            </h3>
            <div class="rad-mitt gap-14 rad-bryt fs-sm">
                <span>Kön +</span>
                ${kryss('bas', _FM_ETIKETT.bas, visad.bas, visad.yrkesgrupp ? { disabled: true, title: `${_FM_ETIKETT.yrkesgrupp} förutsätter BAS` } : {})}
                ${kryss('alder', 'Ålder', visad.alder, harAlder() ? {} : { disabled: true, title: 'Kräver ålder i lönefilen' })}
                ${yrkesKryss}
            </div>
            ${r.modellVarning ? `<p class="k-mask-note" role="note">${esc(r.modellVarning)}</p>` : ''}
            ${r.fellBackFromFull ? `<p class="k-mask-note" role="note">Den valda modellen kunde inte skattas (multikollinearitet); verktyget räknar på ${esc(r.modelDesc)}.</p>` : ''}
            <table class="data-table st-09 marg-t-10">
                ${antalRubrik(r.nKvAnalysed, r.nMaAnalysed, 'Vad varje variabel tillför, räknat mot fullmodellen (ändras inte av valet)')}
                <thead><tr><th>Variabel</th><th class="t-hoger" title="Hur mycket förklaringsgraden (R²) ökar när variabeln läggs till sist">Tillför i förklaringsgrad</th><th class="t-hoger" title="Löneskillnaden utan variabeln, sedan med variabeln">Flyttar skillnaden</th><th>Bedömning</th></tr></thead>
                <tbody>${rader}</tbody>
            </table>
            <p class="text-dampad-xs marg-t-6">Under ${svTal(tillforGransPp(), 1)} procentenheter räknas som <em>tillför lite</em>. Förslaget är ett pedagogiskt råd om vad som är värt att visa, inte ett statistiskt test.</p>
            ${forslagHtml}
            <p class="rad-mitt gap-8 marg-t-10 fs-sm"><label for="fm-skal">Skäl utanför siffrorna (valfritt)</label>
                <input type="text" id="fm-skal" class="form-select flex-1" maxlength="300" value="${esc(visad.skal || '')}" placeholder="t.ex. organisationen sätter inte lön efter ålder" autocomplete="off"></p>
            <p class="k-mask-note" id="fm-skal-not" role="note" hidden></p>
            ${notering}
        </div>`; });
    wrap.onchange = e => {
        const t = /** @type {HTMLElement} */ (e.target);
        const inp = /** @type {HTMLInputElement} */ (t);
        const nu = forklaringsmodell();
        if (t.matches('input[data-fm]')) {
            const v = String(t.dataset.fm);
            const ny = { ...nu, [v]: inp.checked };
            if (v === 'yrkesgrupp' && inp.checked) ny.bas = true;
            if (v === 'bas' && !inp.checked) ny.yrkesgrupp = false;
            sattForklaringsmodell(ny);
        } else if (t.id === 'fm-skal') {
            const not = document.getElementById('fm-skal-not');
            if (liknarPersonuppgift(inp.value)) {
                inp.value = nu.skal || '';
                if (not) { not.textContent = 'Skälet ser ut att innehålla ett personnummer och sparas inte. Skriv på gruppnivå.'; not.hidden = false; }
                return;
            }
            if (not) not.hidden = true;
            sattForklaringsmodell({ ...nu, skal: inp.value.trim() }, { rita: false });
            // Noteringen i panelen och i Oaxaca-kortet bär skälet; inga tal ändras.
            const reg = korOLSRegression();
            ritaForklaringsmodellPanel(reg);
            ritaBlinderOaxacaKort(reg);
        }
    };
    wrap.onclick = e => {
        const t = /** @type {HTMLElement} */ (e.target).closest('[data-fm-forslag], [data-fm-behall]');
        if (!t) return;
        const nu = forklaringsmodell();
        if (t.hasAttribute('data-fm-behall')) { sattForklaringsmodell(nu); return; }
        const ny = { ...nu };
        String(t.getAttribute('data-fm-forslag')).split(',').forEach(v => { if (v) ny[v] = false; });
        if (!ny.bas) ny.yrkesgrupp = false;
        sattForklaringsmodell(ny);
    };
}

/**
 * Renderar Blinder-Oaxaca-kortet i EU-matris-fliken (efter ritaRegressionskort).
 * @param {any} [reg] huvudregressionens resultat från den som just kört den (ADR-17); bär det bortvalda (ADR-56)
 */
export function ritaBlinderOaxacaKort(reg) {
    const wrap = document.getElementById('blinder-oaxaca-card');
    if (!wrap) return;
    const modell = forklaringsmodell();
    if (!modell.bas && !modell.alder) { wrap.innerHTML = ''; return; }   // endast kön: inget att dela upp (ADR-56)
    const r = korBlinderOaxaca();
    if (!r) {
        wrap.innerHTML = `<div class="card">
            <h3 class="marg-0-0-8">Förklarad och oförklarad löneskillnad</h3>
            <p class="farg-dampad fs-md marg-0">
                För få observationer (kräver minst 50 personer totalt och ${statGolv()} av varje kön).${provaEnskiltText()}
            </p>
        </div>`;
        return;
    }
    const fmtPct = v => (v >= 0 ? '+' : '') + svPct(v, 1);
    // Talen har verktygets tecken, kvinnor mot män, och andelarna av den råa skillnaden behåller sitt tecken
    // (blinderOaxaca i src/lib/regression.js): verkar delarna åt olika håll är den ena andelen negativ.
    const ragap = r.rawGapPct, forklarat = r.explainedPct, oforklarat = r.unexplainedPct;
    const motsatt = r.andelForklarad != null && r.andelForklarad < 0 ? 'den förklarade' : r.andelOforklarad != null && r.andelOforklarad < 0 ? 'den oförklarade' : null;

    // Texterna följer modellen (ADR-56); noteringen om det bortvalda tas ur huvudregressionen.
    const t = _fmTexter(r.modell);
    const bortvalt = reg && !reg.error && Array.isArray(reg.bortvalt) ? reg.bortvalt : [];
    const variabelText = [...(r.modell.alder ? ['ålder'] : []),
        ...(r.modell.bas && !r.modell.yrkesgrupp ? [`en indikator per ${T.niva.en}, referens BAS ${esc(String(r.basRef))}`] : []),
        ...(r.modell.yrkesgrupp ? [`en indikator per ${T.enhet.en} inom BAS, referens ${esc(String(r.gruppRef))}`] : [])].join(' och ');
    // Per-variabel-tabell
    const compLabel = { intercept: 'Konstant (grundnivå)', age: 'Ålder', bas: `${_FM_ETIKETT.bas} (alla indikatorer)`, yrke: `${_FM_ETIKETT.yrkesgrupp} (alla indikatorer; BAS ingår)` };
    const compRows = Object.entries(r.componentsPct).map(([k, v]) => `
        <tr>
            <td><strong>${compLabel[k]}</strong></td>
            <td class="t-tal">${fmtPct(v.q)}</td>
            <td class="t-tal">${fmtPct(v.u)}</td>
            <td class="farg-dampad tabelltal ta-hoger">${fmtPct(v.i)}</td>
        </tr>`).join('');

    wrap.innerHTML = `
        <div class="card">
            <h3 class="marg-0-0-6">Förklarad och oförklarad löneskillnad
                <span class="info-tip" data-tooltip="Uppdelningen enligt Blinder (1973) och Oaxaca (1973). Delar upp den råa skillnaden i tre delar: hur mycket beror på att kvinnor och män har olika karakteristika (förklarat), och hur mycket beror på att samma egenskaper betalas olika (oförklarat — det statistiken inte kan förklara, inte ett mått på diskriminering).">${ikon('info', 14)}</span>
            </h3>
            <p class="text-dampad-sm lh-1_55 marg-0-0-14">
                Den råa skillnaden i månadslön delas upp i den del som <em>förklaras</em> av strukturella skillnader
                (${esc(t.fras)}) och den del som är <em>oförklarad</em> — det som <strong>inte</strong> kan
                tillskrivas att kvinnor och män i organisationen skiljer sig i ${esc(t.forklarasAv)}.
                Den oförklarade delen är det lönekartläggningen ska adressera.${bortvalt.length ? ` ${esc(bortvalt.map(b => _fmNoteringText(b).replace(' nedan', ' här')).join(' '))}` : ''}
            </p>

            <div class="rutnat gap-14 kolumner-3-lika marg-b-18">
                <div class="bak-accent-yta rund-8 pad-14 ta-mitt">
                    <div class="etikett-versal">Rå skillnad, kvinnor mot män</div>
                    <div class="farg-accent-mork fs-nyckeltal fw-700 marg-t-4">${fmtPct(ragap)}</div>
                    <div class="finstilt">n = ${kvinnorOchMan(r.nKv, r.nMa, ' + ')}</div>
                </div>
                <div class="bak-ok-bg rund-8 pad-14 ta-mitt">
                    <div class="etikett-versal">Förklarat av ${esc(t.fras)}, procentenheter</div>
                    <div class="farg-ok fs-nyckeltal fw-700 marg-t-4">${svTal(Math.abs(forklarat), 1)}</div>
                    ${r.andelForklarad != null ? `<div class="finstilt">≈ ${svPct(r.andelForklarad, 0)} av den råa skillnaden</div>` : ''}
                </div>
                <div class="bak-varning-bg rund-8 pad-14 ta-mitt">
                    <div class="etikett-versal">Oförklarat, procentenheter</div>
                    <div class="farg-varning fs-nyckeltal fw-700 marg-t-4">${svTal(Math.abs(oforklarat), 1)}</div>
                    ${r.andelOforklarad != null ? `<div class="finstilt">≈ ${svPct(r.andelOforklarad, 0)} av den råa skillnaden</div>` : ''}
                </div>
            </div>

            <p class="text-dampad-sm lh-1_55 marg-0-0-14">Den råa skillnaden räknas som i kortet ovan: kvinnors lön mot mäns, negativt när kvinnor ligger lägre; de två delarna är hur många procentenheter av det som förklaras respektive blir kvar${motsatt ? ` (${motsatt} delen drar här åt motsatt håll mot den råa skillnaden, så dess andel är negativ och den andra över 100 %)` : ''}. Den oförklarade delen här och huvudtalet ovan mäter samma skillnad med samma variabler (${variabelText}); de skiljer sig något eftersom uppdelningen skattar kvinnors och mäns lönesättning var för sig. (Metoden räknar internt mäns lön mot kvinnors; talen är omräknade.)</p>

            <details open>
                <summary class="farg-text pekare fw-600">Visa uppdelning per variabel</summary>
                <div class="marg-t-10">
                    <table class="data-table st-09">${antalRubrik(r.nKv, r.nMa)}
                        <thead>
                            <tr>
                                <th>Variabel</th>
                                <th class="t-hoger" title="Hur mycket av den råa skillnaden förklaras av att kvinnor och män har olika fördelning på just denna variabel">Förklarat (Q)</th>
                                <th class="t-hoger" title="Hur mycket beror på att män och kvinnor får olika lön för samma värde på denna variabel">Koefficient-effekt (U)</th>
                                <th class="t-hoger" title="Samspel: skillnad i fördelning × skillnad i avkastning. Räknas som oförklarat.">Samspel (I)</th>
                            </tr>
                        </thead>
                        <tbody>${compRows}</tbody>
                    </table>
                    <p data-hjalptext class="text-dampad-xs lh-1_5 marg-10-0-0">
                        <strong>Tolkning:</strong> Klassisk Blinder-Oaxaca-uppdelning. Q = skillnader i egenskaper (${esc(t.fras)}) värderade
                        med kvinnornas lönesättning. U = skillnad i hur samma egenskaper betalas. I = samspel mellan de två.
                        Förklarat = Q. Oförklarat = U + I.${r.modell.bas ? ` Raden ${r.modell.yrkesgrupp ? _FM_ETIKETT.yrkesgrupp : _FM_ETIKETT.bas} är summan över alla indikatorer; en grupp som
                        bara finns hos ett kön hamnar i samspelet.` : ''}
                    </p>
                </div>
            </details>

            <div class="bak-varning-bg rund-4 fs-sm lh-1_55 marg-t-14 pad-10-12">
                <strong>Vad betyder detta i samverkan?</strong><br>
                Den <em>förklarade</em> delen (${svTal(Math.abs(forklarat), 1)} procentenheter) beror på att kvinnor och män
                i organisationen skiljer sig i ${esc(t.forklarasAv)}. Den hänsyn man rimligt
                kan ta är dessa strukturella skillnader. Den <em>oförklarade</em> delen (${svTal(Math.abs(oforklarat), 1)} procentenheter)
                är vad lönekartläggningen ska <strong>analysera djupare</strong> — sakliga skäl
                måste finnas dokumenterade för att motivera den.
            </div>
        </div>
    `;
}
