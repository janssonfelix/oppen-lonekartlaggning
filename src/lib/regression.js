// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Regressionsmodeller för lika arbete
 *
 * Rena, testbara modeller: huvudregressionen (verktygets huvudtal, den justerade
 * löneskillnaden), OLS-baserad kollinearitetsdiagnos, gap per BAS
 * (betingade regressioner), sekventiell dekomponering med BAS-indikatorer och
 * yrkesgrupp inom BAS, kvantilregression (IRLS) samt Blinder-Oaxaca-
 * dekomposition. Modellerna tar allt de behöver som parametrar (rader, listor,
 * statGolv-värdet, den inställda tröskeln och förklaringsmodellen) och läser inget
 * globalt tillstånd.
 *
 * Appen importerar dem (ADR-98); src/app/50-regressionsmodeller.js
 * och korOLSRegression i 51-lika-arbete-regressionskort.js är de tunna adaptrarna
 * som läser hamtaData(), statGolv() och resten av tillståndet. OLS-kärnan
 * (anpassaOLS, invertera, matrisprodukt, pVardeTvasidigt, tKvantil) ligger i stat.js. Ingen modell här
 * räknar BAS som ett tal; BAS-rangen (basRangordning) finns kvar i likvardighet.js för Lägre krav.
 *
 * @see 50-regressionsmodeller.js (adaptern i appen)
 */

import { anpassaOLS, invertera, matrisprodukt, median, pVardeTvasidigt, tKvantil } from './stat.js';
import { STANDARDTERMER as T, fyllTermer, ordForAntal, stor } from './termer.js';
import { kvinnorOchMan, personOrd } from './namn.js';
import { arKvinna, arMan } from './kon.js';
import { konsMedianer } from './struktur.js';


// Stegens namn i den sekventiella dekomponeringen är nycklar: kortet, rapporten, exporten och testerna slår upp stegen
// på dem, så de står kvar oförändrade. Det som visas för ett steg kommer ur termerna (stegEtikett, ADR-74).
export const STEG_BAS = '+ BAS-intervall';
export const STEG_YRKE = '+ Yrkesgrupp';
/** Noten för ett steg eller intervall som inte skattades, per status: 'too_few' (för få observationer), 'singular'
 * (designmatrisen går inte att invertera) och 'ingen_spridning' (residualen saknar spridning, anpassaOLS: gapet finns
 * men inget standardfel, p-värde eller intervall). */
export const STATUS_NOT = Object.freeze({ too_few: 'för få obs', singular: 'multikollinearitet', ingen_spridning: 'ingen lönespridning' });
/** Stegets namn som det visas: STEG_YRKE blir "+ AID-etikett inom BAS", STEG_BAS "+ BAS-intervall"; övriga som de är. */
export function stegEtikett(namn) {
    if (namn === STEG_YRKE) return `+ ${T.enhet.en} inom BAS`;
    if (namn === STEG_BAS) return `+ ${T.niva.en}`;
    return namn;
}
/**
 * Nyckeln för stegets namn per variabel, för appen som slår upp stegen på den.
 * @param {'bas'|'yrkesgrupp'} variabel
 * @returns {string}
 */
export function stegNamn(variabel) {
    return variabel === 'bas' ? STEG_BAS : STEG_YRKE;
}

// ---- Förklaringsmodellen som värde (ADR-56) ----
// Vilka variabler huvudregressionen, trappan och Blinder-Oaxaca räknar bort utöver kön. Standard är ADR-44/46/53-modellen:
// BAS-intervall och ålder, utan yrkesgrupp. Lagras i appen som null när den är standard (12-tillstand.js).
export const FORKLARINGSMODELL_STANDARD = Object.freeze({ bas: true, alder: true, yrkesgrupp: false, skal: '' });
/** Under så många procentenheter i förklaringsgrad (R²) räknas en variabel som "tillför lite" (beslut 2026-11-05). */
export const TILLFOR_GRANS_PP = 0.5;
/** Under så många rader är urvalet litet för en modell med flera variabler: uppdelningen och kvantilregressionen skattas
 * inte, och diagnostiken varnar för instabila estimat. */
export const MODELL_MIN_N = 50;
/** En skattning kräver minst så många rader utöver antalet koefficienter (frihetsgrader kvar för residualerna). */
export const OVER_KOEFFICIENTER = 5;
/** Gränsen som funktion, för appen. */
export function tillforGransPp() { return TILLFOR_GRANS_PP; }
const SKAL_MAX = 300;

/**
 * Har lönefilen ålder? Sant när minst en rad har en ålder över 0 (ADR-64). Ålderskolumnen är valfri: saknas den läser
 * inläsningen ålder 0 på varje rad, och då räknas modellerna utan ålder i stället för att alla rader faller bort.
 * @param {any[]} rader
 */
export function harAlderIRader(rader) {
    return (rader || []).some(d => d && d.alder > 0);
}
/** Raden har det som modellerna kräver: positiv lön, känt kön och, när lönefilen har ålder, en ålder över 0. */
const _modellRad = (d, harAlder) => d && d.lon > 0 && (!harAlder || d.alder > 0) && typeof d.kon === 'string'
    && (arKvinna(d) || arMan(d));

/**
 * Normaliserar ett värde från konfigurationsfilen eller gränssnittet till en giltig modell.
 * @param {any} v
 * @param {{harYrke?: boolean, harAlder?: boolean}} [opts] harYrke = datat har AID eller yrke (annars kan yrkesgrupp
 *   inte väljas); harAlder = lönefilen har ålder (annars räknas ålder inte bort, ADR-64)
 * @returns {{modell: {bas:boolean, alder:boolean, yrkesgrupp:boolean, skal:string}, varningar: string[]}}
 */
export function normaliseraForklaringsmodell(v, { harYrke = true, harAlder = true } = {}) {
    const varningar = [];
    const utanAlder = m => {
        if (m.alder && !harAlder) {
            m.alder = false;
            varningar.push('Ålder kan inte räknas bort: lönefilen saknar ålder.');
        }
        return m;
    };
    if (v == null) return { modell: utanAlder({ ...FORKLARINGSMODELL_STANDARD }), varningar };
    if (typeof v !== 'object' || Array.isArray(v)) {
        varningar.push('Förklaringsmodellen i filen gick inte att läsa; standardmodellen används.');
        return { modell: utanAlder({ ...FORKLARINGSMODELL_STANDARD }), varningar };
    }
    const modell = utanAlder({ bas: v.bas === true, alder: v.alder === true, yrkesgrupp: v.yrkesgrupp === true,
        skal: typeof v.skal === 'string' ? v.skal.slice(0, SKAL_MAX) : '' });
    if (modell.yrkesgrupp && !harYrke) {
        modell.yrkesgrupp = false;
        varningar.push(fyllTermer('{Enhet.en} inom BAS kan inte väljas: lönefilen saknar {kod.en} och {namn.en}.', T));
    }
    if (modell.yrkesgrupp && !modell.bas) {
        modell.bas = true;
        varningar.push(fyllTermer('{Enhet.en} inom BAS förutsätter {niva.en}; BAS är valt.', T));
    }
    return { modell, varningar };
}

/** @param {{bas:boolean, alder:boolean, yrkesgrupp:boolean, skal:string}} m */
export function forklaringsmodellArStandard(m) {
    const n = normaliseraForklaringsmodell(m).modell;
    return n.bas === FORKLARINGSMODELL_STANDARD.bas && n.alder === FORKLARINGSMODELL_STANDARD.alder
        && n.yrkesgrupp === FORKLARINGSMODELL_STANDARD.yrkesgrupp && n.skal === FORKLARINGSMODELL_STANDARD.skal;
}

/** Variablerna i modellen i den fasta ordningen BAS, ålder, yrkesgrupp. @returns {Array<'bas'|'alder'|'yrkesgrupp'>} */
export function modellVariabler(m) {
    return /** @type {Array<'bas'|'alder'|'yrkesgrupp'>} */ (['bas', 'alder', 'yrkesgrupp'].filter(k => m && m[k] === true));
}

/** Frasen i löptext: "när {fras} räknats bort". Tom sträng för endast kön. */
export function modellFras(m) {
    const delar = [];
    if (m && m.alder) delar.push('ålder');
    if (m && m.bas) delar.push(T.niva.en);
    if (m && m.yrkesgrupp) delar.push(T.enhet.en);
    if (delar.length <= 1) return delar.join('');
    return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`;
}

/** Modellen i ord för modelDesc och rapporten: "kön + ålder + BAS-intervall (indikatorer)" (orden ur termerna). */
export function modellBeskrivning(m) {
    const delar = ['kön'];
    if (m && m.alder) delar.push('ålder');
    if (m && m.bas) delar.push(`${T.niva.en} (indikatorer)`);
    if (m && m.yrkesgrupp) delar.push(`${T.enhet.en} inom BAS (fasta effekter)`);
    return delar.join(' + ');
}

// Diagnostiserar varför modellen misslyckas
export function kollinearitetsdiagnos(rader, basLista) {
    const issues = [];
    // Helt enkönade BAS
    let singleSexBas = 0;
    basLista.forEach(b => {
        const sub = rader.filter(d => d.bas === b);
        if (sub.length < 3) return;
        const hasKv = sub.some(d => arKvinna(d));
        const hasMa = sub.some(d => arMan(d));
        if (!hasKv || !hasMa) singleSexBas++;
    });
    if (singleSexBas > 0) issues.push(`<strong>${singleSexBas}</strong> ${ordForAntal(singleSexBas, T.niva)} har bara ett kön – könseffekten kan inte estimeras inom ${singleSexBas === 1 ? 'det' : 'dessa'}.`);
    if (basLista.length < 2) issues.push(`Endast <strong>${basLista.length}</strong> ${ordForAntal(basLista.length, T.niva)} i urvalet – ingen variation att estimera BAS-effekten med.`);
    if (rader.length < MODELL_MIN_N)  issues.push(`Litet urval (n=${rader.length}) – kan ge instabila estimat.`);
    return issues;
}

// Per-BAS conditional regressions: gap inom varje BAS efter ålderskontroll.
// golv = statGolv(): minsta antal per kön i en BAS för att en regression ska köras. Utan ålder i lönefilen (ADR-64)
// skattas kön ensamt inom varje BAS.
export function gapPerBas(rader, basLista, { golv }) {
    // Modellen tar log(lön) och kodar kön binärt. Rader utan positiv lön ger
    // -Infinity, rader utan ålder skevar centreringen, och rader med okänt kön
    // skulle räknas som MÄN av `kon.includes('kvinna') ? 1 : 0`. Filtret hör
    // därför hemma här i stället för hos anroparen — av tre anropare skickade
    // två in ofiltrerad hamtaData() (JPA-exporten och gruppdossiern).
    const harAlder = harAlderIRader(rader);
    const giltiga = (rader || []).filter(d => _modellRad(d, harAlder));
    const out = [];
    basLista.forEach(b => {
        const sub = giltiga.filter(d => d.bas === b);
        const kv  = sub.filter(d => arKvinna(d));
        const ma  = sub.filter(d => arMan(d));
        if (kv.length < golv || ma.length < golv) {
            out.push({ bas: b, n: sub.length, kvN: kv.length, maN: ma.length, status: 'too_few' });
            return;
        }
        const aMean = harAlder ? sub.reduce((s,d)=>s+d.alder,0)/sub.length : 0;
        const medAlder = harAlder && sub.some(d => d.alder !== aMean);
        const X = sub.map(d => [1, arKvinna(d)?1:0, ...(medAlder ? [d.alder - aMean] : [])]);
        const y = sub.map(d => Math.log(d.lon));
        const fit = anpassaOLS(X, y);
        if (!fit) { out.push({ bas: b, n: sub.length, kvN: kv.length, maN: ma.length, status: 'singular' }); return; }
        if (fit.utanSpridning) { out.push({ bas: b, n: sub.length, kvN: kv.length, maN: ma.length, status: 'ingen_spridning', gapPct: (Math.exp(fit.beta[1]) - 1) * 100 }); return; }
        const beta = fit.beta[1];
        const se   = Math.sqrt(Math.max(0, fit.vcovHC3[1][1])); // HC3 robust SE
        const p    = pVardeTvasidigt(se > 0 ? beta / se : NaN, fit.n, fit.k);
        const tq   = tKvantil(0.975, fit.n - fit.k);   // t-kvantil för 95 % KI (ADR-105)
        const ciLo = (Math.exp(beta - tq*se) - 1) * 100;
        const ciHi = (Math.exp(beta + tq*se) - 1) * 100;
        // Lönenivåerna för samma personer som regressionen (protokollet redovisar median och medelvärde, ADR-79). De
        // räknas bara här, där båda könen når golvet.
        const lonKv = kv.map(d => d.lon), lonMa = ma.map(d => d.lon);
        const medel = l => l.reduce((s, x) => s + x, 0) / l.length;
        out.push({ bas: b, n: sub.length, kvN: kv.length, maN: ma.length, gapPct: (Math.exp(beta)-1)*100, ciLow: ciLo, ciHigh: ciHi, pValue: p, R2: fit.R2, status: 'ok',
            medKv: median(lonKv), medMa: median(lonMa), medelKv: medel(lonKv), medelMa: medel(lonMa) });
    });
    return out;
}

// Sekventiell dekomponering: visa hur gapet krymper när kontroller läggs till
// BAS kodas som indikatorvariabler (en kolumn per BAS-intervall utom det första, som är referens),
// så att varje intervall får sin egen nivå — ingen antagen lika stor löneskillnad per bokstav.
export function basIndikatorer(basLista) {
    return basLista.slice(1);
}

// golv = statGolv(): minsta antal per kön för att ett ansvarssteg ska redovisas.
// modell = förklaringsmodellen (ADR-56): stegen är "Endast kön" följt av ett steg per vald variabel i ordningen
// BAS, ålder, yrkesgrupp, var och en ovanpå de föregående. Yrkesgruppssteget räknas alltid när BAS är med (det
// visas efter huvudtalet när det inte är valt, ADR-46); "+ Ansvar" läggs sist ovanpå den valda modellen.
export function stegvisGap(rader0, alderMedel, basLista, { golv, modell = FORKLARINGSMODELL_STANDARD }) {
    const m = normaliseraForklaringsmodell(modell, { harAlder: harAlderIRader(rader0) }).modell;
    // rows = de rader modellen kan räkna: filtret ligger i _sekvensRigg, så att anroparen inte behöver det.
    const { rader: rows, y, isKv, ageC, bygg, skatta, steg } = _sekvensRigg(rader0, alderMedel, basLista);
    const olsVar = modellVariabler(m).filter(v => v !== 'yrkesgrupp');
    const ut = steg(olsVar).map(skatta);
    const medAlder = m.alder;
    // Yrkesgrupp inom BAS (ADR-46): sist bland modellens steg; utan ålder vald räknas det utan ålderskolumnen.
    if (m.bas) ut.push(yrkesgruppGap(rows, y, isKv, ageC, { medAlder }));
    // Ansvar (ansvarskod) som eget sista steg: en indikator per ansvarsgrupp med minst k personer;
    // mindre grupper räknas med "inget". Redovisas separat, inte i huvudtalet (ADR-33).
    const grupper = ['ledning', 'uppdrag'].filter(g => rows.filter(r => r.ansvarsgrupp === g).length >= golv);
    if (rows.some(r => r.ansvarsgrupp) && grupper.length) {
        /** @type {any} */
        const ansvar = rows.map(d => grupper.map(g => (d.ansvarsgrupp === g ? 1 : 0)));
        ut.push(m.yrkesgrupp
            ? yrkesgruppGap(rows, y, isKv, ageC, { medAlder, extra: ansvar, name: '+ Ansvar' })
            : skatta({ name: '+ Ansvar', X: bygg(olsVar, i => ansvar[i]) }));
    }
    return ut;
}

/**
 * Könsskillnaden med huvudregressionens standardkodning, för ett urval (ADR-78; översikten per huvudområde i
 * sektor.js): log lön = kön + [ålder centrerad] + en indikator per BAS-intervall utom det alfabetiskt första, HC3 och
 * t-kvantil, med reservsteget utan BAS när modellen inte kan skattas (medBas = false; sektor.js ger då inget tal när
 * urvalet har minst två BAS-intervall, antalBas). Förklaringsmodellen läses inte: översikten
 * följer inte användarens val i Lika arbete. Raderna filtreras som i stegen.
 * @param {any[]} rader0
 * @param {{medAlder?: boolean}} [opts] medAlder = lönefilen har ålder (ADR-64); anroparen ger den för hela filen
 * low och high är null när residualen saknar spridning (anpassaOLS utanSpridning): skillnaden är exakt och har inget intervall.
 * @returns {null | {pct:number, low:number|null, high:number|null, n:number, k:number, medBas:boolean, medAlder:boolean, antalBas:number}}
 */
export function justeradSkillnad(rader0, { medAlder = harAlderIRader(rader0) } = {}) {
    const giltiga = (rader0 || []).filter(d => _modellRad(d, medAlder));
    if (!giltiga.length) return null;
    const basList = [...new Set(giltiga.map(d => d.bas))].sort((a, b) => String(a).localeCompare(String(b), 'sv'));
    const ageMean = medAlder ? giltiga.reduce((s, d) => s + d.alder, 0) / giltiga.length : 0;
    const { y, bygg } = _sekvensRigg(giltiga, ageMean, basList, { medAlder });
    // Kolumnordningen som i huvudregressionen: [1, kön, (ålder), (BAS-indikatorer)].
    const alder = medAlder ? ['alder'] : [];
    for (const medBas of [true, false]) {
        const X = bygg(medBas ? [...alder, 'bas'] : alder);
        if (giltiga.length < X[0].length + OVER_KOEFFICIENTER) continue;
        const fit = anpassaOLS(X, y);
        if (!fit) continue;
        const b = fit.beta[1], se = Math.sqrt(Math.max(0, fit.vcovHC3[1][1]));
        const tq = tKvantil(0.975, fit.n - fit.k);
        // Utan spridning i residualen finns inget intervall (regressionsmodellen.md §7).
        const ki = d => (fit.utanSpridning ? null : (Math.exp(b + d * tq * se) - 1) * 100);
        return { pct: (Math.exp(b) - 1) * 100, low: ki(-1), high: ki(1),
            n: fit.n, k: fit.k, medBas, medAlder, antalBas: basList.length };
    }
    return null;
}

/**
 * Vad varje variabel tillför (ADR-56): förklaringsgraden och könsgapet med och utan variabeln, räknat mot
 * fullmodellen kön + BAS + ålder oberoende av vad som är valt, så att tabellen i panelen står still när man
 * kryssar. Yrkesgrupp mäts ovanpå fullmodellen (den är en tilläggsvariabel, aldrig i förslaget). Utan ålder i
 * lönefilen (ADR-64) är fullmodellen kön + BAS och ålder får ingen rad.
 * @param {any[]} rader0 råraderna; filtreras i _sekvensRigg @param {number} alderMedel @param {string[]} basLista
 * @param {{golv:number, harYrke?:boolean}} opts harYrke = datat har AID eller yrke
 * @returns {{full:{status:string, gapPct?:number, R2?:number, k?:number},
 *   rader:Array<{variabel:'bas'|'alder'|'yrkesgrupp', deltaR2pp:number, gapUtan:number, gapMed:number, tillforLite:boolean, status:string}>,
 *   forslag:{tabort:string[]}}}
 */
export function variabelTillfor(rader0, alderMedel, basLista, { golv: _golv, harYrke = false }) {
    // Samma filter som i stegen: lön > 0, kvinna eller man, ålder > 0 när lönefilen har ålder.
    const harAlder = harAlderIRader(rader0);
    const { rader: rows, y, isKv, ageC, bygg, skatta } = _sekvensRigg(rader0, alderMedel, basLista, { medAlder: harAlder });
    const fit = vars => skatta({ name: vars.join('+'), X: bygg(vars) });
    const full = fit(harAlder ? ['bas', 'alder'] : ['bas']);
    const rad = (variabel, utan, med) => {
        const status = utan.status === 'ok' && med.status === 'ok' ? 'ok' : utan.status !== 'ok' ? utan.status : med.status;
        const ok = status === 'ok';
        const deltaR2pp = ok ? (med.R2 - utan.R2) * 100 : NaN;
        return { variabel, status, deltaR2pp, gapUtan: ok ? utan.gapPct : NaN, gapMed: ok ? med.gapPct : NaN,
            tillforLite: ok && deltaR2pp < TILLFOR_GRANS_PP };
    };
    const rader = harAlder ? [rad('bas', fit(['alder']), full), rad('alder', fit(['bas']), full)] : [rad('bas', fit([]), full)];
    if (harYrke) rader.push(rad('yrkesgrupp', full, yrkesgruppGap(rows, y, isKv, ageC, { medAlder: harAlder })));
    const tabort = rader.filter(r => r.variabel !== 'yrkesgrupp' && r.tillforLite).map(r => r.variabel);
    return { full, rader, forslag: { tabort } };
}

// Det gemensamma underlaget för stegen: logaritmerad lön, könsindikator, centrerad ålder, BAS-indikatorer och
// hjälparna som bygger en designmatris av valda variabler och skattar ett steg.
// Raderna filtreras här, som i gapPerBas: lön > 0 (annars log = -Infinity), kvinna eller man (annars
// kodas okänt kön som man) och ålder > 0 när ålder ingår (medAlder; standard = lönefilen har ålder, ADR-64).
// `rader` är de rader som matriserna byggs av; anroparen använder dem för steg som läser raderna direkt.
/** @param {any[]} rows0 @param {number} ageMean @param {string[]} basList @param {{medAlder?: boolean}} [opts] */
function _sekvensRigg(rows0, ageMean, basList, { medAlder = harAlderIRader(rows0) } = {}) {
    const rows = (rows0 || []).filter(d => _modellRad(d, medAlder));
    const N = rows.length;
    const y    = rows.map(d => Math.log(d.lon));
    const isKv = rows.map(d => arKvinna(d) ? 1 : 0);
    const ageC = rows.map(d => d.alder - ageMean);
    const basInd = basIndikatorer(basList);
    const basD = rows.map(d => basInd.map(b => (d.bas === b ? 1 : 0)));
    const kolumn = { bas: i => basD[i], alder: i => [ageC[i]] };
    /** @param {string[]} vars @param {(i:number) => number[]} [extra] */
    const bygg = (vars, extra = () => []) => rows.map((_, i) => [1, isKv[i], ...vars.flatMap(v => kolumn[v](i)), ...extra(i)]);
    const namn = { bas: STEG_BAS, alder: '+ Ålder' };
    /** @param {string[]} vars */
    const steg = vars => [{ name: 'Endast kön', X: bygg([]) }, ...vars.map((v, j) => ({ name: namn[v], X: bygg(vars.slice(0, j + 1)) }))];
    /** @param {{name:string, X:number[][]}} s @returns {{name:string, status:string, gapPct?:number, R2?:number, k?:number, nGrupper?:number, nGrupperBada?:number, nPersoner?:number, nEnkonade?:number}} */
    const skatta = s => {
        if (!N || N < s.X[0].length + OVER_KOEFFICIENTER) return { name: s.name, status: 'too_few' };
        const fit = anpassaOLS(s.X, y);
        if (!fit) return { name: s.name, status: 'singular' };
        if (fit.utanSpridning) return { name: s.name, status: 'ingen_spridning', gapPct: (Math.exp(fit.beta[1]) - 1) * 100, k: fit.k };
        return { name: s.name, status: 'ok', gapPct: (Math.exp(fit.beta[1]) - 1) * 100, R2: fit.R2, k: fit.k };
    };
    return { rader: rows, y, isKv, ageC, bygg, skatta, steg };
}

/**
 * Steget "+ Yrkesgrupp": könsgapet efter fasta effekter för yrkesgrupp inom BAS (AID×BAS),
 * utöver ålder — löneskillnaden mellan kvinnor och män med samma yrkesgrupp, BAS och ålder.
 *
 * Skattas med inomtransformation (within-estimator): gruppmedelvärdet dras av från log-lön,
 * kön och ålder inom varje AID×BAS-grupp, och OLS körs utan intercept på de transformerade
 * variablerna. Det ger exakt samma könskoefficient som en indikator per grupp skulle ge
 * (Frisch–Waugh–Lovell), men går på 55 000 rader utan en designmatris med hundratals
 * kolumner. R² räknas mot den otransformerade lönens totala variation, så att den är
 * jämförbar med stegen före.
 *
 * Grupper med färre än statGolv() av något kön ingår i skattningen — gruppmedelvärdet är
 * ett mellanled, inte ett redovisat värde — men bara grupper med båda könen bidrar till
 * könskoefficienten (i en enkönad grupp är det transformerade könet noll). Antalet grupper
 * och personer steget bygger på följer med i resultatet.
 * Gruppnyckeln är AID-koden (eller yrket när AID saknas) inom BAS, samma som likvärdighetsanalysen.
 * Modellen läser ingen golv-gräns, så den tar inte emot golv (statGolv används bara i ansvarssteget).
 * medAlder = false utelämnar ålderskolumnen (ålder inte vald, ADR-56); extra = ytterligare kolumner per rad som
 * inomtransformeras i samma grupper (ansvarssteget ovanpå yrkesgrupp); name = stegets namn.
 * @returns {{name:string, status:string, gapPct?:number, R2?:number, k?:number,
 *           nGrupper?:number, nGrupperBada?:number, nPersoner?:number, nEnkonade?:number}}
 */
export function yrkesgruppGap(rader, y, arKv, alderC, { medAlder = true, extra = null, name = STEG_YRKE } = {}) {
    if (!rader.some(d => d.aid || d.yrke)) return { name, status: 'too_few', nGrupper: 0, nGrupperBada: 0, nPersoner: 0, nEnkonade: 0 };
    // Kolumnerna som inomtransformeras: kön, (ålder), (extra kolumner, t.ex. ansvarsindikatorer).
    const kol = rader.map((_, i) => [arKv[i], ...(medAlder ? [alderC[i]] : []), ...(extra ? extra[i] : [])]);
    const inom = inomYrkesgrupp(rader, y, kol);
    if (!inom.ok) return { name, status: 'too_few', ...inom.meta };
    const fit = anpassaOLS(inom.X, inom.yW);
    if (!fit) return { name, status: 'singular', ...inom.meta };
    if (fit.utanSpridning) return { name, status: 'ingen_spridning', gapPct: (Math.exp(fit.beta[0]) - 1) * 100, k: inom.k, ...inom.meta };
    return {
        name, status: 'ok',
        gapPct: (Math.exp(fit.beta[0]) - 1) * 100,
        R2: inom.R2Total(fit.rss),
        k: inom.k,
        ...inom.meta
    };
}

/**
 * Inomtransformationen för yrkesgrupp inom BAS (ADR-46): drar gruppmedelvärdet från log-lön och från varje kolumn i
 * `kol` inom AID×BAS-gruppen. Delas av steget + Yrkesgrupp och av huvudregressionen när yrkesgrupp är vald (ADR-56).
 * @param {any[]} rader @param {number[]} y @param {number[][]} kol kolumner per rad (utan intercept)
 * hGrupp är 1/n_g per rad, gruppdelen av den fulla designens hävstång (en indikator per grupp): den läggs till
 * hävstången på de transformerade kolumnerna när HC3 räknas (ADR-77).
 * @returns {{ok:boolean, X:number[][], yW:number[], hGrupp:number[], k:number, nGrupper:number, meta:{nGrupper:number, nGrupperBada:number, nPersoner:number, nEnkonade:number}, R2Total:(rss:number)=>number}}
 */
export function inomYrkesgrupp(rader, y, kol) {
    const N = rader.length;
    const p = kol[0].length;
    const nyckel = d => `${(d.aid || d.yrke || '').toString().trim()}|${d.bas ?? ''}`;
    const grupper = new Map();   // nyckel → { n, sy, s[] (summa per kolumn), kv, ma }
    const key = new Array(N);
    for (let i = 0; i < N; i++) {
        const k = nyckel(rader[i]); key[i] = k;
        let g = grupper.get(k);
        if (!g) { g = { n: 0, sy: 0, s: new Array(p).fill(0), kv: 0, ma: 0 }; grupper.set(k, g); }
        g.n++; g.sy += y[i]; for (let j = 0; j < p; j++) g.s[j] += kol[i][j];
        if (kol[i][0]) g.kv++; else g.ma++;   // kolumn 0 är könsindikatorn
    }
    let nGrupperBada = 0, nPersoner = 0;
    grupper.forEach(g => { if (g.kv > 0 && g.ma > 0) { nGrupperBada++; nPersoner += g.n; } });
    const meta = { nGrupper: grupper.size, nGrupperBada, nPersoner, nEnkonade: grupper.size - nGrupperBada };
    const yMedel = y.reduce((s, v) => s + v, 0) / N;
    let tss = 0; for (let i = 0; i < N; i++) tss += (y[i] - yMedel) ** 2;
    const R2Total = rss => (tss > 0 ? 1 - rss / tss : 0);
    // Frihetsgrader: lutningarna plus en nivå per grupp
    if (N < grupper.size + p + 5 || nGrupperBada === 0) return { ok: false, X: [], yW: [], hGrupp: [], k: p + grupper.size, nGrupper: grupper.size, meta, R2Total };
    const X = new Array(N), yW = new Array(N), hGrupp = new Array(N);
    for (let i = 0; i < N; i++) {
        const g = grupper.get(key[i]);
        X[i] = kol[i].map((v, j) => v - g.s[j] / g.n);
        yW[i] = y[i] - g.sy / g.n;
        hGrupp[i] = 1 / g.n;
    }
    return { ok: true, X, yW, hGrupp, k: p + grupper.size, nGrupper: grupper.size, meta, R2Total };
}

/** IRLS-varvens tak i kvantilregressionen (regressionsmodellen.md §6). */
export const KVANTIL_MAX_VARV = 60;

/**
 * Kvantilregression via IRLS (Iteratively Reweighted Least Squares).
 * Estimerar τ:te kvantilen istället för medelvärdet. Ger insyn i hur lönegapet
 * beter sig i olika delar av lönefördelningen ("glasstaket" vs "klistergolvet").
 * Startvärde tas från OLS för snabb konvergens. eps = 1e-6 hindrar division-med-noll
 * när residual ≈ 0.
 * @param {number[][]} X - n×k designmatris.
 * @param {number[]} y - n-vektor (typiskt log(lön)).
 * @param {number} tau - Kvantil ∈ (0,1), t.ex. 0.5 för median, 0.9 för P90.
 * @param {number} [maxVarv=60]
 * @param {number} [tolerans=1e-5]
 * @param {number[]|null} [start] - startvärde för β (annars OLS-lösningen); påverkar bara hur snabbt det konvergerar.
 * @returns {null | {beta:number[], konvergerat:boolean, andring:number[]}} null om n < k+5 eller XtWX singulär;
 *   `konvergerat` är falskt när maxVarv tog slut innan ändringen i β föll under toleransen (skattningen är då den
 *   sista); `andring` är |Δβ| per koefficient i sista varvet.
 */
export function kvantilregression(X, y, tau, maxVarv = KVANTIL_MAX_VARV, tolerans = 1e-5, start = null) {
    if (!X || !X.length || !X[0]?.length) return null;
    const n = X.length, k = X[0].length;
    if (n < k + OVER_KOEFFICIENTER) return null;
    // Starta från OLS för snabb konvergens, eller från ett givet startvärde (bootstrappen startar i punktskattningen)
    let beta;
    if (Array.isArray(start) && start.length === k && start.every(Number.isFinite)) beta = start.slice();
    else {
        const olsFit = anpassaOLS(X, y);
        if (!olsFit) return null;
        beta = olsFit.beta.slice();
    }
    const eps = 1e-6;
    let konvergerat = false, andring = new Array(k).fill(0);
    // Bara radernas nollskilda kolumner räknas (BAS-indikatorerna är mest nollor, ADR-63), i platta typade fält; en
    // nolla bidrar inte till någon summa och ordningen är densamma, så resultatet är detsamma som med hela raden.
    const rs = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) { let c = 0; for (let j = 0; j < k; j++) if (X[i][j] !== 0) c++; rs[i + 1] = rs[i] + c; }
    const kol = new Int32Array(rs[n]), val = new Float64Array(rs[n]);
    for (let i = 0, p = 0; i < n; i++) for (let j = 0; j < k; j++) if (X[i][j] !== 0) { kol[p] = j; val[p] = X[i][j]; p++; }
    const S = new Float64Array(k * k), w = new Float64Array(n);
    for (let iter = 0; iter < maxVarv; iter++) {
        for (let i = 0; i < n; i++) {
            let yhat = 0;
            for (let p = rs[i]; p < rs[i + 1]; p++) yhat += val[p] * beta[kol[p]];
            const r = y[i] - yhat;
            const wTau = r >= 0 ? tau : (1 - tau);
            w[i] = wTau / Math.max(Math.abs(r), eps);
        }
        // Lös WLS: β = (X' W X)^-1 X' W y
        S.fill(0);
        const XtWy = new Array(k).fill(0);
        for (let i = 0; i < n; i++) {
            const wi = w[i], yi = y[i], p0 = rs[i], p1 = rs[i + 1];
            for (let p = p0; p < p1; p++) {
                const a = kol[p], xa = val[p];
                XtWy[a] += wi * xa * yi;
                const rad = a * k;
                for (let q = p0; q < p1; q++) S[rad + kol[q]] += wi * xa * val[q];
            }
        }
        const XtWX = Array.from({ length: k }, (_, a) => Array.from(S.subarray(a * k, a * k + k)));
        const inv = invertera(XtWX);
        if (!inv) return null;
        const newBeta = matrisprodukt(inv, XtWy.map(v => [v])).map(r => r[0]);
        // Konvergens-check
        andring = newBeta.map((v, i) => Math.abs(v - beta[i]));
        const delta = andring.reduce((a, v) => a + v, 0);
        beta = newBeta;
        if (delta < tolerans) { konvergerat = true; break; }
    }
    return { beta, konvergerat, andring };
}

/**
 * Blinder-Oaxaca-dekomposition (Blinder 1973, Oaxaca 1973).
 *
 * Bryter ned rågapet i ln(lön) mellan män och kvinnor i tre komponenter:
 *
 *   ΔÄ = (X̄_M − X̄_F) · β_F   +   X̄_F · (β_M − β_F)   +   (X̄_M − X̄_F) · (β_M − β_F)
 *        ──────── Endowment ────   ──── Coefficient ────   ────── Interaction ──────
 *
 * "Endowment" = skillnaden förklaras av att män och kvinnor har olika
 *    karakteristika (ålder, BAS-fördelning) värderade till kvinnornas
 *    avkastning. Detta är den "förklarade" delen.
 * "Coefficient" = män får olika avkastning på samma karakteristika.
 * "Interaction" = samspel mellan skillnader i karakteristika och
 *    skillnader i avkastning. Räknas som "oförklarat" i en tredelad uppdelning.
 *
 * Klassisk presentation:
 *   Förklarat   = Endowment
 *   Oförklarat  = Coefficient + Interaction
 *
 * Modell: ln(lön) ~ ålder (centrerad) + en indikator per BAS-intervall — samma kodning som huvudregressionen
 * (ADR-44, ADR-53) — körd separat för kvinnor respektive män. Med förklaringsmodellen (ADR-56) kan ålder eller
 * BAS utelämnas, och yrkesgrupp inom BAS ersätter BAS-indikatorerna med en indikator per AID×BAS-grupp (samma
 * referensregel; komponenten heter då yrke). Endast kön ger null. Referensintervallet är det alfabetiskt första
 * som finns hos BÅDA könen; ett intervall som bara finns hos ett kön får en indikator bara i det könets modell
 * (det andra könets koefficient är 0), så dess bidrag hamnar i samspelet. Komponenterna redovisas per
 * variabel som intercept, ålder och BAS, där BAS är summan över indikatorerna.
 *
 * Tecknet: metoden räknar män mot kvinnor i log-rummet (`components`, `_raw`). Talen i procent har verktygets tecken,
 * kvinnor mot män (negativt när kvinnor ligger lägre): en log-komponent c blir (exp(−c) − 1) · 100, både för helheten
 * (`rawGapPct`, `explainedPct`, `unexplainedPct`) och per variabel (`componentsPct`). `andelForklarad` och
 * `andelOforklarad` är delarnas andel av den råa skillnaden i log-rummet, i procent och med tecken: de summerar till
 * 100, och när delarna verkar åt olika håll är den ena negativ (null när |rawGapLog| < 1e-9).
 *
 * @param {any[]} rader - råradernas poster; filtreras här på lön, ålder och kön.
 * @param {{golv:number, modell?:any}} opts golv = statGolv(); modell = förklaringsmodellen.
 * @returns {null | {
 *   modell:{bas:boolean, alder:boolean, yrkesgrupp:boolean, skal:string},
 *   rawGapPct:number, explainedPct:number, unexplainedPct:number, andelForklarad:number|null, andelOforklarad:number|null,
 *   components:{[k:string]:{q:number,u:number,i:number}}, componentsPct:{[k:string]:{q:number,u:number,i:number}},
 *   basRef:string|null, basIndikatorer:string[], gruppRef:string|null, gruppIndikatorer:string[],
 *   n:number, nKv:number, nMa:number,
 *   _raw:{rawGapLog:number, q:number, u:number, i:number}
 * }}
 */
export function blinderOaxaca(rader, { golv, modell = FORKLARINGSMODELL_STANDARD }) {
    const harAlder = harAlderIRader(rader);
    const m = normaliseraForklaringsmodell(modell, { harYrke: rader.some(d => d.aid || d.yrke), harAlder }).modell;
    if (!m.bas && !m.alder) return null;   // endast kön: inget att dela upp
    const raw = rader.filter(d => _modellRad(d, harAlder));
    if (raw.length < MODELL_MIN_N) return null;
    const kv = raw.filter(d => arKvinna(d));
    const ma = raw.filter(d => arMan(d));
    if (kv.length < golv || ma.length < golv) return null;

    const ageMean = raw.reduce((s, d) => s + d.alder, 0) / raw.length;
    // Gruppindikatorerna: BAS, eller yrkesgrupp inom BAS (nyckel som yrkesgruppGap) när den är vald.
    const gruppAv = m.yrkesgrupp ? (d => `${(d.aid || d.yrke || '').toString().trim()}|${d.bas ?? ''}`) : (d => d.bas);
    const gruppNamn = m.yrkesgrupp ? 'yrke' : 'bas';
    let gruppRef = null, indikatorer = [];
    if (m.bas) {
        const alla = [...new Set(raw.map(gruppAv))].sort((a, b) => String(a).localeCompare(String(b), 'sv'));
        const harKv = new Set(kv.map(gruppAv)), harMa = new Set(ma.map(gruppAv));
        gruppRef = alla.find(g => harKv.has(g) && harMa.has(g));
        if (gruppRef == null) return null;
        indikatorer = alla.filter(g => g !== gruppRef);
    }
    // Kolumnernas namn: konstant, (ålder), en per indikator. Komponenterna summeras per namn.
    const kolNamn = ['intercept', ...(m.alder ? ['age'] : []), ...indikatorer.map(() => gruppNamn)];
    const p = kolNamn.length;

    // Designmatris för en grupp: [1, (ålder − ageMean), indikator per grupp utom referensen]. En indikator som är noll
    // för alla i gruppen (gruppen saknas hos könet) lämnas utanför gruppens skattning och får β = 0.
    const kolumner = group => indikatorer.map(g => group.some(d => gruppAv(d) === g));
    const design = (group, med) => ({
        X: group.map(d => [1, ...(m.alder ? [d.alder - ageMean] : []), ...indikatorer.filter((_, j) => med[j]).map(g => (gruppAv(d) === g ? 1 : 0))]),
        y: group.map(d => Math.log(d.lon)) });
    const medKv = kolumner(kv), medMa = kolumner(ma);
    const dKv = design(kv, medKv), dMa = design(ma, medMa);
    const fitK = anpassaOLS(dKv.X, dKv.y);
    const fitM = anpassaOLS(dMa.X, dMa.y);
    if (!fitK || !fitM) return null;
    const fasta = m.alder ? 2 : 1;
    // Koefficienter i full längd, 0 där gruppen saknas hos könet.
    const fullBeta = (fit, med) => { const b = fit.beta.slice(0, fasta); let j = fasta; for (const x of med) b.push(x ? fit.beta[j++] : 0); return b; };
    const betaKv = fullBeta(fitK, medKv), betaMa = fullBeta(fitM, medMa);

    // Gruppmedelvärden för X̄ i full längd.
    const meanX = group => {
        const out = new Array(p).fill(0);
        for (const d of group) {
            out[0] += 1;
            if (m.alder) out[1] += d.alder - ageMean;
            const g = gruppAv(d);
            indikatorer.forEach((b, j) => { if (g === b) out[fasta + j] += 1; });
        }
        return out.map(v => v / group.length);
    };
    const xKv = meanX(kv), xMa = meanX(ma);

    const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
    const rawGapLog = dot(xMa, betaMa) - dot(xKv, betaKv);

    // Dekomposition per kolumn; indikatorerna summeras till en komponent (bas eller yrke).
    /** @type {{[k:string]: {q:number,u:number,i:number}}} */
    const components = {};
    for (const k of kolNamn) if (!components[k]) components[k] = { q: 0, u: 0, i: 0 };
    let qSum = 0, uSum = 0, iSum = 0;
    for (let k = 0; k < p; k++) {
        const dx = xMa[k] - xKv[k];          // skillnad i karakteristika
        const db = betaMa[k] - betaKv[k];    // skillnad i koefficient
        const q = dx * betaKv[k];            // endowment
        const u = xKv[k] * db;               // coefficient
        const i = dx * db;                   // interaction
        const c = components[kolNamn[k]];
        c.q += q; c.u += u; c.i += i;
        qSum += q; uSum += u; iSum += i;
    }
    // Kontroll: qSum + uSum + iSum ≈ rawGapLog (avvikelse ~1e-10 förväntas pga floating point)

    // Kvinnor mot män i procent: log-komponenten (män mot kvinnor) byter tecken och räknas om, (exp(−c) − 1) × 100.
    const pct = c => (Math.exp(-c) - 1) * 100;

    return {
        modell: m,
        rawGapPct: pct(rawGapLog),
        explainedPct: pct(qSum),
        unexplainedPct: pct(uSum + iSum),
        andelForklarad: Math.abs(rawGapLog) < 1e-9 ? null : qSum / rawGapLog * 100,
        andelOforklarad: Math.abs(rawGapLog) < 1e-9 ? null : (uSum + iSum) / rawGapLog * 100,
        components,
        componentsPct: Object.fromEntries(Object.entries(components).map(([k, c]) => [k, { q: pct(c.q), u: pct(c.u), i: pct(c.i) }])),
        // BAS-fälten när BAS-indikatorer används, gruppfälten när yrkesgrupp inom BAS används (null annars).
        basRef: m.bas && !m.yrkesgrupp ? gruppRef : null, basIndikatorer: m.bas && !m.yrkesgrupp ? indikatorer : [],
        gruppRef: m.yrkesgrupp ? gruppRef : null, gruppIndikatorer: m.yrkesgrupp ? indikatorer : [],
        n: raw.length, nKv: kv.length, nMa: ma.length,
        // Råa log-värden för exakt summa-verifiering i tester
        _raw: { rawGapLog, q: qSum, u: uSum, i: iSum }
    };
}

/**
 * Kvantilregressionens design (ADR-63): samma variabler som huvudregressionen enligt förklaringsmodellen, utan
 * yrkesgrupp inom BAS — intercept, kön, [ålder centrerad på radmedel], [en indikator per BAS-intervall utom det
 * första, som är referens]. Matrisen byggs med samma hjälpare som stegen i den sekventiella dekomponeringen
 * (_sekvensRigg). Raderna filtreras här som i huvudregressionen (lön > 0, kvinna eller man, ålder > 0 när lönefilen
 * har ålder, också när ålder inte är med i modellen), så att punktskattningen och bootstrappen i appen räknar på
 * exakt samma matris.
 * @param {any[]} allaRader - råradernas poster.
 * @param {any} [modell] - förklaringsmodellen (normaliseras; yrkesgrupp ingår aldrig).
 * @param {{ageMean?:number, basList?:string[]}} [opts] ageMean/basList ges utifrån eller räknas ur raderna
 *   (basList sorterad, referens = första).
 * @returns {{rader:any[], X:number[][], y:number[], kolumner:string[], ageMean:number, basList:string[],
 *   modell:{bas:boolean, alder:boolean}}}
 */
export function kvantilDesign(allaRader, modell = FORKLARINGSMODELL_STANDARD, { ageMean, basList } = {}) {
    // Utan ålder i lönefilen (ADR-64) räknas modellen utan ålder, som i huvudregressionen.
    // Raderna är huvudregressionens (_modellRad): ålder > 0 när lönefilen har ålder, också när ålder är bortvald.
    const harAlder = harAlderIRader(allaRader);
    const m = normaliseraForklaringsmodell(modell, { harAlder }).modell;
    const rader = allaRader.filter(d => _modellRad(d, harAlder));
    const bl = m.bas ? (basList || [...new Set(rader.map(d => d.bas))].sort((a, b) => String(a).localeCompare(String(b), 'sv'))) : [];
    const am = m.alder ? (ageMean != null ? ageMean : rader.reduce((s, d) => s + d.alder, 0) / (rader.length || 1)) : NaN;
    const vars = ['alder', 'bas'].filter(v => m[v]);
    const X = rader.length ? _sekvensRigg(rader, am, bl, { medAlder: m.alder }).bygg(vars) : [];
    const kolumner = ['intercept', 'kvinna', ...vars.flatMap(v => (v === 'alder' ? ['alder'] : basIndikatorer(bl).map(b => `bas:${b}`)))];
    return { rader, X, y: rader.map(d => Math.log(d.lon)), kolumner, ageMean: am, basList: bl, modell: { bas: m.bas, alder: m.alder } };
}

/**
 * Har kvantilregressionens könskoefficient (index 1) konvergerat? Kortet visar bara den, och den står ofta still medan
 * intercept och BAS-indikatorer kryper vid varvtaket; därför räknas den som konvergerad när dess egen sista ändring är
 * under toleransen. Samma regel för punktskattningen och bootstrappens dragningar.
 * @param {{konvergerat:boolean, andring:number[]}} fit kvantilregression
 */
export const konKonvergerat = fit => fit.konvergerat || fit.andring[1] < 1e-5;

/**
 * Kör kvantilregression vid τ ∈ {.10, .50, .90} på kvantilDesign (samma variabler som huvudregressionen, utan
 * yrkesgrupp; ADR-63) och returnerar löneskillnaden i procent vid varje kvantil och skillnaden P90 − P10 i
 * procentenheter (negativ: skillnaden till kvinnornas nackdel är större i toppen än i botten).
 * Används för analysen av glastak och klibbigt golv i UI:t.
 * @param {any[]} allaRader - råradernas poster; filtreras i kvantilDesign.
 * @param {{modell?:any, ageMean?:number, basList?:string[]}} [opts] modell = förklaringsmodellen.
 * @returns {null | {results:Array<{tau:number, konPct?:number, konvergerat?:boolean, error?:true}>, diffP90P10:number|null,
 *   kolumner:string[], n:number, nKv:number, nMa:number}} null om N < MODELL_MIN_N.
 */
export function kvantilregressionAllaTau(allaRader, { modell = FORKLARINGSMODELL_STANDARD, ageMean, basList } = {}) {
    const d = kvantilDesign(allaRader, modell, { ageMean, basList });
    if (d.rader.length < MODELL_MIN_N) return null; // för litet urval för stabil kvantilregression
    const results = [];
    for (const tau of [0.1, 0.5, 0.9]) {
        const fit = kvantilregression(d.X, d.y, tau);
        if (!fit) { results.push({ tau, error: true }); continue; }
        results.push({ tau, konPct: (Math.exp(fit.beta[1]) - 1) * 100, konvergerat: konKonvergerat(fit) });
    }
    const p10 = results[0], p90 = results[2];
    const diffP90P10 = p10.error || p90.error ? null : p90.konPct - p10.konPct;
    const nKv = d.rader.filter(r => arKvinna(r)).length;
    return { results, diffP90P10, kolumner: d.kolumner, n: d.rader.length, nKv, nMa: d.rader.length - nKv };
}

// ---- Huvudregressionen: den justerade löneskillnaden ----

/** Huvudregressionens fasta golv (ADR-38; regressionsmodellen.md §1 och §9): under så många rader skattas ingen modell. */
export const HUVUDREGRESSION_MIN_N = 30;
/** Huvudregressionens fasta golv (ADR-38): under så många av något kön skattas ingen modell. */
export const HUVUDREGRESSION_MIN_PER_KON = 5;

/**
 * Huvudregression för "oförklarad löneskillnad" (EU 2023/970), verktygets huvudtal.
 *
 * Modell: log(lön) ~ kön + ålder (centrerad) + BAS-intervall (indikatorvariabler), med de variabler som
 * förklaringsmodellen väljer (ADR-56). Returnerar koefficienter med HC3-robusta standardfel + p-värden, R², och
 * en steg-för-steg dekomposition (gap utan kontroll → +BAS → +ålder) som vattenfallsdiagrammet bygger på.
 * Konverterar log-koefficienten till approximativ kr-procentskillnad: gapPct = (exp(β) − 1) · 100.
 *
 * BAS kodas som en indikator per BAS-intervall utom det första (alfabetiskt lägsta) som är
 * referens: varje intervall får sin egen lönenivå, utan antagandet att varje bokstavssteg
 * är värt lika mycket. Ordningen A–Z är ändå fast (se likvardighetsmodellen.md §6) och styr
 * vilket intervall som blir referens.
 *
 * Allt kommer in som argument; funktionen läser inget tillstånd och sparar ingenting (ADR-17). Appens adapter är
 * korOLSRegression i 51-lika-arbete-regressionskort.js.
 * @param {any[]} rader lönefilens rader ({lon, kon, alder, bas, aid?, yrke?, ansvarsgrupp?}); filtreras här
 * @param {{modell?: {bas:boolean, alder:boolean, yrkesgrupp:boolean, skal:string}|null, medAlder?: boolean,
 *   kInstalld: number, golv: number}} opts
 *   modell = förklaringsmodellen (normaliseras mot raderna som i appen; standardmodellen när den saknas);
 *   medAlder = lönefilen har ålder (ADR-64; standard: någon rad har en ålder över 0); kInstalld = den inställda
 *   tröskeln, som spärren för "Endast kön" följer; golv = statGolv() i appen, golvet för regressionerna per
 *   BAS-intervall och ansvarssteget
 * @returns {{error?: string, errorCode?: string, [k: string]: any}} vid fel { error, errorCode } (ev. triedSteps, diagnostics);
 *   annars beta, se, p, R2, n, k, gapPct, decomposition m.fl. — se return-satsen.
 */
export function huvudregression(rader, { modell: modellIn = null, medAlder = harAlderIRader(rader), kInstalld, golv }) {
    // Utan ålder i lönefilen (ADR-64) används alla rader och modellen räknas utan ålder.
    const raw = rader.filter(d => d.lon > 0 && (!medAlder || d.alder > 0) && (arKvinna(d) || arMan(d)));
    if (raw.length < HUVUDREGRESSION_MIN_N) return { error: `För få observationer (n < ${HUVUDREGRESSION_MIN_N}) för meningsfull regressionsanalys.`, errorCode: 'low_n' };

    const kvN = raw.filter(d => arKvinna(d)).length;
    const maN = raw.filter(d => arMan(d)).length;
    if (kvN < HUVUDREGRESSION_MIN_PER_KON || maN < HUVUDREGRESSION_MIN_PER_KON)
        return { error: `Otillräcklig könsbalans i urvalet: ${kvinnorOchMan(kvN, maN)}. Minst ${HUVUDREGRESSION_MIN_PER_KON} av varje kön krävs.`, errorCode: 'imbalance' };

    const basList = [...new Set(raw.map(d => d.bas))].sort((a, b) => String(a).localeCompare(String(b), 'sv'));
    // Indikatorvariabler: en kolumn per BAS-intervall utom det första, som är referens.
    const basRef0 = basList[0];
    const basInd = basIndikatorer(basList);

    const ageMean = medAlder ? raw.reduce((s,d) => s + d.alder, 0) / raw.length : 0;

    const y    = raw.map(d => Math.log(d.lon));
    const isKv = raw.map(d => arKvinna(d) ? 1 : 0);
    const ageC = raw.map(d => d.alder - ageMean);
    const basD = raw.map(d => basInd.map(b => (d.bas === b ? 1 : 0)));

    // Förklaringsmodellen (ADR-56): vilka variabler som räknas bort. "Endast kön" är det ojusterade gapet, som inte får
    // lämna verktyget när ett kön ligger under den inställda tröskeln (ADR-12); huvudtalet ska vara detsamma på skärmen
    // och i exporten, så spärren följer den inställda tröskeln oavsett läge. Då gäller standardmodellen
    // och panelen säger varför. Modellen normaliseras som appens forklaringsmodell(): yrkesgrupp bara när raderna har
    // AID eller yrke, ålder bara när lönefilen har ålder.
    /** @type {any} */
    let modell = normaliseraForklaringsmodell(modellIn, { harYrke: rader.some(d => d.aid || d.yrke), harAlder: medAlder }).modell;
    /** @type {string|null} */ let modellVarning = null;
    if (!modell.bas && !modell.alder && !(kvN >= kInstalld && maN >= kInstalld)) {
        modell = { ...modell, bas: true, alder: medAlder };
        modellVarning = `Endast kön kan inte väljas: ett kön har färre än ${kInstalld} ${personOrd(kInstalld)} i modellen (minsta gruppstorlek), så den ojusterade skillnaden får inte vara huvudtalet. Modellen är kön + ${T.niva.en}${medAlder ? ' + ålder' : ''}.`;
    }

    // Kolumnordningen är fast: [1, kön, (ålder), (BAS-indikatorer)], så att index 2 är ålder när den är vald.
    const buildX = (incAge, incBas) => raw.map((d,i) => {
        const r = [1, isKv[i]];
        if (incAge) r.push(ageC[i]);
        if (incBas) r.push(...basD[i]);
        return r;
    });
    const beskriv = m => modellBeskrivning(m);
    // Reservstegen tar bort variabler i ordningen yrkesgrupp, BAS; inget bortvalt läggs tillbaka. 'full' = den valda modellen.
    /** @type {any[]} */
    const ladder = [];
    if (modell.yrkesgrupp) ladder.push({ name: 'full', desc: beskriv(modell), yrke: true });
    const utanYrke = { ...modell, yrkesgrupp: false };
    ladder.push({ name: modell.yrkesgrupp ? 'utanYrke' : 'full', desc: beskriv(utanYrke), X: buildX(utanYrke.alder, utanYrke.bas) });
    if (modell.bas) { const m2 = { ...utanYrke, bas: false }; ladder.push({ name: 'minimal', desc: beskriv(m2), X: buildX(m2.alder, false) }); }

    /** @type {any[]} */
    const triedSteps = [];
    /** @type {any} */
    let chosen = null;
    for (const step of ladder) {
        if (step.yrke) {
            const fit = _regInomYrkesgrupp(raw, y, isKv, ageC, modell.alder);
            if (!fit) { triedSteps.push({ name: step.name, desc: step.desc, status: 'singular', k: null }); continue; }
            triedSteps.push({ name: step.name, desc: step.desc, status: 'ok', k: fit.k });
            chosen = { ...fit, modelName: step.name, modelDesc: step.desc };
            break;
        }
        if (raw.length < step.X[0].length + OVER_KOEFFICIENTER) {
            triedSteps.push({ name: step.name, desc: step.desc, status: 'too_few', k: step.X[0].length });
            continue;
        }
        const fit = anpassaOLS(step.X, y);
        if (!fit) {
            triedSteps.push({ name: step.name, desc: step.desc, status: 'singular', k: step.X[0].length });
            continue;
        }
        triedSteps.push({ name: step.name, desc: step.desc, status: 'ok', k: step.X[0].length });
        chosen = { ...fit, modelName: step.name, modelDesc: step.desc };
        break;
    }

    if (!chosen)
        return {
            error: 'Modellen kunde inte estimeras.',
            errorCode: 'all_failed',
            triedSteps,
            diagnostics: kollinearitetsdiagnos(raw, basList)
        };
    // Utan spridning i residualen finns ingen osäkerhet att redovisa: standardfel och p-värde vore flyttalsbrus.
    if (chosen.utanSpridning)
        return { error: 'Ingen lönespridning att skatta: lönen bestäms helt av modellens variabler (till exempel samma lön för alla), så det finns ingen osäkerhet att redovisa.', errorCode: 'ingen_spridning', triedSteps };
    // Den modell som faktiskt skattades (reservsteget kan ha tagit bort variabler).
    const skattad = chosen.modelName === 'full' ? modell : chosen.modelName === 'utanYrke' ? utanYrke : { ...utanYrke, bas: false };

    // Kön-koefficient (index 1) – HC3 robusta standardfel
    const betaKon  = chosen.beta[1];
    const seKonR   = Math.sqrt(Math.max(0, chosen.vcovHC3[1][1]));
    const seKonC   = Math.sqrt(Math.max(0, chosen.vcovClassic[1][1]));
    const tStat    = seKonR > 0 ? betaKon / seKonR : NaN;
    const pValue   = pVardeTvasidigt(tStat, chosen.n, chosen.k);
    const pct      = (Math.exp(betaKon) - 1) * 100;
    // Halvbredden för 95 % KI: t-fördelningens kvantil vid df = n − k (ADR-105)
    const tq       = tKvantil(0.975, chosen.n - chosen.k);
    const pctLow   = (Math.exp(betaKon - tq*seKonR) - 1) * 100;
    const pctHigh  = (Math.exp(betaKon + tq*seKonR) - 1) * 100;
    const pctLowC  = (Math.exp(betaKon - tq*seKonC) - 1) * 100;
    const pctHighC = (Math.exp(betaKon + tq*seKonC) - 1) * 100;

    // Ålders-koefficient (index 2): % per år. null när ålder inte är med i modellen.
    /** @type {number|null} */ let ageEffect = null;
    /** @type {number|null} */ let ageP = null;
    if (skattad.alder) {
        const betaAge   = chosen.beta[2];
        const seAge     = Math.sqrt(Math.max(0, chosen.vcovHC3[2][2]));
        ageEffect = (Math.exp(betaAge) - 1) * 100;
        ageP      = pVardeTvasidigt(seAge > 0 ? betaAge / seAge : NaN, chosen.n, chosen.k);
    }

    // BAS-koefficienter: lönenivå per BAS-intervall i procent mot referensintervallet, när BAS-indikatorerna är med
    // (null i reservmodellen och när yrkesgrupp inom BAS är vald, där BAS ingår i gruppnivåerna).
    /** @type {Array<{bas:string, pct:number, low:number, high:number, p:number}>|null} */
    let basEffekter = null;
    if (skattad.bas && !skattad.yrkesgrupp) {
        const forsta = skattad.alder ? 3 : 2;
        basEffekter = basInd.map((b, j) => {
            const idx = forsta + j;
            const beta = chosen.beta[idx];
            const se   = Math.sqrt(Math.max(0, chosen.vcovHC3[idx][idx]));
            return {
                bas: b,
                pct: (Math.exp(beta) - 1) * 100,
                low: (Math.exp(beta - tq*se) - 1) * 100,
                high: (Math.exp(beta + tq*se) - 1) * 100,
                p: pVardeTvasidigt(se > 0 ? beta / se : NaN, chosen.n, chosen.k)
            };
        });
    }
    const basRef = skattad.bas ? basRef0 : null;
    // Antal personer per BAS-intervall i modellen: redovisningen av effekterna följer tröskeln (basEffekterForRedovisning i ktroskel.js).
    /** @type {Record<string, number>} */
    const basN = {};
    for (const d of raw) basN[d.bas] = (basN[d.bas] || 0) + 1;

    // Sekventiell dekomponering på den skattade modellen.
    // Ansvarssteget lyfts ut: det redovisas på en egen rad och påverkar inte huvudtalet.
    const allaSteg = stegvisGap(raw, ageMean, basList, { golv, modell: skattad });
    const ansvarSteg = allaSteg.find(s => s.name === '+ Ansvar') ?? null;
    // Yrkesgruppssteget (ADR-46) står sist i sequential. Är yrkesgrupp vald (ADR-56) är det huvudtalet; annars visas
    // det efter huvudtalet, och huvudtalet och den förklarade andelen räknas till och med modellens sista OLS-steg.
    const yrkesSteg = allaSteg.find(s => s.name === STEG_YRKE) ?? null;
    const sequential = allaSteg.filter(s => s.name !== '+ Ansvar');
    const seqOk = sequential.filter(s => s.status === 'ok' && (skattad.yrkesgrupp || s.name !== STEG_YRKE));
    /** @type {number|null} */ let explainedShare = null;
    if (seqOk.length >= 2) {
        const first = Number(seqOk[0].gapPct);
        const last  = Number(seqOk[seqOk.length - 1].gapPct);
        if (Math.abs(first) > 0.1) {
            explainedShare = ((first - last) / first) * 100;
        }
    }

    // Vad varje variabel tillför (ADR-56), alltid mot fullmodellen, och det som valts bort med sina tal. Yrkesgrupp
    // mäts bara när raderna har AID eller yrke.
    const tillfor = variabelTillfor(raw, ageMean, basList, { golv, harYrke: raw.some(d => d.aid || d.yrke) });
    const etikett = { bas: stor(T.niva.en), alder: 'Ålder' };
    const bortvalt = ['bas', 'alder'].filter(v => !modell[v]).map(v => {
        const rad = tillfor.rader.find(r => r.variabel === v);
        return { variabel: v, etikett: etikett[v], deltaR2pp: rad ? rad.deltaR2pp : null, gapUtan: rad ? rad.gapUtan : null, gapMed: rad ? rad.gapMed : null, skal: modell.skal };
    });

    // Per-BAS conditional gap (separata regressioner inom varje BAS)
    const perBas = gapPerBas(raw, basList, { golv });

    const fellBackFromFull = chosen.modelName !== 'full';
    const diagnostics = fellBackFromFull ? kollinearitetsdiagnos(raw, basList) : [];

    // Rått gap (median)
    const { medKv: medianKv, medMa: medianMa, gapPct: rawGapPct } = konsMedianer(raw);

    return {
        modelName: chosen.modelName,
        modelDesc: chosen.modelDesc,
        modell: skattad,                      // den skattade förklaringsmodellen (ADR-56)
        modellVald: modell,                   // den valda (skiljer sig från modell bara i reservsteget)
        modellVarning,
        fras: modellFras(skattad),            // "ålder och BAS-intervall" m.fl.; tom för endast kön
        tillfor,
        bortvalt,
        fellBackFromFull,
        triedSteps,
        diagnostics,
        n: chosen.n, k: chosen.k, ageMean,
        hHoga: chosen.hHoga ?? 0,             // observationer med hävstång > 0,99 (teknisk specifikation)
        konPct: pct, konPctLow: pctLow, konPctHigh: pctHigh,
        // Samma skattning som kvinnors lön i % av mäns (log-modellen: exp(β) × 100 = 100 + konPct), måttet i
        // flikarnas nyckeltalsrader.
        konKvot: 100 + pct,
        konPctLowClassical: pctLowC, konPctHighClassical: pctHighC,
        seKonR, seKonC,
        tStat, pValue, tKvantil: tq,          // halvbredden för 95 % KI i enheter av SE
        ageEffect, ageP,
        basEffekter,                          // per BAS-intervall utom referensen: nivå mot referensen (null vid reservmodell)
        basRef,                               // referensintervallet (alfabetiskt första)
        basN,                                 // antal personer per BAS-intervall i modellen
        basList,                              // alfabetiskt sorterad lista, för referens i UI
        R2: chosen.R2, adjR2: chosen.adjR2,
        rawGapPct,
        medianKv, medianMa,                   // underlag för kronor-omräkningen i UI
        sequential,
        ansvarSteg,
        yrkesSteg,
        explainedShare,
        perBas,
        nBas: basList.length,
        nKvAnalysed: kvN, nMaAnalysed: maN
    };
}

/**
 * Huvudregressionen med yrkesgrupp inom BAS (ADR-56): fasta effekter för AID×BAS med inomtransformation (ADR-46),
 * som steget + Yrkesgrupp, men här behövs också standardfel. Skattningen görs på de transformerade variablerna
 * [kön, (ålder)]; koefficienterna är desamma som med en indikator per grupp (Frisch–Waugh–Lovell). Standardfelen är
 * den fulla designens (ADR-77): HC3 räknas med hävstången h_i + 1/n_g, den fulla designens, och skalas inte; den
 * klassiska kovariansen skalas med (n − p) / (n − p − G) för gruppnivåernas frihetsgrader. k räknas med gruppnivåerna,
 * så att t-kvantilen och p-värdet använder rätt df. Resultatet får samma form som anpassaOLS med intercept (index 0 är en
 * tom konstant), så att resten av huvudregression läser kön på index 1 och ålder på index 2.
 * hHoga räknas på samma fulla hävstång: en ensam person i en grupp har h = 1.
 * @param {any[]} raw @param {number[]} y @param {number[]} isKv @param {number[]} ageC @param {boolean} medAlder
 * @returns {null | {beta:number[], vcovHC3:number[][], vcovClassic:number[][], R2:number, adjR2:number, n:number, k:number, rss:number, hHoga:number, utanSpridning:boolean}}
 */
function _regInomYrkesgrupp(raw, y, isKv, ageC, medAlder) {
    const kol = raw.map((_, i) => (medAlder ? [isKv[i], ageC[i]] : [isKv[i]]));
    const inom = inomYrkesgrupp(raw, y, kol);
    if (!inom.ok) return null;
    const fit = anpassaOLS(inom.X, inom.yW, inom.hGrupp);
    if (!fit) return null;
    const n = raw.length, p = kol[0].length, k = inom.k;
    if (n - k <= 0) return null;
    const skala = (n - p) / (n - k);
    const vidga = (V, s) => { const ut = [[0, ...V[0].map(() => 0)]]; for (const rad of V) ut.push([0, ...rad.map(v => v * s)]); return ut; };
    const R2 = inom.R2Total(fit.rss);
    return { beta: [0, ...fit.beta], vcovHC3: vidga(fit.vcovHC3, 1), vcovClassic: vidga(fit.vcovClassic, skala), R2,
        adjR2: 1 - (1 - R2) * (n - 1) / (n - k), n, k, rss: fit.rss, hHoga: fit.hHoga, utanSpridning: fit.utanSpridning };
}
