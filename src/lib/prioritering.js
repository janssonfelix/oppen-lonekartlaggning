// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Prioriteringsanalys (ren modell)
 *
 * Grupperar raderna per AID-kod × BAS (samma grupper som jämförelsen och gruppdossiern), beräknar median, könsmedianer (med k-regeln, ADR-12),
 * avvikelse mot en referens, åtgärdskostnad (inkl. PO-påslag och beräkningsperiod, formeln i kostnad.js),
 * status mot trösklar, snabbvinst, bristyrke och det sammanvägda prioriteringsindexet.
 *
 * Modellen tar allt den behöver som parametrar och läser inget globalt tillstånd.
 * Referensen kommer utifrån som funktionen referensFor(aid, bas), så samma modell
 * används för både ställningstagandet och jämförelsestatistiken.
 *
 * Appen importerar modellen (ADR-98); raknaPrioritering() i
 * src/app/55-prioritering.js är den tunna adaptern som läser state.
 *
 * Bygger på: verktygets egen modell, docs/utveckling/prioriteringsmodellen.md.
 * Beräkningarna står i spårbarhetsmatrisen, docs/utveckling/sparbarhet.md (B7.10–B7.12).
 */
import { median, kvantil, avrundaSymmetriskt } from './stat.js';
import { aidAvYrke, namnrader } from './aid.js';
import { kostnadsfaktor, kostnadPerAr } from './kostnad.js';
import { arKvinna, arMan } from './kon.js';
import { svPoPct } from './talformat.js';
import { konsMedianer } from './struktur.js';

// Prioriteringsmodellens tal. Alla är verktygets egna val, inte hämtade från någon extern källa.
// Bevisrutan i appen hämtar dem genom prioKonstanter(), så förklaringarna och poängen visar samma tal.
/** Standardvärdena för statusarnas trösklar (ändras i Inställningar). */
export const PRIO_CONFIG_DEFAULTS = Object.freeze({
    atgardThreshold:    -5,   // %, gränsvärde för Åtgärd/AKUT
    akutMinN:           10,   // minst antal personer för att klassas som AKUT
    bevakaThreshold:    -2,   // %, gränsvärde för Bevaka
    analyseraThreshold:  5    // %, gränsvärde för Analysera
});
/** Standardvärdena för indexets vikter (ändras i Inställningar). */
export const PRIO_WEIGHTS_DEFAULTS = Object.freeze({
    avvikelse:    50,   // viktning av avvikelsens storlek
    volym:        30,   // viktning av gruppens volym
    jamstalldhet: 20    // viktning av jämställdhet (lönegap kön)
});
/** Avvikelsen i procent som ger full avvikelsepoäng (sev): över detta tas poängen upp till 100. */
export const AVVIKELSE_TAK = 30;
/** Antalet personer i gruppen som ger full volympoäng (vol). */
export const VOLYM_TAK = 50;
/** Löneskillnaden mellan kvinnor och män i procent som ger full poäng för skillnaden (gap). */
export const GAP_TAK = 15;
/** Riktningsvikten för en grupp under referensen (full vikt). */
export const RIKTNING_UNDER = 1.0;
/** Riktningsvikten för en grupp över referensen (halv vikt). */
export const RIKTNING_OVER = 0.5;
/** Bonusmultiplikatorn för en grupp som markerats som bristyrke. */
export const BRIST_MULTIPLIKATOR = 1.2;
/** Snabb vinst: kostnaden per person och månad ska vara under detta belopp i kronor. */
export const SNABB_VINST_KR = 1500;
/** Snabb vinst: avvikelsen från referensen ska vara större än detta i procent. */
export const SNABB_VINST_AVVIKELSE = 3;
/** Snabb vinst: gruppen ska ha minst detta antal personer (en nedre gräns, ingen övre). */
export const SNABB_VINST_MIN_N = 5;

/** Konstanterna ovan i ett objekt, för appen. */
export function prioKonstanter() {
    return Object.freeze({ AVVIKELSE_TAK, VOLYM_TAK, GAP_TAK, RIKTNING_UNDER, RIKTNING_OVER, BRIST_MULTIPLIKATOR,
        SNABB_VINST_KR, SNABB_VINST_AVVIKELSE, SNABB_VINST_MIN_N });
}

/**
 * Räkneexemplet om könsskillnaden i en grupp: vad skillnaden i medianlön motsvarar per år
 * för gruppens kvinnor, eller null när kvinnornas median inte ligger minst 100 kr lägre (skillnaden avrundas till
 * hundratal, som i diagrammens verktygstips) eller en median saknas. Anroparen skickar bara medianer som får
 * redovisas (båda könen når tröskeln).
 * @param {{medKv: number, medMa: number, nKv: number}} g
 * @param {{months?: number, poPct?: number}|null|undefined} kostnadsval
 * @param {(v: number) => string} kr  beloppsformat
 * @returns {string|null}
 */
export function arsbeloppMening(g, kostnadsval, kr) {
    if (!g || !(g.medKv > 0) || !(g.medMa > 0) || !(g.nKv > 0)) return null;
    const diff = avrundaSymmetriskt((g.medMa - g.medKv) / 100) * 100;   // som kronorSkillnad i src/lib/figur.js
    if (diff < 100) return null;
    const { months, poPct: po } = kostnadsfaktor(kostnadsval);
    const belopp = Math.round(kostnadPerAr(diff, g.nKv, kostnadsval) / 1000) * 1000;
    const period = months === 12 ? 'per år (12 månader, ' : `för ${months} ${months === 1 ? 'månad' : 'månader'} (`;   // beloppet gäller perioden
    return `Räkneexempel: kvinnornas medianlön ligger ${kr(diff)} per månad under männens. För gruppens ${g.nKv === 1 ? 'enda kvinna' : `${g.nKv} kvinnor`} motsvarar `
        + `det omkring ${kr(belopp)} ${period}PO-påslag ${svPoPct(po)}). Det är ett räkneexempel, `
        + 'inte en kostnadsbedömning: om skillnaden har sakliga skäl bedömer HR.';
}

/**
 * Grunderna för motiveringsförslagen till en prioriteringspost: deterministiska regler över gruppens rader, i den
 * ordning förslagen visas. Texterna skriver appen (byggMotiveringsforslag i src/app/55-prioritering.js).
 *
 * Koderna: `underlag` (ett kön under minsta gruppstorlek), `styrka` (skillnaden under detektionströskeln och `post.n < 30`), `alder`
 * (könens medelålder skiljer minst 3 år), `kvintil` (kvinnor överrepresenterade i lägsta lönekvintilen; kräver
 * kTroskel för båda könen, ADR-12), `brist`, `snabbVinst`, `over` (mer än analyseraGrans % över referensen, samma
 * gräns som statusen Över referens) och `nara` (inom ±naraGrans % av referensen, minst akutMinN personer).
 *
 * @param {{_rows?: Array<{kon:string, lon:number, alder?:number}>, kvN:number, maN:number, n:number, diffPct:number,
 *          isBrist?:boolean, isQuickWin?:boolean}} post
 * @param {{kInstalld:number, kTroskel:number, mdePct?:number|null, naraGrans:number, analyseraGrans:number, akutMinN:number}} opt
 *        kInstalld: den inställda minsta gruppstorleken; kTroskel: den gällande tröskeln; mdePct: detektionströskeln
 *        i procent (saknas den prövas inte regeln); naraGrans: uppföljningsgränsen i procent (tecknet spelar ingen roll);
 *        analyseraGrans och akutMinN: inställningarna analyseraThreshold och akutMinN (PRIO_CONFIG_DEFAULTS)
 * @returns {Array<{kod:string, type:'warn'|'info'|'ok'|'flag'} & Object>}
 */
export function motiveringsgrunder(post, { kInstalld, kTroskel, mdePct, naraGrans, analyseraGrans, akutMinN }) {
    const out = [];
    const rows = post._rows || [];
    if (!rows.length) return out;

    // Varningen gäller skattningens säkerhet, inte läget (beslut av produktägaren 2026-10-16)
    if (post.kvN < kInstalld || post.maN < kInstalld) out.push({ kod: 'underlag', type: 'warn', kvN: post.kvN, maN: post.maN, k: kInstalld });

    if (mdePct != null && Math.abs(post.diffPct) < mdePct && post.n < 30) out.push({ kod: 'styrka', type: 'info', diffPct: post.diffPct, mdePct });

    const kvAges = rows.filter(r => arKvinna(r)).map(r => r.alder || 0).filter(a => a > 0);
    const maAges = rows.filter(r => arMan(r)).map(r => r.alder || 0).filter(a => a > 0);
    if (kvAges.length >= 3 && maAges.length >= 3) {
        const medelKv = kvAges.reduce((s, v) => s + v, 0) / kvAges.length;
        const medelMa = maAges.reduce((s, v) => s + v, 0) / maAges.length;
        if (Math.abs(medelMa - medelKv) >= 3) out.push({ kod: 'alder', type: 'info', medelKv, medelMa });
    }

    // Lönepositionsmått per kön: kräver tröskeln för båda könen (ADR-12)
    if (post.kvN >= kTroskel && post.maN >= kTroskel) {
        const q1 = kvantil(rows.map(r => r.lon), 0.2);
        const andelKv = post.kvN > 0 ? rows.filter(r => arKvinna(r) && r.lon <= q1).length / post.kvN : 0;
        const andelMa = post.maN > 0 ? rows.filter(r => arMan(r) && r.lon <= q1).length / post.maN : 0;
        if (andelKv >= 0.4 && andelKv - andelMa >= 0.2) out.push({ kod: 'kvintil', type: 'flag', andelKv, andelMa });
    }

    if (post.isBrist) out.push({ kod: 'brist', type: 'info' });
    if (post.isQuickWin) out.push({ kod: 'snabbVinst', type: 'ok', n: post.n });
    if (post.diffPct > analyseraGrans) out.push({ kod: 'over', type: 'info', diffPct: post.diffPct });

    // Ett läge mot referensen, ingen bedömning
    const nara = Math.abs(naraGrans);
    if (Math.abs(post.diffPct) < nara && post.n >= akutMinN) out.push({ kod: 'nara', type: 'ok', nara });
    return out;
}

/** Summan som vikterna delas med (minst 1): vikten för en del är dess värde delat med summan. */
export function prioViktsumma(w) { return Math.max(1, w.avvikelse + w.volym + w.jamstalldhet); }

/**
 * Prioriteringsindexet för en grupp: riktningsvikt × (avvikelse·vikt + volym·vikt + jämställdhet·vikt),
 * multiplicerat med bristmultiplikatorn. Vikterna normaliseras till summan 100 %.
 * Skala 0–100 (före bristmultiplikatorn).
 *
 * Delpoängen (sev, vol, gap) och multiplikatorerna står på varje post som prioriteringen returnerar.
 *
 * @param {{sevScore:number, volScore:number, gapScore:number, riktningsvikt:number,
 *          bristMultiplier:number, vikter:{avvikelse:number, volym:number, jamstalldhet:number}}} delar
 * @returns {number}
 */
export function prioIndex(delar) {
    const { sevScore, volScore, gapScore, riktningsvikt, bristMultiplier, vikter: w } = delar;
    const wTotal = prioViktsumma(w);
    return bristMultiplier * riktningsvikt * (
        sevScore * (w.avvikelse    / wTotal) +
        volScore * (w.volym        / wTotal) +
        gapScore * (w.jamstalldhet / wTotal)
    );
}

/**
 * Bygger prioriteringslistan (sorterad på priorityIndex, störst först).
 *
 * @param {Array<{yrke:string, bas:string, kon:string, lon:number}>} rader
 * @param {Object} opt
 * @param {(aid:string, bas:string) => ({median:number, kalla:string}|null)} opt.referensFor
 *        Referensmedian för gruppen, eller null om gruppen saknar referens.
 * @param {number} opt.kTroskel - minsta antal personer per grupp och per kön (ADR-12)
 * @param {{atgardThreshold:number, akutMinN:number, bevakaThreshold:number, analyseraThreshold:number}} opt.prioConfig
 * @param {{avvikelse:number, volym:number, jamstalldhet:number}} opt.prioWeights
 * @param {{months?:number, poPct?:number}} [opt.costSettings]
 * @param {Set<string>} [opt.bristAids] - AID-koder som markerats som bristyrke
 * @returns {Array<Object>} en post per AID-kod och BAS-intervall, störst index först (lika index: BAS, sedan AID-kod): `yrke` är gruppens namn (texten på flest av dess rader),
 *          `aid` AID-koden och `bas` BAS-intervallet
 */
export function prioritera(rader, { referensFor, kTroskel, prioConfig, prioWeights, costSettings, bristAids }) {
    const d = rader || [];
    if (!d.length) return [];

    // En grupp är AID-koden och BAS-intervallet, som i jamforelseRader (jamforelse.js) och gruppdossiern: koden ur
    // aidAvYrke (rader utan kod grupperas på hela texten), och gruppens namn är texten på flest av dess rader
    // (namnrader). Två stavningar av samma etikett ("207011 Handläggare" och "207011 Handläggare, natt") är alltså en grupp.
    const groups = {};
    const namn = namnrader(d, r => `${aidAvYrke(r.yrke)}|${r.bas}`);
    d.forEach(r => {
        const aid  = aidAvYrke(r.yrke);
        const key  = `${aid}|${r.bas}`;
        if (!groups[key]) groups[key] = { yrke: namn.get(key).yrke, aid, bas: r.bas, rows: [] };
        groups[key].rows.push(r);
    });

    const items = [];
    Object.values(groups).forEach(g => {
        // Minsta gruppstorlek (S4): kräver minst kTroskel personer per grupp
        if (g.rows.length < kTroskel) return;

        const lons     = g.rows.map(r => r.lon);
        const med      = median(lons);
        // ADR-12: könsjämförelsen kräver kTroskel personer av vartdera könet; annars bara gruppens samlade median.
        const { nKv: kvN, nMa: maN, medKv, medMa, gapPct } = konsMedianer(g.rows, { k: kTroskel });

        // Referensvärde (levereras av anroparen)
        const ref = referensFor(g.aid, g.bas);
        const refMedian = ref ? ref.median : null;
        const refSource = ref ? ref.kalla : null;
        if (refMedian == null || !(refMedian > 0)) return; // ingen referens (eller ingen median över noll) för denna grupp – hoppa över

        const diffKr  = med - refMedian;
        // För löner i hela kronor (en median kan bli en halv krona) är kronskillnaden gånger 100 exakt, så divisionen
        // är den enda avrundningen och en avvikelse som är exakt en procentsats blir exakt den: 38 000 mot 40 000 ger
        // −5, inte −5,000000000000004 som (38 000 / 40 000 − 1) × 100. Då behövs ingen tolerans mot trösklarna
        // nedan: en grupp exakt på gränsen hamnar aldrig bortom den (prövas i tests/prioritering.test.js).
        const diffPct = diffKr * 100 / refMedian;
        // Beräkningsperiod + PO-påslag (sociala avgifter + pensioner)
        // Total kostnad för att lyfta gruppen TILL referensen (endast om under), inklusive PO
        const annualGapTotal = diffKr < 0 ? kostnadPerAr(diffKr, g.rows.length, costSettings) : 0;
        // Total överlönekostnad (för "över"-grupper)
        const annualOverTotal = diffKr > 0 ? kostnadPerAr(diffKr, g.rows.length, costSettings) : 0;

        // Prioriteringsindex med konfigurerbara viktningar
        const sevScore  = Math.min(AVVIKELSE_TAK, Math.abs(diffPct)) / AVVIKELSE_TAK * 100;
        const volScore  = Math.min(VOLYM_TAK, g.rows.length) / VOLYM_TAK * 100;
        const gapScore  = gapPct !== null ? Math.min(GAP_TAK, Math.abs(gapPct)) / GAP_TAK * 100 : 0;
        const riktningsvikt = diffPct < 0 ? RIKTNING_UNDER : RIKTNING_OVER;
        // Ett bristyrke ger en bonusmultiplikator i prioriteringen
        const isBrist = bristAids && bristAids.has(g.aid);
        const bristMultiplier = isBrist ? BRIST_MULTIPLIKATOR : 1.0;
        const priorityIndex = prioIndex({
            sevScore, volScore, gapScore, riktningsvikt,
            bristMultiplier, vikter: prioWeights
        });
        // Kostnaden per person och månad: avståndet från gruppens median upp till referensen
        const costPerPerson = diffKr < 0 ? Math.abs(diffKr) : 0;
        // Snabb vinst: liten kostnad per person men en tydlig avvikelse i procent
        const isQuickWin = costPerPerson > 0 && costPerPerson < SNABB_VINST_KR && Math.abs(diffPct) > SNABB_VINST_AVVIKELSE
            && g.rows.length >= SNABB_VINST_MIN_N;

        // Status-kategori (med konfigurerbara tröskelvärden)
        const cfg = prioConfig;
        let status = 'ok';
        if (diffPct < cfg.atgardThreshold && g.rows.length >= cfg.akutMinN) status = 'akut';
        else if (diffPct < cfg.atgardThreshold)                              status = 'atgard';
        else if (diffPct < cfg.bevakaThreshold)                              status = 'bevaka';
        else if (diffPct > cfg.analyseraThreshold)                           status = 'analysera';

        items.push({
            yrke: g.yrke, aid: g.aid, bas: g.bas,
            n: g.rows.length, kvN, maN,
            median: med, refMedian, refSource,
            diffPct, diffKr, annualGapTotal, annualOverTotal,
            costPerPerson, isQuickWin, isBrist,
            gapPct, medKv, medMa,
            sevScore, volScore, gapScore, riktningsvikt, bristMultiplier,
            priorityIndex,
            status,
            // Raderna för motiveringsförslagen (motiveringsgrunder); samma minimerade objekt som i state.data.
            _rows: g.rows
        });
    });

    // Lika index sorteras på BAS och sedan AID-kod, så att ordningen inte beror på filens radordning (ADR-86).
    const jfr = (x, y) => String(x).localeCompare(String(y), 'sv', { numeric: true });
    items.sort((a, b) => b.priorityIndex - a.priorityIndex || jfr(a.bas, b.bas) || jfr(a.aid, b.aid));
    return items;
}

/**
 * Nyckeltalen över prioriteringens grupper: antalet i statusarna Börja här (akut), Under referens (atgard) och Över
 * referens (analysera), och den sammanlagda årskostnaden att lyfta grupperna till referensen.
 * @param {{status: string, annualGapTotal: number}[]} items
 */
export function prioNyckeltal(items) {
    const antal = s => items.filter(i => i.status === s).length;
    return { akut: antal('akut'), atgard: antal('atgard'), analysera: antal('analysera'), totalKostnad: items.reduce((s, i) => s + i.annualGapTotal, 0) };
}

/**
 * Kostnadskurvan: grupperna med en kostnad över 0, störst först, deras summa, den kumulativa andelen i procent för de
 * `max` första och hur många grupper som tillsammans når 50 % och 80 % (räknat bland de `max` första; når de inte
 * dit är svaret alla grupper). `ovriga` och `ovrigaSumma` är grupperna efter de `visas` första, som diagrammet inte
 * ritar.
 * @template {{annualGapTotal: number}} G
 * @param {G[]} items
 * @param {{max: number, visas: number}} gransen
 */
export function kostnadskurva(items, { max, visas }) {
    const grupper = items.filter(i => i.annualGapTotal > 0).sort((a, b) => b.annualGapTotal - a.annualGapTotal);
    const total = grupper.reduce((s, i) => s + i.annualGapTotal, 0);
    const visade = grupper.slice(0, Math.min(max, grupper.length));
    let acc = 0;
    const kumPct = visade.map(i => { acc += i.annualGapTotal; return (acc / total) * 100; });
    const nar = p => kumPct.findIndex(x => x >= p) + 1 || grupper.length;
    const ovriga = grupper.slice(visas);
    return { grupper, total, visade, kumPct, n50: nar(50), n80: nar(80), ovriga: ovriga.length, ovrigaSumma: ovriga.reduce((s, i) => s + i.annualGapTotal, 0) };
}
