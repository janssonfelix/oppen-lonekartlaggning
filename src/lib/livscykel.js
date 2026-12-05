// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Livscykelanalys (sekundär regression, ren modell)
 *
 *   log(lön) ~ kön + ålder + ålder² + kön×ålder + kön×ålder² + C(BAS)
 *
 * Designmatrisen, OLS-skattningen med HC3-robusta standardfel, testen på kön-
 * relaterade koefficienter, prediktionerna med 95 % KI, gapet per ålder och AIC.
 * Prediktionerna räknas bara för de hela åldrar mellan 25 och 65 år där underlaget har personer (per kön för
 * kurvorna, de åldrar båda könen spänner över för gapet): kvadraten i ålder gör att en kurva utanför underlaget kan
 * ge vilka tal som helst. Modellen tar raderna och golvet som parametrar och läser inget globalt
 * tillstånd. Det analysen visar räknas i vymodellen (src/lib/vymodell-livscykel.js); orden och ritningen ligger i appen.
 *
 * Appen importerar modellen (ADR-98); korLivscykelregression() i
 * src/app/52-livscykel.js är den tunna adaptern som läser hamtaData() och statGolv().
 */

import { kvinnorOchMan } from './namn.js';
import { anpassaOLS, invertera, pVardeTvasidigt, tKvantil } from './stat.js';
import { statusNiva } from './status.js';
import { STANDARDTERMER as T } from './termer.js';
import { arKvinna, arMan } from './kon.js';

/**
 * Trappans nivå för skillnaden vid en ålder (ADR-59, ADR-71): avståndet från lika lön är |gapPct|, och skillnaden är
 * säkerställd när modellens 95 %-intervall för den utesluter 0. Ett intervall som saknas eller inte är ändligt går
 * ej att bedöma.
 * @param {{gapPct:number, gapLoPct:number, gapHiPct:number}|null|undefined} g  en rad ur gapPerAge
 * @returns {'granska'|'folj'|'balanserat'|'ejbedomd'}
 */
export function livscykelNiva(g) {
    if (!g || !isFinite(g.gapPct) || !isFinite(g.gapLoPct) || !isFinite(g.gapHiPct)) return 'ejbedomd';
    return statusNiva(Math.abs(g.gapPct), g.gapLoPct > 0 || g.gapHiPct < 0);
}

/** Gränsen för samspelet mellan kön och ålder (ADR-71): säkerställt när ett p-värde är under 0,10, inte vid exakt 0,10. */
export const SAMSPEL_GRANS = 0.10;

/**
 * Är samspelet mellan kön och ålder säkerställt? Ja när något av p-värdena (kön×ålder, kön×ålder²) är under
 * SAMSPEL_GRANS. Den enda gränsen för nyckeltalet *Förändring* (mellan spannets ändar), rutan *Är förändringen säkerställd?*,
 * Att utforska och tolkningstexten. Ett p-värde som inte är ett tal säkerställer inget.
 * @param {...number} pVarden
 * @returns {boolean}
 */
export function samspelSakerstallt(...pVarden) {
    return pVarden.some(p => typeof p === 'number' && p < SAMSPEL_GRANS);
}

/**
 * @param {Array<{lon:number, alder:number, kon:string, bas:string}>} rader
 * @param {{fixBas?:string|null, golv:number}} opt
 *        fixBas: BAS-intervall att fixera vid i prediktionerna (default = mest folkrika).
 *        golv: minsta antal personer per kön (statGolv() i appen).
 * @returns {Object} { error, errorCode } (errorCode no_age när ingen rad har ålder, ADR-64) eller resultat med koefficienter, prediktioner och gap per ålder.
 */
export function livscykelRegression(rader, { fixBas, golv }) {
    // Ålderskolumnen är valfri (ADR-64): utan ålder finns ingen livscykel att skatta.
    if ((rader || []).length && !(rader || []).some(d => d && d.alder > 0))
        return { error: 'Lönefilen saknar ålder, så löneskillnaden över karriären kan inte skattas.', errorCode: 'no_age' };
    const raw = (rader || []).filter(d => d.lon > 0 && d.alder > 0 && (arKvinna(d) || arMan(d)));
    if (raw.length < 50) return { error: 'För få observationer (n < 50) för meningsfull livscykelanalys.', errorCode: 'low_n' };

    const kvN = raw.filter(d => arKvinna(d)).length;
    const maN = raw.filter(d => arMan(d)).length;
    // De hela åldrarna 25–65 som ligger inom ett köns lägsta och högsta ålder: där finns underlag för kurvan.
    const aldrar = (rad) => {
        const fran = Math.max(25, Math.ceil(rad.reduce((m, d) => Math.min(m, d.alder), Infinity)));
        const till = Math.min(65, Math.floor(rad.reduce((m, d) => Math.max(m, d.alder), -Infinity)));
        return Array.from({ length: Math.max(0, till - fran + 1) }, (_, i) => fran + i);
    };
    if (kvN < golv || maN < golv) return { error: `Otillräcklig könsbalans (${kvinnorOchMan(kvN, maN)}). Minst ${golv} av varje krävs för interaktions-modell.`, errorCode: 'imbalance' };

    const basList = [...new Set(raw.map(d => d.bas))].sort();
    if (basList.length < 2) return { error: `Minst 2 ${T.niva.fl} krävs för kategorisk kodning.`, errorCode: 'single_bas' };

    // Välj default fixBas = mest folkrika BAS i organisationen om inte angivet
    if (!fixBas || !basList.includes(fixBas)) {
        const counts = {};
        raw.forEach(d => { counts[d.bas] = (counts[d.bas] || 0) + 1; });
        fixBas = basList.reduce((a, b) => (counts[b] || 0) > (counts[a] || 0) ? b : a, basList[0]);
    }

    // Centrera ålder för numerisk stabilitet (annars korrelerar ålder och ålder²)
    const ageMean = raw.reduce((s, d) => s + d.alder, 0) / raw.length;
    const ageVals = raw.map(d => d.alder - ageMean);

    // Designmatris kolumner:
    //   [0] intercept
    //   [1] isKvinna  (1 = kvinna, 0 = man)
    //   [2] age_c     (centrerad ålder)
    //   [3] age_c²
    //   [4] isKvinna × age_c   (interaktion)
    //   [5] isKvinna × age_c²  (interaktion)
    //   [6..k] BAS-dummies (k-1 st, första BAS = referens)
    const refBas = basList[0];
    const dummyBas = basList.slice(1);

    const X = [];
    const y = [];
    raw.forEach((d, i) => {
        const isKv = arKvinna(d) ? 1 : 0;
        const ac  = ageVals[i];
        const ac2 = ac * ac;
        const row = [1, isKv, ac, ac2, isKv * ac, isKv * ac2];
        dummyBas.forEach(b => row.push(d.bas === b ? 1 : 0));
        X.push(row);
        y.push(Math.log(d.lon));
    });

    const fit = anpassaOLS(X, y);
    if (!fit) return { error: 'Modellen kunde inte estimeras — möjlig multikollinearitet bland BAS-dummies.', errorCode: 'singular' };
    if (fit.utanSpridning) return { error: `Lönen bestäms helt av kön, ålder och ${T.niva.en} i underlaget (till exempel samma lön för alla), så det finns ingen osäkerhet att skatta.`, errorCode: 'ingen_spridning' };

    // Adj-R² och AIC för modelljämförelse
    const n = fit.n;
    const k = fit.k;
    const adjR2 = fit.adjR2;
    // AIC ≈ n*ln(RSS/n) + 2k (additiv konstant utelämnad — vi använder bara för relativ jämförelse)
    const aic = n * Math.log(fit.rss / n) + 2 * k;

    // Tester på kön-relaterade koefficienter (huvudeffekt + interaktioner)
    const Z = tKvantil(0.975, fit.n - fit.k);   // t-kvantil för 95 % KI (ADR-105)
    const idxKv      = 1;
    const idxKvAge   = 4;
    const idxKvAge2  = 5;
    const kvCoef     = fit.beta[idxKv];
    const kvSE       = Math.sqrt(fit.vcovHC3[idxKv][idxKv]);
    const kvT        = kvSE > 0 ? kvCoef / kvSE : 0;
    const kvPValue   = pVardeTvasidigt(kvT, fit.n, fit.k);
    const kvAgeSE    = Math.sqrt(fit.vcovHC3[idxKvAge][idxKvAge]);
    const kvAgeT     = kvAgeSE > 0 ? fit.beta[idxKvAge] / kvAgeSE : 0;
    const kvAgePVal  = pVardeTvasidigt(kvAgeT, fit.n, fit.k);
    const kvAge2SE   = Math.sqrt(fit.vcovHC3[idxKvAge2][idxKvAge2]);
    const kvAge2T    = kvAge2SE > 0 ? fit.beta[idxKvAge2] / kvAge2SE : 0;
    const kvAge2PVal = pVardeTvasidigt(kvAge2T, fit.n, fit.k);

    // Gemensamt robust Wald-test för samspelet kön × ålder (kön×ålder och kön×ålder²)
    const vcovSamspel = [
        [fit.vcovHC3[idxKvAge][idxKvAge], fit.vcovHC3[idxKvAge][idxKvAge2]],
        [fit.vcovHC3[idxKvAge2][idxKvAge], fit.vcovHC3[idxKvAge2][idxKvAge2]]
    ];
    const invSamspel = invertera(vcovSamspel);
    let samspelPVal;
    if (invSamspel) {
        const t0 = fit.beta[idxKvAge], t1 = fit.beta[idxKvAge2];
        const W = Math.max(0, t0 * (invSamspel[0][0] * t0 + invSamspel[0][1] * t1) + t1 * (invSamspel[1][0] * t0 + invSamspel[1][1] * t1));
        const df = n - k;
        samspelPVal = df > 1e6 ? Math.exp(-W / 2) : Math.pow(df / (df + W), df / 2);
    } else {
        samspelPVal = Math.min(kvAgePVal, kvAge2PVal);
    }

    // Prediktioner vid fixerad BAS, för varje kön över det egna könets åldrar
    // SE för prediktion: x' · vcovHC3 · x  → 95 % KI = exp(logLon ± Z · SE)
    const aldrarKv = aldrar(raw.filter(d => arKvinna(d))), aldrarMa = aldrar(raw.filter(d => arMan(d)));
    // Gapet jämför kvinnor och män vid samma ålder: bara åldrar där båda könen finns.
    const ages = aldrarKv.filter(a => aldrarMa.includes(a));
    if (!ages.length) return { error: 'Kvinnor och män i underlaget har ingen ålder gemensam mellan 25 och 65 år, så lönen vid samma ålder kan inte jämföras.', errorCode: 'inget_gemensamt_spann' };

    const predict = (isKv) => (isKv ? aldrarKv : aldrarMa).map(a => {
        const ac = a - ageMean;
        const ac2 = ac * ac;
        const xRow = [1, isKv, ac, ac2, isKv * ac, isKv * ac2];
        dummyBas.forEach(b => xRow.push(b === fixBas ? 1 : 0));

        // log-skala punktprediktion
        let logLon = 0;
        for (let i = 0; i < xRow.length; i++) logLon += xRow[i] * fit.beta[i];

        // Variance: x' · V · x
        let variance = 0;
        for (let i = 0; i < xRow.length; i++) {
            let inner = 0;
            for (let j = 0; j < xRow.length; j++) inner += fit.vcovHC3[i][j] * xRow[j];
            variance += xRow[i] * inner;
        }
        const se = Math.sqrt(Math.max(0, variance));

        return {
            age: a,
            lon: Math.exp(logLon),
            lo:  Math.exp(logLon - Z * se),
            hi:  Math.exp(logLon + Z * se)
        };
    });

    const predKvinna = predict(1);
    const predMan    = predict(0);

    // Nivåfaktor per BAS ur modellens egna koefficienter: exp(β_BAS − β_visat), med referensintervallets β = 0.
    // Multiplicerat med kurvan för det visade intervallet ger den modellens lönenivå i varje annat intervall.
    const idxBas = b => 6 + dummyBas.indexOf(b);
    const betaBas = b => (b === refBas ? 0 : fit.beta[idxBas(b)]);
    const basFaktor = Object.fromEntries(basList.map(b => [b, Math.exp(betaBas(b) - betaBas(fixBas))]));

    // Gap per ålder, kvinnor mot män som i huvudmodellen: log(kvinna) − log(man) = β_kv + β_kv×age·ac + β_kv×age²·ac²
    // (negativt när kvinnor ligger lägre).
    // Procentskillnad: (exp(logGap) - 1) × 100
    const gapPerAge = ages.map(a => {
        const ac = a - ageMean;
        const ac2 = ac * ac;
        const logGap = fit.beta[idxKv] + fit.beta[idxKvAge] * ac + fit.beta[idxKvAge2] * ac2;
        // SE av logGap-uttrycket (linjär kombination av tre koefficienter)
        // Var(c1·β1 + c2·β2 + c3·β3) = c'·V·c där c = [1, ac, ac²] över relevanta dimensioner
        const c = [1, ac, ac2];
        const idxs = [idxKv, idxKvAge, idxKvAge2];
        let v = 0;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
            v += c[i] * c[j] * fit.vcovHC3[idxs[i]][idxs[j]];
        }
        const se = Math.sqrt(Math.max(0, v));
        const gapPct = (Math.exp(logGap) - 1) * 100;
        const gapLoPct = (Math.exp(logGap - Z * se) - 1) * 100;
        const gapHiPct = (Math.exp(logGap + Z * se) - 1) * 100;
        return { age: a, gapPct, gapLoPct, gapHiPct };
    });

    // Tolkning: nyckeltal för gapet vid spannets lägsta och högsta ålder (alderFran, alderTill) och förändringen
    // däremellan (kvinnor mot män: en negativ förändring betyder att kvinnorna halkar efter med åldern)
    const gapFran = gapPerAge[0].gapPct;
    const gapTill = gapPerAge[gapPerAge.length - 1].gapPct;
    const gapDelta = gapTill - gapFran;
    // Nyckeltalens status följer trappan, inte storleken ensam.
    const nivaFran = livscykelNiva(gapPerAge[0]);
    const nivaTill = livscykelNiva(gapPerAge[gapPerAge.length - 1]);

    return {
        ok: true,
        n, kvN, maN, k, R2: fit.R2, adjR2, aic,
        ageMean,
        basList, fixBas, refBas, basFaktor,
        predKvinna, predMan, gapPerAge,
        kvCoef, kvSE, kvPValue,
        kvAgeCoef: fit.beta[idxKvAge], kvAgePVal,
        kvAge2Coef: fit.beta[idxKvAge2], kvAge2PVal,
        samspelPVal,
        alderFran: ages[0], alderTill: ages[ages.length - 1],
        gapFran, gapTill, gapDelta, nivaFran, nivaTill
    };
}
