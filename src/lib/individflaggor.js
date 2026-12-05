// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Personer att granska (ADR-23)
 *
 * För varje person i en grupp med samma AID och BAS (minst minGrupp personer) räknas en
 * förväntad lön från KOLLEGORNA (utan personen själv): ln(lön) = a + b·ålder när
 * kollegornas åldersspridning är minst 5 år, annars kollegornas medianlön. Personen
 * flaggas när lönen ligger minst `grans` procent under den förväntade. Utan ålder i lönefilen
 * (ADR-64) prövas alla mot kollegornas medianlön. Allt i O(n log n)
 * per grupp: summorna för regressionen och den sorterade lönelistan räknas en gång och
 * personen dras bort.
 *
 * Bygger på: ADR-23; i övrigt verktygets egen modell.
 * Beräkningarna står i spårbarhetsmatrisen, docs/utveckling/sparbarhet.md (B5.6 och B5.7).
 */

import { gruppnyckel, konAv } from './falt.js';
import { aidAvRad } from './aid.js';
import { medianUtanPositioner } from './stat.js';

// Median av en sorterad lista där ett exemplar av värdet v tas bort.
function _medianUtan(sorterad, v) {
    let lo = 0, hi = sorterad.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorterad[m] < v) lo = m + 1; else hi = m; }
    return medianUtanPositioner(sorterad, [lo]);
}

function _grupp(g, grans) {
    const n = g.length, m = n - 1;
    const medelAlder = g.reduce((s, r) => s + r.alder, 0) / n;
    const x = g.map(r => r.alder - medelAlder), y = g.map(r => Math.log(r.lon));
    let Sx = 0, Sy = 0, Sxx = 0, Sxy = 0;
    for (let i = 0; i < n; i++) { Sx += x[i]; Sy += y[i]; Sxx += x[i] * x[i]; Sxy += x[i] * y[i]; }
    const aldrar = g.map(r => r.alder).sort((a, b) => a - b);
    const loner = g.map(r => r.lon).sort((a, b) => a - b);
    const ut = [];
    for (let i = 0; i < n; i++) {
        const r = g[i];
        const lagst = r.alder === aldrar[0] ? aldrar[1] : aldrar[0];
        const hogst = r.alder === aldrar[n - 1] ? aldrar[n - 2] : aldrar[n - 1];
        const sx = Sx - x[i], sy = Sy - y[i], sxx = Sxx - x[i] * x[i], sxy = Sxy - x[i] * y[i];
        const vxx = sxx - sx * sx / m;
        let forvantad, metod;
        if (hogst - lagst >= 5 && vxx > 1e-9) {
            const b = (sxy - sx * sy / m) / vxx, a = (sy - b * sx) / m;
            forvantad = Math.exp(a + b * x[i]); metod = 'alder';
        } else {
            forvantad = _medianUtan(loner, r.lon); metod = 'median';
        }
        if (!isFinite(forvantad) || !(forvantad > 0)) continue;
        // Gånger 100 före divisionen, som i resten av paketet: en lön exakt på gränsen hamnar på rätt sida (710 mot 1 000 ger −29).
        const avvikelsePct = (r.lon - forvantad) * 100 / forvantad;
        if (avvikelsePct <= -grans) {
            ut.push({ radnr: r.radnr ?? null, kon: konAv(r), alder: r.alder, aid: gruppnyckel(r, 'aid'), bas: r.bas,
                      lon: r.lon, forvantad, avvikelsePct, kollegor: m, metod, ansvarsgrupp: r.ansvarsgrupp ?? null });
        }
    }
    return ut;
}

export function flaggaIndivider(rader, { minGrupp = 10, grans = 10 } = {}) {
    const grupper = new Map();
    // Utan ålder i lönefilen (ADR-64) prövas alla med kollegornas median: åldersspridningen är då noll.
    const harAlder = (rader || []).some(r => r && r.alder > 0);
    // Med ålder i filen prövas inte den som saknar ålder (0 = saknas), men räknas, så att panelen kan säga det.
    let utanAlder = 0;
    for (const r of rader || []) {
        if (!(r.lon > 0)) continue;
        const kon = konAv(r);
        if (kon !== 'Kvinna' && kon !== 'Man') continue;
        const bas = String(r.bas ?? '').trim();
        const aid = aidAvRad(r).trim();
        if (!bas || !aid) continue;
        if (harAlder && !(r.alder > 0)) { utanAlder++; continue; }
        // Gruppen är AID-koden i BAS-intervallet (aidAvRad), inte texten i fältet: två stavningar av samma etikett
        // är samma kollegor. Posten bär personens egen text i `aid`.
        const nyckel = `${aid}\u0000${bas}`;
        if (!grupper.has(nyckel)) grupper.set(nyckel, []);
        grupper.get(nyckel).push(r);
    }
    const provade = { kv: 0, ma: 0 };
    let ejProvade = 0;
    const flaggade = [];
    for (const g of grupper.values()) {
        if (g.length < minGrupp) { ejProvade += g.length; continue; }
        for (const r of g) konAv(r) === 'Kvinna' ? provade.kv++ : provade.ma++;
        flaggade.push(..._grupp(g, grans));
    }
    flaggade.sort((a, b) => a.avvikelsePct - b.avvikelsePct || (a.radnr ?? Infinity) - (b.radnr ?? Infinity));
    const tot = provade.kv + provade.ma;
    const kvFlagg = flaggade.filter(f => f.kon === 'Kvinna').length;
    return { provade, ejProvade, utanAlder, flaggade, andelKv: {
        provade: tot ? provade.kv / tot * 100 : null,
        flaggade: flaggade.length ? kvFlagg / flaggade.length * 100 : null,
    } };
}

/**
 * Avvikelsen från förväntad lön per BAS-intervall och kön: andelen av de prövade kvinnorna respektive männen som ligger
 * minst `grans` procent under och minst `grans` procent över den förväntade lönen (hela procent). Bara BAS-intervall där
 * både de prövade kvinnorna och de prövade männen är minst k (k-tröskeln, S4). Sorterat efter BAS-intervallet.
 * @returns {Array<{bas: any, kon: string, n: number, under: number, over: number, nUnder: number, nOver: number}>}
 */
export function avvikelsePerKonOchBas(rader, { k, minGrupp, grans }) {
    const perBas = new Map();
    // Gränsen −∞ ger avvikelsen för alla prövade, inte bara de flaggade.
    for (const f of flaggaIndivider(rader, { minGrupp, grans: -Infinity }).flaggade) {
        if (!perBas.has(f.bas)) perBas.set(f.bas, { Kvinna: [], Man: [] });
        perBas.get(f.bas)[f.kon].push(f.avvikelsePct);
    }
    const ut = [];
    for (const [bas, g] of [...perBas].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'sv', { numeric: true }))) {
        if (g.Kvinna.length < k || g.Man.length < k) continue;
        for (const [kon, namn] of [['Kvinna', 'Kvinnor'], ['Man', 'Män']]) {
            const a = g[kon], andel = n => Math.round(100 * n / a.length);
            const nUnder = a.filter(v => v <= -grans).length, nOver = a.filter(v => v >= grans).length;
            ut.push({ bas, kon: namn, n: a.length, under: andel(nUnder), over: andel(nOver), nUnder, nOver });
        }
    }
    return ut;
}
