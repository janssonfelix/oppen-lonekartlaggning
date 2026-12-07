// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Jämförelse av två lönepolitiska målbilder (ren kärna)
 *
 * Rena funktioner för att tolka och jämföra två lönepolitiska ställningstaganden
 * (Målbild A mot Målbild B) per AID och/eller BAS — både fristående utan lönefil
 * och som frivillig konsekvensanalys mot inlästa lönedata med k-tröskelskydd.
 */

import { _normaliseraBas, _normaliseraPolicyAid, dubbletterAidBas, tolkaTal } from './inlasning.js';
import { arKvinna, arMan } from './kon.js';
import { median as _median } from './stat.js';
import { aidAvYrke, etikett, namnrader } from './aid.js';
import { bandlage, maskeringsniva } from './lonepolitik.js';

/**
 * Hämtar första matchande fältvärde ur ett radobjekt (används som reserv om appens
 * hamtaFalt inte skickas in, t.ex. i rena enhetstester).
 * @param {Record<string, any>} rad
 * @param {string[]} sokord
 * @returns {any}
 */
function _standardHamtaFalt(rad, sokord) {
    if (!rad) return undefined;
    const nycklar = Object.keys(rad);
    for (const s of sokord) {
        const exakt = nycklar.find(k => k.toLowerCase().trim() === s);
        if (exakt !== undefined && rad[exakt] !== undefined && rad[exakt] !== '') return rad[exakt];
    }
    for (const s of sokord) {
        const del = nycklar.find(k => k.toLowerCase().includes(s));
        if (del !== undefined && rad[del] !== undefined && rad[del] !== '') return rad[del];
    }
    return undefined;
}

/**
 * Tolkar råa tabellrader till normaliserade policyrader ({ aid, bas, p10, med, p90 }).
 * Rader utan både BAS och AID eller med negativa belopp filtreras bort.
 *
 * @param {Array<Record<string, any>>} rader
 * @param {(rad: Record<string, any>, sokord: string[]) => any} [hamtaFaltFn]
 * @returns {{ rader: PolicyRad[], ejLasta: number, dubbletter: number }}
 */
export function tolkaMalbildRader(rader, hamtaFaltFn = _standardHamtaFalt) {
    if (!Array.isArray(rader) || !rader.length) return { rader: [], ejLasta: 0, dubbletter: 0 };
    const tolkade = rader.map(row => ({
        aid: _normaliseraPolicyAid(row.aid ?? hamtaFaltFn(row, ['aidkod', 'aid', 'yrkeskod', 'befattningskod'])),
        bas: _normaliseraBas(row.bas ?? hamtaFaltFn(row, ['bas', 'basintervall'])),
        p10: typeof row.p10 === 'number' ? row.p10 : tolkaTal(hamtaFaltFn(row, ['10e', 'p10', '10'])),
        med: typeof row.med === 'number' ? row.med : tolkaTal(hamtaFaltFn(row, ['median', 'med'])),
        p90: typeof row.p90 === 'number' ? row.p90 : tolkaTal(hamtaFaltFn(row, ['90e', 'p90', '90']))
    })).filter(p => (p.bas || p.aid) && p.p10 >= 0 && p.med >= 0 && p.p90 >= 0);

    return {
        rader: tolkade,
        ejLasta: rader.length - tolkade.length,
        dubbletter: dubbletterAidBas(tolkade)
    };
}

/**
 * Slår upp gällande policyrad för (aid, bas) i en målbild.
 * Specificitetsordning: (1) AID + BAS, (2) endast AID, (3) endast BAS.
 *
 * @param {PolicyRad[]} policyRader
 * @param {string|null|undefined} aid
 * @param {string|null|undefined} bas
 * @returns {PolicyRad|null}
 */
export function uppslagPolicy(policyRader, aid, bas) {
    if (!Array.isArray(policyRader) || !policyRader.length) return null;
    const a = (aid == null || aid === '') ? null : String(aid).trim();
    const b = (bas == null || bas === '') ? null : String(bas).trim();
    if (a && b) { const hit = policyRader.find(p => p.aid === a && p.bas === b); if (hit) return hit; }
    if (a)      { const hit = policyRader.find(p => p.aid === a && !p.bas);      if (hit) return hit; }
    if (b)      { const hit = policyRader.find(p => p.bas === b && !p.aid);      if (hit) return hit; }
    return null;
}

function _radNyckel(p) {
    return `${p.aid || ''}|${p.bas || ''}`;
}

function _radEtikett(aid, bas) {
    if (aid) {
        const info = etikett(aid);
        const aidText = info?.namn ? `${aid} ${info.namn}` : `AID ${aid}`;
        return bas ? `${aidText} · BAS ${bas}` : aidText;
    }
    return `BAS ${bas}`;
}

function _bandbredd(pol) {
    if (!pol || !(pol.p10 > 0) || !(pol.p90 > pol.p10)) return null;
    return pol.p90 - pol.p10;
}

function _pctDiff(a, b) {
    if (!(a > 0) || b == null) return null;
    return ((b - a) / a) * 100;
}

function _snitt(tal) {
    return tal.length ? tal.reduce((s, v) => s + v, 0) / tal.length : null;
}

function _sammanfattaMatt(krLista, pctLista) {
    return {
        medianKr: krLista.length ? _median(krLista) : null,
        snittKr: _snitt(krLista),
        medianPct: pctLista.length ? _median(pctLista) : null,
        snittPct: _snitt(pctLista)
    };
}

function _sorteringsJmf(x, y) {
    const basCmp = String(x.bas || '').localeCompare(String(y.bas || ''), 'sv');
    if (basCmp !== 0) return basCmp;
    return String(x.aid || '').localeCompare(String(y.aid || ''), 'sv');
}

/**
 * Jämför två målbilder (A = äldre/utgångsläge, B = nyare/ny målbild) på (AID, BAS).
 *
 * @param {PolicyRad[]} policyA
 * @param {PolicyRad[]} policyB
 */
export function jamforMalbilder(policyA, policyB) {
    const listaA = Array.isArray(policyA) ? policyA : [];
    const listaB = Array.isArray(policyB) ? policyB : [];

    /** @type {Map<string, PolicyRad>} */
    const mapA = new Map();
    for (const p of listaA) {
        const k = _radNyckel(p);
        if (!mapA.has(k)) mapA.set(k, p);
    }

    /** @type {Map<string, PolicyRad>} */
    const mapB = new Map();
    for (const p of listaB) {
        const k = _radNyckel(p);
        if (!mapB.has(k)) mapB.set(k, p);
    }

    const allaNycklar = new Set([...mapA.keys(), ...mapB.keys()]);
    const rader = [];

    for (const nyckel of allaNycklar) {
        const a = mapA.get(nyckel) || null;
        const b = mapB.get(nyckel) || null;
        const aid = (b?.aid || a?.aid) || null;
        const bas = (b?.bas || a?.bas) || null;
        const etikett = _radEtikett(aid, bas);
        const breddA = _bandbredd(a);
        const breddB = _bandbredd(b);

        if (a && b) {
            const p10DiffKr = b.p10 - a.p10;
            const medDiffKr = b.med - a.med;
            const p90DiffKr = b.p90 - a.p90;
            const p10DiffPct = _pctDiff(a.p10, b.p10);
            const medDiffPct = _pctDiff(a.med, b.med);
            const p90DiffPct = _pctDiff(a.p90, b.p90);
            const breddDiffKr = (breddA != null && breddB != null) ? (breddB - breddA) : null;
            const breddDiffPct = (breddA != null && breddB != null) ? _pctDiff(breddA, breddB) : null;
            const andrad = p10DiffKr !== 0 || medDiffKr !== 0 || p90DiffKr !== 0;

            rader.push({
                nyckel, aid, bas, etikett,
                status: 'gemensam',
                andrad,
                a, b,
                breddA, breddB, breddDiffKr, breddDiffPct,
                p10DiffKr, p10DiffPct,
                medDiffKr, medDiffPct,
                p90DiffKr, p90DiffPct
            });
        } else if (b) {
            rader.push({
                nyckel, aid, bas, etikett,
                status: 'ny',
                andrad: true,
                a: null, b,
                breddA: null, breddB, breddDiffKr: null, breddDiffPct: null,
                p10DiffKr: null, p10DiffPct: null,
                medDiffKr: null, medDiffPct: null,
                p90DiffKr: null, p90DiffPct: null
            });
        } else if (a) {
            rader.push({
                nyckel, aid, bas, etikett,
                status: 'borttagen',
                andrad: true,
                a, b: null,
                breddA, breddB: null, breddDiffKr: null, breddDiffPct: null,
                p10DiffKr: null, p10DiffPct: null,
                medDiffKr: null, medDiffPct: null,
                p90DiffKr: null, p90DiffPct: null
            });
        }
    }

    rader.sort(_sorteringsJmf);

    const gem = rader.filter(r => r.status === 'gemensam');
    const p10Kr = gem.map(r => r.p10DiffKr).filter(v => v != null);
    const p10Pct = gem.map(r => r.p10DiffPct).filter(v => v != null);
    const medKr = gem.map(r => r.medDiffKr).filter(v => v != null);
    const medPct = gem.map(r => r.medDiffPct).filter(v => v != null);
    const p90Kr = gem.map(r => r.p90DiffKr).filter(v => v != null);
    const p90Pct = gem.map(r => r.p90DiffPct).filter(v => v != null);
    const breddKr = gem.map(r => r.breddDiffKr).filter(v => v != null);
    const breddPct = gem.map(r => r.breddDiffPct).filter(v => v != null);

    let hojda = 0, sankta = 0, medOforandrade = 0;
    for (const r of gem) {
        if (r.medDiffKr > 0) hojda++;
        else if (r.medDiffKr < 0) sankta++;
        else medOforandrade++;
    }

    const medPctGiltiga = gem.filter(r => r.medDiffPct != null);
    const lyftKandidater = medPctGiltiga.filter(r => r.medDiffPct > 0).sort((x, y) => y.medDiffPct - x.medDiffPct);
    const sankKandidater = medPctGiltiga.filter(r => r.medDiffPct < 0).sort((x, y) => x.medDiffPct - y.medDiffPct);
    const lagstaKandidater = [...medPctGiltiga].sort((x, y) => x.medDiffPct - y.medDiffPct);

    const sammanfattning = {
        antalA: mapA.size,
        antalB: mapB.size,
        gemensamma: gem.length,
        andrade: gem.filter(r => r.andrad).length,
        oforandrade: gem.filter(r => !r.andrad).length,
        tillkomna: rader.filter(r => r.status === 'ny').length,
        borttagna: rader.filter(r => r.status === 'borttagen').length,
        p10: _sammanfattaMatt(p10Kr, p10Pct),
        med: {
            ..._sammanfattaMatt(medKr, medPct),
            hojda,
            sankta,
            oforandrade: medOforandrade
        },
        p90: _sammanfattaMatt(p90Kr, p90Pct),
        bredd: _sammanfattaMatt(breddKr, breddPct),
        storstaLyft: lyftKandidater[0] || null,
        storstaSankning: sankKandidater[0] || null,
        lagstaAndring: lagstaKandidater[0] || null
    };

    return { rader, sammanfattning };
}

function _giltigtSpann(pol) {
    return !!pol && pol.p10 > 0 && pol.p90 > pol.p10;
}

function _placeringISpann(lon, pol) {
    if (!_giltigtSpann(pol)) return null;
    if (lon < pol.p10) return 'under';
    if (lon > pol.p90) return 'over';
    return 'inom';
}

/**
 * Frivillig konsekvensanalys mot inlästa lönedata: hur förändras placeringen
 * under P10 / inom spann / över P90 mellan Målbild A och Målbild B?
 *
 * Respekterar minsta gruppstorlek `k` via `maskeringsniva(n, k)` i varje yrkesgrupp.
 *
 * @param {Lonerad[]} lonerader
 * @param {PolicyRad[]} policyA
 * @param {PolicyRad[]} policyB
 * @param {number} k
 */
export function konsekvensMotLoner(lonerader, policyA, policyB, k = 10) {
    if (!Array.isArray(lonerader) || !lonerader.length) return null;
    if (!Array.isArray(policyA) || !policyA.length || !Array.isArray(policyB) || !policyB.length) return null;

    const giltiga = lonerader.filter(r => r && r.lon > 0);
    if (!giltiga.length) return null;

    let nMatchA = 0, nMatchB = 0, nGemensam = 0;
    let underA = 0, inomA = 0, overA = 0;
    let underB = 0, inomB = 0, overB = 0;
    let nyaUnder = 0, lamnarUnder = 0, nyaOver = 0, lamnarOver = 0;
    const posA = [];
    const posB = [];

    const nyttKonRacknare = () => ({
        nMatchA: 0, nMatchB: 0, nGemensam: 0,
        underA: 0, overA: 0, underB: 0, overB: 0,
        nyaUnder: 0, lamnarUnder: 0
    });
    const konStat = { kvinnor: nyttKonRacknare(), man: nyttKonRacknare() };

    const namnrad = namnrader(giltiga.filter(r => r.bas), r => aidAvYrke(r.yrke) + '|' + r.bas);
    /** @type {Map<string, { aid:string, bas:string, yrke:string, rader: Lonerad[] }>} */
    const grupper = new Map();

    for (const r of giltiga) {
        const aid = aidAvYrke(r.yrke);
        const bas = r.bas || null;
        const polA = uppslagPolicy(policyA, aid, bas);
        const polB = uppslagPolicy(policyB, aid, bas);
        const lA = _placeringISpann(r.lon, polA);
        const lB = _placeringISpann(r.lon, polB);
        const konNyckel = arKvinna(r) ? 'kvinnor' : arMan(r) ? 'man' : null;
        const ks = konNyckel ? konStat[konNyckel] : null;

        if (lA && polA) {
            nMatchA++;
            if (lA === 'under') underA++;
            else if (lA === 'inom') inomA++;
            else overA++;
            const pA = bandlage(r.lon, polA.p10, polA.p90);
            if (pA != null) posA.push(pA);
            if (ks) {
                ks.nMatchA++;
                if (lA === 'under') ks.underA++;
                else if (lA === 'over') ks.overA++;
            }
        }
        if (lB && polB) {
            nMatchB++;
            if (lB === 'under') underB++;
            else if (lB === 'inom') inomB++;
            else overB++;
            const pB = bandlage(r.lon, polB.p10, polB.p90);
            if (pB != null) posB.push(pB);
            if (ks) {
                ks.nMatchB++;
                if (lB === 'under') ks.underB++;
                else if (lB === 'over') ks.overB++;
            }
        }
        if (lA && lB) {
            nGemensam++;
            if (lA !== 'under' && lB === 'under') nyaUnder++;
            if (lA === 'under' && lB !== 'under') lamnarUnder++;
            if (lA !== 'over' && lB === 'over') nyaOver++;
            if (lA === 'over' && lB !== 'over') lamnarOver++;
            if (ks) {
                ks.nGemensam++;
                if (lA !== 'under' && lB === 'under') ks.nyaUnder++;
                if (lA === 'under' && lB !== 'under') ks.lamnarUnder++;
            }
        }

        if (bas) {
            const key = aid + '|' + bas;
            let grp = grupper.get(key);
            if (!grp) {
                grp = { aid, bas, yrke: namnrad.get(key)?.yrke || r.yrke || aid, rader: [] };
                grupper.set(key, grp);
            }
            grp.rader.push(r);
        }
    }

    const gruppRader = [];
    for (const g of grupper.values()) {
        const n = g.rader.length;
        const tier = maskeringsniva(n, k);
        const polA = uppslagPolicy(policyA, g.aid, g.bas);
        const polB = uppslagPolicy(policyB, g.aid, g.bas);
        const harA = _giltigtSpann(polA);
        const harB = _giltigtSpann(polB);
        if (!harA && !harB) continue;

        /** @type {number|null} */ let gUnderA = null;
        /** @type {number|null} */ let gInomA = null;
        /** @type {number|null} */ let gOverA = null;
        /** @type {number|null} */ let gUnderB = null;
        /** @type {number|null} */ let gInomB = null;
        /** @type {number|null} */ let gOverB = null;
        /** @type {number|null} */ let gMedPosA = null;
        /** @type {number|null} */ let gMedPosB = null;

        if (tier !== 'masked') {
            if (harA && polA) {
                let u = 0, i = 0, o = 0;
                const pLista = [];
                for (const r of g.rader) {
                    const l = _placeringISpann(r.lon, polA);
                    if (l === 'under') u++;
                    else if (l === 'inom') i++;
                    else if (l === 'over') o++;
                    const pos = bandlage(r.lon, polA.p10, polA.p90);
                    if (pos != null) pLista.push(pos);
                }
                gUnderA = u;
                if (tier === 'full') {
                    gInomA = i; gOverA = o;
                    if (pLista.length) gMedPosA = _median(pLista);
                }
            }
            if (harB && polB) {
                let u = 0, i = 0, o = 0;
                const pLista = [];
                for (const r of g.rader) {
                    const l = _placeringISpann(r.lon, polB);
                    if (l === 'under') u++;
                    else if (l === 'inom') i++;
                    else if (l === 'over') o++;
                    const pos = bandlage(r.lon, polB.p10, polB.p90);
                    if (pos != null) pLista.push(pos);
                }
                gUnderB = u;
                if (tier === 'full') {
                    gInomB = i; gOverB = o;
                    if (pLista.length) gMedPosB = _median(pLista);
                }
            }
        }

        gruppRader.push({
            aid: g.aid,
            bas: g.bas,
            yrke: g.yrke,
            n,
            tier,
            sekundarMaskerad: false,
            harA,
            harB,
            underA: gUnderA, inomA: gInomA, overA: gOverA,
            underB: gUnderB, inomB: gInomB, overB: gOverB,
            medianPosA: gMedPosA,
            medianPosB: gMedPosB
        });
    }

    // Kompletterande undertryckning (S4): om exakt en grupp maskeras kan dess antal räknas fram
    // via totalt minus synliga grupper; maskera då även den minsta synliga gruppen.
    const maskeradeGrupper = gruppRader.filter(g => g.tier === 'masked');
    if (maskeradeGrupper.length === 1) {
        const synliga = gruppRader.filter(g => g.tier !== 'masked').sort((x, y) => x.n - y.n);
        if (synliga.length) {
            const mål = synliga[0];
            mål.sekundarMaskerad = true;
            mål.underA = null; mål.inomA = null; mål.overA = null;
            mål.underB = null; mål.inomB = null; mål.overB = null;
            mål.medianPosA = null; mål.medianPosB = null;
        }
    }

    gruppRader.sort((x, y) => {
        const basCmp = String(x.bas).localeCompare(String(y.bas), 'sv');
        if (basCmp !== 0) return basCmp;
        return y.n - x.n;
    });

    const maskeraTotalA = nMatchA > 0 && nMatchA < k;
    const maskeraTotalB = nMatchB > 0 && nMatchB < k;
    const maskeraOvergang = nGemensam > 0 && nGemensam < k;

    // Kompletterande undertryckning (S4): om ett kön har 0 < n < k måste även det andra könet
    // maskeras för samma mått så att total minus synligt kön inte läcker det maskerade könet.
    const komplA = (konStat.kvinnor.nMatchA > 0 && konStat.kvinnor.nMatchA < k)
        || (konStat.man.nMatchA > 0 && konStat.man.nMatchA < k);
    const komplB = (konStat.kvinnor.nMatchB > 0 && konStat.kvinnor.nMatchB < k)
        || (konStat.man.nMatchB > 0 && konStat.man.nMatchB < k);
    const komplOvergang = (konStat.kvinnor.nGemensam > 0 && konStat.kvinnor.nGemensam < k)
        || (konStat.man.nGemensam > 0 && konStat.man.nGemensam < k);

    const sammanfattaKon = ks => {
        const maskeradA = ks.nMatchA < k || komplA;
        const maskeradB = ks.nMatchB < k || komplB;
        const maskeradOvergang = ks.nGemensam < k || komplOvergang;
        return {
            nMatchA: ks.nMatchA,
            nMatchB: ks.nMatchB,
            nGemensam: ks.nGemensam,
            maskeradA,
            maskeradB,
            maskeradOvergang,
            kompletterandeMaskerad: komplA || komplB || komplOvergang,
            underA: maskeradA ? null : ks.underA,
            overA: maskeradA ? null : ks.overA,
            underPctA: (maskeradA || !ks.nMatchA) ? null : (ks.underA / ks.nMatchA) * 100,
            overPctA: (maskeradA || !ks.nMatchA) ? null : (ks.overA / ks.nMatchA) * 100,
            underB: maskeradB ? null : ks.underB,
            overB: maskeradB ? null : ks.overB,
            underPctB: (maskeradB || !ks.nMatchB) ? null : (ks.underB / ks.nMatchB) * 100,
            overPctB: (maskeradB || !ks.nMatchB) ? null : (ks.overB / ks.nMatchB) * 100,
            nyaUnder: maskeradOvergang ? null : ks.nyaUnder,
            lamnarUnder: maskeradOvergang ? null : ks.lamnarUnder
        };
    };

    return {
        totalt: {
            nTotal: giltiga.length,
            nMatchA,
            nMatchB,
            nGemensam,
            maskeraTotalA,
            maskeraTotalB,
            maskeraOvergang,
            underA: maskeraTotalA ? null : underA,
            inomA: maskeraTotalA ? null : inomA,
            overA: maskeraTotalA ? null : overA,
            underPctA: (maskeraTotalA || !nMatchA) ? null : (underA / nMatchA) * 100,
            overPctA: (maskeraTotalA || !nMatchA) ? null : (overA / nMatchA) * 100,
            medianPosA: (maskeraTotalA || !posA.length) ? null : _median(posA),
            underB: maskeraTotalB ? null : underB,
            inomB: maskeraTotalB ? null : inomB,
            overB: maskeraTotalB ? null : overB,
            underPctB: (maskeraTotalB || !nMatchB) ? null : (underB / nMatchB) * 100,
            overPctB: (maskeraTotalB || !nMatchB) ? null : (overB / nMatchB) * 100,
            medianPosB: (maskeraTotalB || !posB.length) ? null : _median(posB),
            nyaUnder: maskeraOvergang ? null : nyaUnder,
            lamnarUnder: maskeraOvergang ? null : lamnarUnder,
            nyaOver: maskeraOvergang ? null : nyaOver,
            lamnarOver: maskeraOvergang ? null : lamnarOver
        },
        perKon: {
            kvinnor: sammanfattaKon(konStat.kvinnor),
            man: sammanfattaKon(konStat.man)
        },
        grupper: gruppRader
    };
}
