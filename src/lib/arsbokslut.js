// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ---- Årsbokslut (ADR-54): jämförelse mellan år ----
// Ett k-skyddat sammandrag av årets kartläggning som konfigurationsfilen bär, så att nästa års kartläggning kan
// jämföras mot det. Bara aggregat: nyckeltal för hela organisationen, en rad per jämförbar grupp (AID-kod i
// BAS-intervall, ADR-89; båda könen minst k), en rad per BAS-intervall med minst k personer (basIntervall; könsmedianerna bara när båda könen når k)
// och Att göra-punkternas läge. Aldrig individer, aldrig lönedata. Modulen är ren: ingen DOM, inget state.
// Yrkesgruppernas och intervallens rader bär lönespridningen (P90 − P10) / median, räknad där n ≥ k (lonespridning).
// Version 2: handlingsplanens sakliga skäl per grupp (bedomningar: kategori och belopp, aldrig kommentarerna), så att
// jämförelsen kan visa fördelningen per kategori båda åren. Ett bokslut från version 1 läses utan skäl.

import { median, kvantil } from './stat.js';
import { STANDARDTERMER as T } from './termer.js';
import { valideraSkal, skalPerKategori, skalSammanstallning, skalKategorier } from './sakligaskal.js';
import { aidAvRad, aidAvYrke } from './aid.js';
import { arKvinna, arMan } from './kon.js';
import { K_MIN, K_MAX } from './ktroskel.js';


export const ARSBOKSLUT_VERSION = 2;
const MAX_TEXT = 200;
/** Den lägsta tröskel ett bokslut kan bära, verktygets K_MIN: ett lägre k i filen höjs hit. */
export const ARSBOKSLUT_K_MIN = K_MIN;

const _tal = v => (typeof v === 'number' && isFinite(v) ? v : null);
const _heltal = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const _text = v => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');
/** Lönespridningen i filen: ett ändligt tal ≥ 0, annars null (också när fältet saknas, som i en äldre fil). */
const _spridning = v => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);

/**
 * Lönespridningen för en grupp: (P90 − P10) / median, avrundad till fyra decimaler. null när gruppen har färre än k
 * löner eller medianen inte är positiv. Kvantilerna som i resten av verktyget (linjär interpolation, typ 7).
 * @param {number[]} lon
 * @param {number} k
 */
export function lonespridning(lon, k) {
    if (!Array.isArray(lon) || !lon.length || lon.length < k) return null;
    const med = median(lon);
    if (!(med > 0)) return null;
    return Math.round((kvantil(lon, 0.9) - kvantil(lon, 0.1)) / med * 1e4) / 1e4;
}

/**
 * Bokslutets grupper ur Lika arbetes grupper (AID-koden i BAS-intervallet): de som redovisas per kön (inte med en
 * samlad median), med kvinnors median i procent av mäns minus 100 och lönespridningen ur gruppens löner (lönerna för
 * kvinnor och män med lön över 0, som Lika arbete räknar dem).
 * @param {{aid: string, yrke: string, bas: string, nKv: number, nMa: number, medKv: number, medMa: number, skillnadPct: number, flaggad: boolean, samladMedian?: boolean}[]} grupper
 * @param {any[]} rader
 * @param {number} k
 */
export function bokslutGrupper(grupper, rader, k) {
    /** @type {Map<string, number[]>} */ const lonPerGrupp = new Map();
    for (const r of rader) if (r.lon > 0 && r.kon && (arKvinna(r) || arMan(r))) {
        const kod = `${aidAvRad(r)}|${r.bas}`;
        if (!lonPerGrupp.has(kod)) lonPerGrupp.set(kod, []);
        /** @type {number[]} */ (lonPerGrupp.get(kod)).push(r.lon);
    }
    return grupper.filter(g => !g.samladMedian).map(g => ({ yrke: g.yrke, bas: g.bas, nKv: g.nKv, nMa: g.nMa, medKv: g.medKv, medMa: g.medMa, gapPct: g.skillnadPct, flaggad: g.flaggad,
        spridning: lonespridning(lonPerGrupp.get(`${g.aid}|${g.bas}`) || [], k) }));
}

/**
 * Bokslutets rad för ett BAS-intervall: antal, P10, median, P90 och lönespridningen när intervallet har minst k
 * personer, och kvinnors och mäns median bara när båda könen når k (samma regel som Lönestruktur). null under k.
 * Bara rader med lön över 0 räknas. Också BAS-dossierns jämförelse med förra året (vymodell-basdossier.js).
 * @param {any[]} rader
 * @param {string} bas
 * @param {number} k
 */
export function bokslutBasRad(rader, bas, k) {
    const df = rader.filter(r => r.bas === bas && r.lon > 0);
    if (df.length < k) return null;
    const kv = df.filter(r => arKvinna(r)), ma = df.filter(r => arMan(r));
    const lon = df.map(r => r.lon), konOk = kv.length >= k && ma.length >= k;
    return { bas, n: df.length, nKv: kv.length, nMa: ma.length, p10: kvantil(lon, 0.10), med: median(lon), p90: kvantil(lon, 0.90),
        medKv: konOk ? median(kv.map(r => r.lon)) : null, medMa: konOk ? median(ma.map(r => r.lon)) : null,
        spridning: lonespridning(lon, k) };
}

/**
 * Årsbokslutet i giltig form, eller null när det inte går att läsa. Yrkesgrupper där ett kön har färre än k
 * personer faller bort (de får inte bära könsuppdelade mått), och ett tal som inte är ändligt blir null.
 * @param {any} o
 */
export function valideraArsbokslut(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const ar = _heltal(o.ar, 2000, 2100);
    const kFil = _heltal(o.k, 1, K_MAX);
    const k = kFil == null ? null : Math.max(ARSBOKSLUT_K_MIN, kFil);
    const skapat = typeof o.skapat === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.skapat) ? o.skapat : null;
    if (ar == null || k == null || !skapat) return null;
    const n = o.nyckeltal && typeof o.nyckeltal === 'object' ? o.nyckeltal : {};
    const nKv = _heltal(n.nKv, 0, 10_000_000) ?? 0, nMa = _heltal(n.nMa, 0, 10_000_000) ?? 0;
    const konOk = nKv >= k && nMa >= k;
    const nyckeltal = {
        n: _heltal(n.n, 0, 10_000_000) ?? nKv + nMa, nKv, nMa,
        medKv: konOk ? _tal(n.medKv) : null, medMa: konOk ? _tal(n.medMa) : null,
        kvotPct: konOk ? _tal(n.kvotPct) : null,
        oforklaratPct: _tal(n.oforklaratPct),
        antalFlaggade: _heltal(n.antalFlaggade, 0, 1_000_000) ?? 0,
        antalKandidatpar: _heltal(n.antalKandidatpar, 0, 1_000_000) ?? 0,
        utelamnadePar: _heltal(n.utelamnadePar, 0, 1_000_000) ?? 0,
    };
    const grupper = (Array.isArray(o.grupper) ? o.grupper : []).map(g => {
        if (!g || typeof g !== 'object') return null;
        const yrke = _text(g.yrke); const gKv = _heltal(g.nKv, 0, 10_000_000), gMa = _heltal(g.nMa, 0, 10_000_000);
        if (!yrke || gKv == null || gMa == null || gKv < k || gMa < k) return null;
        // BAS-intervallet: en grupp är AID-koden i intervallet (ADR-89). Ett bokslut sparat innan dess saknar fältet och har
        // en rad per kod över alla intervall.
        const bas = _text(g.bas);
        return { yrke, ...(bas ? { bas } : {}), nKv: gKv, nMa: gMa, medKv: _tal(g.medKv), medMa: _tal(g.medMa), gapPct: _tal(g.gapPct), flaggad: g.flaggad === true,
            spridning: _spridning(g.spridning) };
    }).filter(Boolean);
    const punkter = (Array.isArray(o.punkter) ? o.punkter : []).map(p => {
        if (!p || typeof p !== 'object') return null;
        const id = _text(p.id); if (!id) return null;
        return { id, titel: _text(p.titel), kategori: _text(p.kategori), klar: p.klar === true };
    }).filter(Boolean);
    return { version: ARSBOKSLUT_VERSION, ar, skapat, k, verktyg: _text(o.verktyg), nyckeltal, grupper, punkter,
        basIntervall: _valideraBasIntervall(o.basIntervall, k), bedomningar: _valideraBedomningar(o.bedomningar, k) };
}

/**
 * Handlingsplanens sakliga skäl per grupp: nyckeln (samma som handlingsplanens rad), gruppen, antal berörda (n), den
 * minsta gruppen bakom skillnaden (nMin), gruppens medianskillnad i kr/mån och skälen med kategori och belopp
 * (kommentarerna sparas inte). En grupp med färre än k personer faller bort, skillnaden nollas när den minsta gruppen
 * bakom den är under k, och en post utan giltiga skäl faller bort. Fältet är valfritt: ett bokslut från version 1 får
 * null (inte en tom lista, som betyder att ingen grupp hade skäl).
 * @param {any} lista
 * @param {number} k
 */
function _valideraBedomningar(lista, k) {
    if (!Array.isArray(lista)) return null;
    const kategorier = new Set(skalKategorier().map(x => x.id));
    const sedda = new Set();
    return lista.map(b => {
        if (!b || typeof b !== 'object' || typeof b.nyckel !== 'string' || !b.nyckel || b.nyckel.length > 300) return null;
        if (sedda.has(b.nyckel)) return null;   // samma nyckel två gånger: den första gäller
        const n = _heltal(b.n, 0, 10_000_000), nMin = _heltal(b.nMin, 0, 10_000_000);
        if (n == null || n < k) return null;
        const overK = nMin != null && nMin >= k;
        // Under k i den minsta gruppen bakom skillnaden (ett kön under k) bär posten bara kategorierna: inga belopp.
        const skal = overK
            ? valideraSkal(Array.isArray(b.skal) ? b.skal.map(s => (s && typeof s === 'object' ? { kategori: s.kategori, belopp: s.belopp } : s)) : b.skal).skal
                .map(s => ({ kategori: s.kategori, belopp: s.belopp }))
            : [...new Set((Array.isArray(b.skal) ? b.skal : []).map(s => (s && typeof s === 'object' ? s.kategori : null)).filter(id => kategorier.has(id)))]
                .slice(0, 8).map(kategori => ({ kategori }));
        if (!skal.length) return null;
        sedda.add(b.nyckel);
        return { nyckel: b.nyckel, grupp: _text(b.grupp), n, nMin: nMin ?? 0, skillnadKr: overK ? _tal(b.skillnadKr) : null, skal };
    }).filter(Boolean);
}

/**
 * Löneläget per BAS-intervall: en rad per intervall med minst k personer. P10, median och P90 för hela intervallet;
 * kvinnors och mäns median bara när båda könen når k. Ett intervall under k faller bort helt. Fältet är valfritt:
 * ett bokslut från en äldre version saknar det och får null (inte en tom lista, som betyder att inget intervall
 * nådde k).
 * @param {any} lista
 * @param {number} k
 */
function _valideraBasIntervall(lista, k) {
    if (!Array.isArray(lista)) return null;
    return lista.map(r => {
        if (!r || typeof r !== 'object') return null;
        const bas = _text(r.bas).slice(0, 20);
        const nKv = _heltal(r.nKv, 0, 10_000_000) ?? 0, nMa = _heltal(r.nMa, 0, 10_000_000) ?? 0;
        const n = _heltal(r.n, 0, 10_000_000);
        if (!bas || n == null || n < k) return null;
        const konOk = nKv >= k && nMa >= k;
        return { bas, n, nKv, nMa, p10: _tal(r.p10), med: _tal(r.med), p90: _tal(r.p90),
            medKv: konOk ? _tal(r.medKv) : null, medMa: konOk ? _tal(r.medMa) : null, spridning: _spridning(r.spridning) };
    }).filter(Boolean);
}

/** Bygger ett årsbokslut ur delarna (samma form som valideraArsbokslut ger); null när delarna inte räcker. */
export function byggArsbokslut({ ar, skapat, k, verktyg, nyckeltal, grupper, punkter, basIntervall, bedomningar }) {
    return valideraArsbokslut({ ar, skapat, k, verktyg, nyckeltal, grupper, punkter, basIntervall, bedomningar });
}

/** Måtten per BAS-intervall i jämförelsen: nyckel och etikett. Alla är kronor. */
export const ARSBOKSLUT_BAS_MATT = Object.freeze([
    ['p10', 'P10'], ['med', 'Median'], ['p90', 'P90'], ['medKv', 'Median kvinnor'], ['medMa', 'Median män'],
]);

/** Ett mått båda åren: förra året, i år, skillnaden och skillnaden i procent av förra året (null när ett saknas). */
function _forandring(a, b) {
    const ok = typeof a === 'number' && typeof b === 'number';
    return { forra: a ?? null, nu: b ?? null, diff: ok ? b - a : null, pct: ok && a !== 0 ? (b - a) / a * 100 : null };
}

/**
 * Löneutvecklingen per BAS-intervall: en rad per intervall som finns något av åren (årets ordning först, sedan de
 * som bara fanns förra året), med antal och varje mått förra året, i år och förändringen i kronor och procent, och
 * lönespridningen förra året och i år med skillnaden (spridning; null ett år som saknar värdet, t.ex. en äldre fil).
 * null när ett av boksluten saknar fältet.
 */
export function jamforBasIntervall(forra, nu) {
    if (!Array.isArray(forra) || !Array.isArray(nu)) return null;
    const fB = new Map(forra.map(r => [r.bas, r])), nB = new Map(nu.map(r => [r.bas, r]));
    const ordning = [...nB.keys(), ...[...fB.keys()].filter(b => !nB.has(b))];
    return ordning.map(bas => {
        const f = fB.get(bas) || null, n = nB.get(bas) || null;
        const rad = { bas, finnsForra: !!f, finnsNu: !!n, n: _forandring(f && f.n, n && n.n), nKv: _forandring(f && f.nKv, n && n.nKv), nMa: _forandring(f && f.nMa, n && n.nMa) };
        for (const [m] of ARSBOKSLUT_BAS_MATT) rad[m] = _forandring(f && f[m], n && n[m]);
        const { forra: sf, nu: sn, diff } = _forandring(f && f.spridning, n && n.spridning);
        rad.spridning = { forra: sf, nu: sn, diff };
        return rad;
    });
}

/** Nyckeltalens rader i jämförelsen: nyckel, etikett och typ (hur talet skrivs). */
export const ARSBOKSLUT_NYCKELTAL = Object.freeze([
    ['n', 'Antal personer', 'antal'], ['nKv', 'Kvinnor', 'antal'], ['nMa', 'Män', 'antal'],
    ['medKv', 'Medianlön kvinnor', 'kr'], ['medMa', 'Medianlön män', 'kr'],
    ['kvotPct', 'Kvinnors medianlön i % av mäns', 'pct'], ['oforklaratPct', 'Oförklarad löneskillnad (regressionen, %)', 'pct'],
    ['antalFlaggade', `Flaggade ${T.enhet.fl} i Lika arbete`, 'antal'], ['antalKandidatpar', 'Kandidatpar i Likvärdigt arbete', 'antal'],
]);

/**
 * Förra årets bokslut med den gräns som gäller nu: filen kan ha sparats med en lägre tröskel än årets, och det som
 * jämförelsen visar lämnar verktyget med årets. Rader per BAS-intervall under gränsen faller bort, könsmedianer
 * nollas där ett kön är under den, yrkesgrupper där ett kön är under den faller bort, och nyckeltalens
 * könsuppdelade mått nollas på samma sätt.
 * @param {NonNullable<ReturnType<typeof valideraArsbokslut>>} b
 * @param {number} k
 */
export function bokslutMedGrans(b, k) {
    if (!b || !(k > b.k)) return b;
    const n = b.nyckeltal, konOk = n.nKv >= k && n.nMa >= k;
    return { ...b, k,
        nyckeltal: { ...n, medKv: konOk ? n.medKv : null, medMa: konOk ? n.medMa : null, kvotPct: konOk ? n.kvotPct : null },
        grupper: b.grupper.filter(g => g.nKv >= k && g.nMa >= k),
        basIntervall: Array.isArray(b.basIntervall) ? _valideraBasIntervall(b.basIntervall, k) : b.basIntervall,
        bedomningar: Array.isArray(b.bedomningar) ? _valideraBedomningar(b.bedomningar, k) : (b.bedomningar ?? null) };
}

/**
 * Jämförelsen av de sakliga skälen: per kategori förra året och i år (belopp och andel av skillnaden i de grupper som
 * hade skäl, null ett år utan skäl i kategorin) med förändringen i kronor när kategorin finns båda åren; per grupp som
 * hade skäl båda åren skälen och skillnaden båda åren; och de grupper som hade skäl förra året men inte i år
 * (saknasIAr). null när ett av boksluten saknar fältet (version 1).
 * @param {any[]|null|undefined} forra
 * @param {any[]|null|undefined} nu
 */
export function jamforBedomningar(forra, nu) {
    if (!Array.isArray(forra) || !Array.isArray(nu)) return null;
    // En post med bara kategorier (ett kön under k) ger inga belopp och räknas inte i summorna per kategori.
    const harBelopp = b => b.skal.every(s => typeof s.belopp === 'number');
    const pkF = skalPerKategori(forra.filter(harBelopp)), pkN = skalPerKategori(nu.filter(harBelopp));
    const namn = new Map(skalKategorier().map(x => [x.id, x.namn]));
    const fK = new Map(pkF.kategorier.map(k => [k.kategori, k])), nK = new Map(pkN.kategorier.map(k => [k.kategori, k]));
    const kategorier = skalKategorier().filter(k => fK.has(k.id) || nK.has(k.id)).map(k => {
        const f = fK.get(k.id), n = nK.get(k.id);
        return { kategori: k.id, namn: k.namn, forra: f ? { summa: f.summa, andel: f.andel } : null, nu: n ? { summa: n.summa, andel: n.andel } : null,
            diff: f && n ? n.summa - f.summa : null };
    });
    const ar = (b) => { if (!harBelopp(b)) return { skillnadKr: null, skal: b.skal.map(x => ({ kategori: x.kategori, namn: namn.get(x.kategori) || x.kategori, belopp: null, andel: null })) };
        const s = skalSammanstallning(b.skal, b.skillnadKr);
        return { skillnadKr: b.skillnadKr, skal: s.skal.map(x => ({ kategori: x.kategori, namn: x.namn, belopp: x.belopp, andel: x.andel })) }; };
    const nuMap = new Map(nu.map(b => [b.nyckel, b]));
    const grupper = forra.filter(b => nuMap.has(b.nyckel)).map(b => ({ nyckel: b.nyckel, grupp: nuMap.get(b.nyckel).grupp || b.grupp, forra: ar(b), nu: ar(nuMap.get(b.nyckel)) }));
    const saknasIAr = forra.filter(b => !nuMap.has(b.nyckel)).map(b => ({ nyckel: b.nyckel, grupp: b.grupp }));
    const tot = pk => ({ summa: pk.summa, andel: pk.andel, antalGrupper: pk.antalGrupper });
    return { kategorier, grupper, saknasIAr, totalt: { forra: tot(pkF), nu: tot(pkN) } };
}

/**
 * Jämför förra årets bokslut med årets: nyckeltal rad för rad, flaggade grupper (kvar, nya, borta; paras på
 * AID-koden och BAS-intervallet, och jämförs inte rad för rad mot ett bokslut från före ADR-89, ejJamforbara) och Att göra-punkter (vad som bockades av förra året, vilka av förra årets punkter som är klara nu). Båda
 * åren läses med den högre av årens trösklar (kGrans, bokslutMedGrans).
 * @param {ReturnType<typeof valideraArsbokslut>} forra
 * @param {ReturnType<typeof valideraArsbokslut>} nu
 */
export function jamforArsbokslut(forra, nu) {
    if (!forra || !nu) return null;
    const kGrans = Math.max(forra.k, nu.k), sammaK = forra.k === nu.k;
    forra = bokslutMedGrans(forra, kGrans); nu = bokslutMedGrans(nu, kGrans);
    // Grupperna paras på AID-koden (aidAvYrke ur gruppens namn) och BAS-intervallet, inte på texten: en grupp är koden i
    // intervallet (ADR-89), och namnet är texten på flest av gruppens rader, som kan skilja sig mellan åren. Ett bokslut sparat
    // innan grupperna följde koden kan ha flera grupper med samma kod (en per text); då jämförs årets grupp med den som har
    // samma namn, annars med den största, och de andra står inte som egna rader.
    // Ett bokslut sparat innan grupperna delades per BAS-intervall har en rad per kod över alla intervall, utan fältet
    // bas. En sådan rad är inte samma grupp som årets rad för koden i ett intervall, och en median går inte att räkna om
    // från en nivå till en annan: grupperna jämförs då inte rad för rad (ejJamforbara), och resten av jämförelsen gäller.
    const ejJamforbara = (forra.grupper.some(g => !g.bas) && nu.grupper.some(g => g.bas))
        || (forra.grupper.some(g => g.bas) && nu.grupper.some(g => !g.bas));
    // I ett sådant bokslut är antalet flaggade grupper räknat per kod över alla intervall: skillnaden mot det visas inte.
    const nyckeltal = ARSBOKSLUT_NYCKELTAL.map(([nyckel, etikett, typ]) => {
        const a = forra.nyckeltal[nyckel], b = nu.nyckeltal[nyckel];
        const jamforbar = !(ejJamforbara && nyckel === 'antalFlaggade');
        return { nyckel, etikett, typ, forra: a, nu: b, diff: jamforbar && typeof a === 'number' && typeof b === 'number' ? b - a : null };
    });
    const nyckelAv = g => (g.bas ? `${aidAvYrke(g.yrke)}|${g.bas}` : aidAvYrke(g.yrke));
    const nG = new Map(ejJamforbara ? [] : nu.grupper.map(g => [nyckelAv(g), g]));
    const fG = new Map();
    for (const g of ejJamforbara ? [] : forra.grupper) {
        const nyckel = nyckelAv(g), forr = fG.get(nyckel), namn = nG.has(nyckel) ? nG.get(nyckel).yrke : null;
        const foredras = forr && ((g.yrke === namn) !== (forr.yrke === namn) ? g.yrke === namn : g.nKv + g.nMa > forr.nKv + forr.nMa);
        if (!forr || foredras) fG.set(nyckel, g);
    }
    // Antalet är årets när gruppen finns i år, annars förra årets; antalAr säger vilket år antalet gäller. Namnet är årets
    // när gruppen finns i år.
    const rad = (f, n) => ({ yrke: n ? n.yrke : f.yrke, ...((n || f).bas ? { bas: (n || f).bas } : {}), gapForra: f ? f.gapPct : null, gapNu: n ? n.gapPct : null, nKv: n ? n.nKv : (f ? f.nKv : null), nMa: n ? n.nMa : (f ? f.nMa : null),
        antalAr: n ? nu.ar : forra.ar, spridningForra: f ? f.spridning ?? null : null, spridningNu: n ? n.spridning ?? null : null });
    const kvar = [], nya = [], borta = [];
    for (const [nyckel, n] of nG) { if (!n.flaggad) continue; const f = fG.get(nyckel); (f && f.flaggad ? kvar : nya).push(rad(f, n)); }
    for (const [nyckel, f] of fG) { if (!f.flaggad) continue; const n = nG.get(nyckel); if (!n || !n.flaggad) borta.push(rad(f, n)); }
    const sortera = l => l.sort((a, b) => Math.abs(b.gapNu ?? b.gapForra ?? 0) - Math.abs(a.gapNu ?? a.gapForra ?? 0));
    const nuKlar = new Map(nu.punkter.map(p => [p.id, p.klar]));
    const kvarFranForra = forra.punkter.filter(p => !p.klar).map(p => ({ ...p, finnsNu: nuKlar.has(p.id), klarNu: nuKlar.get(p.id) === true }));
    return {
        nyckeltal,
        grupper: { kvar: sortera(kvar), nya: sortera(nya), borta: sortera(borta), antalForra: ejJamforbara ? forra.grupper.length : fG.size,
            antalNu: ejJamforbara ? nu.grupper.length : nG.size, ejJamforbara },
        punkter: { totaltForra: forra.punkter.length, klaraForra: forra.punkter.filter(p => p.klar).length,
                   totaltNu: nu.punkter.length, klaraNu: nu.punkter.filter(p => p.klar).length, kvarFranForra },
        samma_k: sammaK,
        kGrans,
        basIntervall: jamforBasIntervall(forra.basIntervall, nu.basIntervall),
        bedomningar: jamforBedomningar(forra.bedomningar, nu.bedomningar),
    };
}

/**
 * Hantelns rader: en per yrkesgrupp som har ett gap båda åren, med kvinnors medianlön i procent av mäns förra året
 * (fore) och i år (efter), sorterade efter förändringens storlek. riktning: 'mot' när kvoten närmar sig 100,
 * 'fran' när den fjärmar sig, 'lika' när den inte ändrats. Grupper som saknar gap ett av åren (under tröskeln,
 * eller fanns inte) räknas i utelamnade.
 * @param {ReturnType<typeof jamforArsbokslut>} j
 */
export function hantelRader(j) {
    if (!j) return { rader: [], utelamnade: 0 };
    const alla = [...j.grupper.kvar, ...j.grupper.nya, ...j.grupper.borta];
    const med = alla.filter(g => typeof g.gapForra === 'number' && typeof g.gapNu === 'number');
    const rader = med.map(g => {
        const fore = 100 + g.gapForra, efter = 100 + g.gapNu;
        const dFore = Math.abs(fore - 100), dEfter = Math.abs(efter - 100);
        const riktning = Math.abs(dEfter - dFore) < 0.05 ? 'lika' : dEfter < dFore ? 'mot' : 'fran';
        return { namn: g.bas ? `${g.yrke} (BAS ${g.bas})` : g.yrke, ...(g.bas ? { bas: g.bas } : {}), fore, efter, riktning, andring: efter - fore };
    }).sort((a, b) => Math.abs(b.andring) - Math.abs(a.andring));
    return { rader, utelamnade: alla.length - med.length };
}

/**
 * Hantelns rader för löneutvecklingen per BAS-intervall: medianlönen förra året (fore) och i år (efter), i
 * intervallens ordning. riktning: 'upp', 'ned' eller 'lika' (en förändring, ingen bedömning). Intervall som saknar
 * median ett av åren räknas i utelamnade.
 * @param {ReturnType<typeof jamforArsbokslut>} j
 */
export function basHantelRader(j) {
    if (!j || !Array.isArray(j.basIntervall)) return { rader: [], utelamnade: 0 };
    const med = j.basIntervall.filter(r => typeof r.med.forra === 'number' && typeof r.med.nu === 'number');
    const rader = med.map(r => {
        const andring = r.med.nu - r.med.forra;
        return { namn: `BAS ${r.bas}`, bas: r.bas, fore: r.med.forra, efter: r.med.nu, andring, riktning: andring > 0 ? 'upp' : andring < 0 ? 'ned' : 'lika' };
    });
    return { rader, utelamnade: j.basIntervall.length - med.length };
}
