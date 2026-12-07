// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — uppmärksamhetstrappan och direktivmarkeringen (ADR-59).
 *
 * Statusen för en skillnad mellan kvinnors och mäns lön sätts på STATISTISK SIGNAL:
 *
 *   Värt att granska  — skillnaden är säkerställd (utanför slumpens gränser, eller ett KI som utesluter lika lön)
 *                       och minst STORLEKSGRANS (3 %, verktygets egen storleksgräns).
 *   Följ upp          — minst 3 % men inte säkerställd, eller säkerställd men under 3 %.
 *   Balanserat        — under 3 % och inte säkerställd.
 *   Går ej att bedöma — något kön är under golvet (statGolv i appen) eller skillnaden kunde inte prövas.
 *
 * Direktivmarkeringen (minst DIREKTIVNIVA, 5 %) är något annat: en märkt markering på den OJUSTERADE medianskillnaden,
 * som visar var den nivå som direktivets regler om gemensam lönebedömning utgår från nås. Den är ingen bedömning och
 * står aldrig på regressionens justerade tal.
 *
 * Slumpens gränser för en grupp är trattdiagrammets: omkastning av könen inom gruppen (1 000 gånger, seedad ur
 * datat), och för en grupp över 300 personer en normalapproximation med gruppens egen spridning.
 *
 * Inga DOM-/state-beroenden.
 */
import { median, percentilintervall, Z_95, MEDIAN_SE_FAKTOR, MAD_TILL_SIGMA } from './stat.js';
import { slumpFor } from './rng.js';
import { konsMedianerUrLoner } from './struktur.js';

/** Verktygets egen storleksgräns för statusen, i procent av mäns lön. */
export const STORLEKSGRANS = 3;
/** Nivån för direktivmarkeringen på den ojusterade löneskillnaden, i procent. */
export const DIREKTIVNIVA = 5;
/** Antalet omkastningar per grupp, och gruppstorleken över vilken normalapproximationen används. */
export const OMKASTNINGAR = 1000, STOR_GRUPP = 300;

/** Statusens ord och gräns i klartext (färg, ikon och symbol hör till appen, 10-diagramtema.js). */
export const STATUS_ORD = Object.freeze({
    granska: Object.freeze({ serie: 'Värt att granska', grans: 'säkerställd skillnad på minst 3 %' }),
    folj: Object.freeze({ serie: 'Följ upp', grans: 'minst 3 % men inte säkerställd, eller säkerställd men under 3 %' }),
    balanserat: Object.freeze({ serie: 'Balanserat', grans: 'under 3 % och inte säkerställd' }),
    ejbedomd: Object.freeze({ serie: 'Går ej att bedöma', grans: 'för få av ett kön för att pröva skillnaden' })
});

/** Direktivmarkeringens etikett, kolumnrubrik och verktygstips. */
export const DIREKTIV_ETIKETT = '≥ 5 %';
export const DIREKTIV_KOLUMN = 'Ojusterad löneskillnad ≥ 5 %';
export const DIREKTIV_TIPS = 'Direktivets regler om gemensam lönebedömning utgår från en skillnad på minst 5 %; markeringen visar var den nivån nås. Den är inte en bedömning.';

/**
 * Konstanterna i ett objekt, för appen och andra lib-moduler (speglingen exponerar bara funktioner).
 * @returns {{STORLEKSGRANS:number, DIREKTIVNIVA:number, STATUS_ORD:typeof STATUS_ORD, DIREKTIV_ETIKETT:string, DIREKTIV_KOLUMN:string, DIREKTIV_TIPS:string}}
 */
export function statusKonstanter() {
    return { STORLEKSGRANS, DIREKTIVNIVA, STATUS_ORD, DIREKTIV_ETIKETT, DIREKTIV_KOLUMN, DIREKTIV_TIPS };
}

/**
 * Trappans nivå för ett avstånd från lika lön (|100 − kvinnors lön i % av mäns|) och en prövning.
 * @param {number} avstand
 * @param {boolean|null|undefined} sakerstalld  true/false från prövningen; null när den inte kunde göras
 * @returns {'granska'|'folj'|'balanserat'|'ejbedomd'}
 */
export function statusNiva(avstand, sakerstalld) {
    if (typeof avstand !== 'number' || !isFinite(avstand) || typeof sakerstalld !== 'boolean') return 'ejbedomd';
    const stor = Math.abs(avstand) >= STORLEKSGRANS;
    if (sakerstalld && stor) return 'granska';
    if (stor || sakerstalld) return 'folj';
    return 'balanserat';
}

/**
 * Direktivmarkeringen: den ojusterade löneskillnaden (kvinnors median i % av mäns) ligger minst 5 % från lika lön.
 * @param {number|null|undefined} kvotPct
 */
export function direktivMarkering(kvotPct) {
    return typeof kvotPct === 'number' && isFinite(kvotPct) && Math.abs(100 - kvotPct) >= DIREKTIVNIVA - 1e-9;
}

/** Ett konfidensintervall för kvoten (i %) utesluter lika lön (100). null när intervallet saknas. */
export function kiUtesluterLika(ci) {
    if (!ci || !isFinite(ci.lo) || !isFinite(ci.hi)) return null;
    return ci.lo > 100 || ci.hi < 100;
}

/**
 * Omkastning av könen inom gruppen: de mittersta 95 % av de kvoter (kvinnors median i % av mäns) slumpen ger.
 * Lönerna sorteras en gång; omkastningen flyttar rangerna i stället för lönerna, med samma byten och samma slumptal,
 * och medianerna läses ur rangordningen. Det ger samma kvoter som att ta medianen av de omkastade lönerna (lika
 * löner får olika rang men samma värde), i O(n) per omkastning utan allokeringar.
 *
 * Utgångsläget är kvinnornas löner stigande följda av männens stigande (kopior), inte lönerna i filens ordning: då
 * beror omkastningen bara på lönerna och antalen, inte på radordningen (ADR-86). Kvinnorna är de första nKv platserna
 * också efter sorteringen. Lika löner hos en kvinna och en man gör inget ordningsberoende: varje plats bär ett värde,
 * och utgångsläget (värdet på varje plats) är detsamma i varje ordning; vilken av två lika löner som får den lägre
 * rangen ändrar inget värde som medianen läser.
 * @param {number[]} kv
 * @param {number[]} ma
 * @param {number} [B]
 * @returns {{lag:number, hog:number}}
 */
export function omkastningsGranser(kv, ma, B = OMKASTNINGAR) {
    const alla = [...kv].sort((x, y) => x - y).concat([...ma].sort((x, y) => x - y)), n = alla.length, nKv = kv.length, nMa = n - nKv, rnd = slumpFor(kv, ma), kvoter = new Array(B);
    // rang[i]: platsen i den sorterade listan för personen på plats i; sorterad[r]: lönen med rang r.
    const ordning = Array.from({ length: n }, (_, i) => i).sort((x, y) => alla[x] - alla[y]);
    const rang = new Int32Array(n), sorterad = new Float64Array(n), arKv = new Uint8Array(n);
    for (let r = 0; r < n; r++) { rang[ordning[r]] = r; sorterad[r] = alla[ordning[r]]; }
    // Medianens platser bland gruppens sorterade löner: udda antal ger samma plats två gånger.
    const kvHog = nKv >> 1, kvLag = nKv & 1 ? kvHog : kvHog - 1, maHog = nMa >> 1, maLag = nMa & 1 ? maHog : maHog - 1;
    for (let b = 0; b < B; b++) {
        // Ofullständig Fisher–Yates: de första nKv platserna blir ett slumpvis urval utan återläggning.
        for (let i = 0; i < nKv; i++) { const j = i + ((rnd() * (n - i)) | 0), t = rang[i]; rang[i] = rang[j]; rang[j] = t; }
        arKv.fill(0);
        for (let i = 0; i < nKv; i++) arKv[rang[i]] = 1;
        let cKv = 0, cMa = 0, kvL = 0, kvH = 0, maL = 0, maH = 0;
        for (let r = 0; r < n; r++) {
            const v = sorterad[r];
            if (arKv[r]) { if (cKv === kvLag) kvL = v; if (cKv === kvHog) kvH = v; cKv++; }
            else { if (cMa === maLag) maL = v; if (cMa === maHog) maH = v; cMa++; }
        }
        // Som en median ur sortering: udda antal ger det mittersta värdet, jämnt medel av de två mittersta; ingen
        // person ger 0.
        const mKv = nKv & 1 ? kvH : (kvL + kvH) / 2, mMa = nMa & 1 ? maH : (maL + maH) / 2;
        kvoter[b] = mMa > 0 ? mKv / mMa * 100 : 100;
    }
    kvoter.sort((x, y) => x - y);
    return percentilintervall(kvoter);
}

/**
 * Slumpens gränser för en grupp: omkastning, och för en grupp över STOR_GRUPP personer normalformeln med gruppens
 * egen spridning (där är formeln rätt, och omkastningens kostnad växer med gruppen).
 * @param {number[]} kv
 * @param {number[]} ma
 * @returns {{lag:number, hog:number}}
 */
export function slumpensGranser(kv, ma) {
    if (kv.length + ma.length <= STOR_GRUPP) return omkastningsGranser(kv, ma);
    const medKv = median(kv), medMa = median(ma);
    const r = [...kv.map(v => Math.abs(Math.log(v) - Math.log(medKv))), ...ma.map(v => Math.abs(Math.log(v) - Math.log(medMa)))];
    const mad = median(r);
    if (mad === 0) return omkastningsGranser(kv, ma);
    const h = 100 * Z_95 * MEDIAN_SE_FAKTOR * MAD_TILL_SIGMA * mad * Math.sqrt(1 / kv.length + 1 / ma.length);
    return { lag: 100 - h, hog: 100 + h };
}

/**
 * Hela bedömningen för en grupp: kvoten, avståndet, prövningen mot slumpens gränser, trappans nivå och
 * direktivmarkeringen. Ett kön under `golv` ger nivån 'ejbedomd' och ingen prövning.
 * @param {number[]} kv
 * @param {number[]} ma
 * @param {{golv?: number, granser?: {lag:number, hog:number}|null}} [val]  `granser` om de redan är räknade
 */
export function bedomSkillnad(kv, ma, { golv = 10, granser } = {}) {
    const kvG = (kv || []).filter(v => v > 0), maG = (ma || []).filter(v => v > 0);
    const kvot = konsMedianerUrLoner(kvG, maG).kvotPct ?? NaN, avstand = Math.abs(100 - kvot);
    const direktiv = direktivMarkering(kvot);
    if (kvG.length < golv || maG.length < golv || kvG.length < 2 || maG.length < 2 || !isFinite(kvot))
        return { kvot, avstand, sakerstalld: null, niva: /** @type {'ejbedomd'} */ ('ejbedomd'), direktiv, granser: null };
    const gr = granser || slumpensGranser(kvG, maG);
    const sakerstalld = isFinite(gr.lag) && isFinite(gr.hog) ? (kvot < gr.lag || kvot > gr.hog) : null;
    return { kvot, avstand, sakerstalld, niva: statusNiva(avstand, sakerstalld), direktiv, granser: gr };
}

/**
 * Per-BAS-signalen i regressionskortet (justerad skillnad): Titta närmare = säkerställd efter korrigering och minst 3 %;
 * Dokumentera = säkerställd under 3 %; Osäkert utslag = bara det råa p-värdet; annars Inget utslag. Ingen
 * direktivmarkering: regressionens tal är justerade.
 * @param {number} skillnadPct
 * @param {boolean} sakerEfterKorrigering
 * @param {boolean} sakerRatt  rå p < 0,05
 * @returns {{niva: 'titta'|'dokumentera'|'osakert'|'inget'}}
 */
export function perBasSignal(skillnadPct, sakerEfterKorrigering, sakerRatt) {
    if (sakerEfterKorrigering) return { niva: Math.abs(skillnadPct) >= STORLEKSGRANS ? 'titta' : 'dokumentera' };
    return { niva: sakerRatt ? 'osakert' : 'inget' };
}
