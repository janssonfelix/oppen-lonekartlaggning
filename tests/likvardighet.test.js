/**
 * Vitest-tester för Likvärdighetsanalysen (3 kap. 9 § 2 diskrimineringslagen).
 *
 * Testar den GÄLLANDE modellen: organisationens kvinnodominerade AID×BAS-grupper
 * jämförs INOM samma BAS-intervall, primärt mot organisationens egna
 * icke-kvinnodominerade yrken (intern), annars mot jämförelsestatistikens
 * icke-kvinnodominerade yrken (extern fallback). Den nationella reserven för
 * kvinnoandel (nationellKlass) injiceras som stub. Varje par får ett bootstrap-CI på medianskillnaden.
 *
 * Speglar app.js `likvardighetspar()` — håll dessa i synk.
 */

import { describe, it, expect } from 'vitest';
import {
    KVINNO_TROSKEL_STANDARD,
    bootstrapMedianskillnadKr,
    bootstrapMedianMotKonstantKr,
    aggregeraOrgKvDom,
    klassificeraStatistik,
    orgIckeKvPerBas,
    byggPar,
    byggParPoang,
    byggParLagreKrav,
    aldersjusteradSkillnad,
    likvardighetsparUr,
    arKvinnodominerad,
    konsklass
} from '../src/lib/likvardighet.js';
import { dominans, kvDefinitionNamn } from '../src/lib/aidbas.js';
import { slumpFor } from '../src/lib/rng.js';

// ---- Helpers ----
function orgRows({ aid, bas, label, kvLons = [], maLons = [] }) {
    const rows = [];
    kvLons.forEach(lon => rows.push({ aid, bas, lon, kon: 'kvinna', yrkeLabel: label }));
    maLons.forEach(lon => rows.push({ aid, bas, lon, kon: 'man', yrkeLabel: label }));
    return rows;
}
function statRow({ aid, bas, median, andelKv, aidFull, nKv, nMa }) {
    return { aid, bas, median, andelKv, aidFull, nKv, nMa };
}
// Stub för den nationella reserven: prefix "20" → mansdominerat (20% kvinnor), prefix "90" → kvinnodominerat
const nationellStub = (aid) => {
    const p = String(aid).slice(0, 2);
    if (p === '20') return { kvAndel: 20 };
    if (p === '90') return { kvAndel: 85 };
    return null;
};
// Deterministisk RNG-fabrik för bootstrap-determinism
function makeRng() {
    let seed = 0;
    return () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
}
// Bygg en extern BAS-map (jämförelsestatistik) från enkla rader
function statMap(rows) {
    const m = new Map();
    rows.forEach(r => { if (!m.has(r.bas)) m.set(r.bas, []); m.get(r.bas).push(r); });
    return m;
}

// ===================================================================
describe('aggregeraOrgKvDom — Steg 1 klassificering', () => {
    it('klassar grupp med mer än 60 % kvinnor som kvinnodominerad', () => {
        const data = orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
            kvLons: [28000, 29000, 30000, 31000, 32000, 33000, 34000],   // 7 kv
            maLons: [30000, 31000, 32000] });                            // 3 ma → 70% kv
        const { orgKvDom } = aggregeraOrgKvDom(data, KVINNO_TROSKEL_STANDARD);
        expect(orgKvDom).toHaveLength(1);
        expect(orgKvDom[0].aid).toBe('5301');
        expect(orgKvDom[0].kvinnoPct).toBeCloseTo(70, 5);
        expect(orgKvDom[0].median).toBe(31000);
    });

    it('placerar grupp under (100−tröskel) bland interna jämförelseyrken', () => {
        const data = orgRows({ aid: '4000', bas: 'C',
            kvLons: [30000, 31000], maLons: [30000, 31000, 32000, 33000] }); // 33% kv ≤ 40
        const { orgKvDom, orgIckeKv } = aggregeraOrgKvDom(data, 60);
        expect(orgKvDom).toHaveLength(0);
        expect(orgIckeKv).toHaveLength(1);
        expect(orgIckeKv[0].aid).toBe('4000');
    });

    it('blandad grupp (50 %) är jämförelseyrke med klassen blandad (ADR-60)', () => {
        const data = orgRows({ aid: '3000', bas: 'C',
            kvLons: [30000, 31000, 32000, 33000, 34000],          // 5 kv
            maLons: [30000, 31000, 32000, 33000, 34000] });        // 5 ma → 50%
        const { orgKvDom, orgIckeKv } = aggregeraOrgKvDom(data, 60);
        expect(orgKvDom).toHaveLength(0);
        expect(orgIckeKv).toHaveLength(1);
        expect(orgIckeKv[0].klass).toBe('blandad');
    });

    it('mansdominerad grupp bär klassen mansdominerad', () => {
        const data = orgRows({ aid: '4000', bas: 'C', kvLons: [30000], maLons: [30000, 31000, 32000, 33000] }); // 20 %
        expect(aggregeraOrgKvDom(data, 60).orgIckeKv[0].klass).toBe('mansdominerad');
    });

    it('exakt 60 %: *Mer än 60 %* räknar gruppen som jämförelseyrke, *60 % eller mer* som kvinnodominerad', () => {
        const data = orgRows({ aid: '3100', bas: 'C', kvLons: [30000, 31000, 32000], maLons: [30000, 31000] }); // 3/5 = 60 %
        const doRes = aggregeraOrgKvDom(data, 60, 10, 'do');
        expect(doRes.orgKvDom).toHaveLength(0);
        expect(doRes.orgIckeKv).toHaveLength(1);
        expect(doRes.orgIckeKv[0].klass).toBe('blandad');
        const scbRes = aggregeraOrgKvDom(data, 60, 10, 'scb');
        expect(scbRes.orgKvDom).toHaveLength(1);
        expect(scbRes.orgIckeKv).toHaveLength(0);
    });

    it('separerar samma AID i olika BAS', () => {
        const data = [
            ...orgRows({ aid: '5301', bas: 'A', kvLons: [25000, 26000, 27000], maLons: [] }),
            ...orgRows({ aid: '5301', bas: 'B', kvLons: [31000, 32000, 33000], maLons: [] })
        ];
        const { orgKvDom, antalAidxBas } = aggregeraOrgKvDom(data, 60);
        expect(antalAidxBas).toBe(2);
        expect(orgKvDom.map(g => g.bas).sort()).toEqual(['A', 'B']);
    });

    it('räknar grupper med n < K i diagnostiken (men inkluderar dem)', () => {
        const data = orgRows({ aid: '5301', bas: 'B', kvLons: [30000, 31000, 32000], maLons: [] }); // n=3 < 10
        const { orgKvDom, kvDomMedNLessThanK } = aggregeraOrgKvDom(data, 60, 10);
        expect(orgKvDom).toHaveLength(1);            // INTE maskerad
        expect(kvDomMedNLessThanK).toBe(1);
    });

    it('ignorerar rader utan lön eller bas', () => {
        const data = [
            { aid: '5301', bas: 'B', lon: 0, kon: 'kvinna' },
            { aid: '5301', bas: '', lon: 30000, kon: 'kvinna' },
            { aid: '', bas: 'B', lon: 30000, kon: 'kvinna' }
        ];
        const { orgKvDom, antalAidxBas } = aggregeraOrgKvDom(data, 60);
        expect(antalAidxBas).toBe(0);
        expect(orgKvDom).toHaveLength(0);
    });
});

// ===================================================================
describe('klassificeraStatistik — Steg 2 klassificering', () => {
    it('använder lokal könsdata före den nationella reserven', () => {
        const stat = [statRow({ aid: '2051', bas: 'B', median: 38000, andelKv: 30, aidFull: '2051 Ingenjör' })];
        const { statIckeKv, klassKalla } = klassificeraStatistik(stat, nationellStub);
        expect(statIckeKv).toHaveLength(1);
        expect(statIckeKv[0].källa).toBe('lokal');
        expect(klassKalla.lokal).toBe(1);
        expect(klassKalla).toEqual({ lokal: 1, nationell: 0 });
    });

    it('faller tillbaka på den nationella reserven när lokal könsdata saknas', () => {
        const stat = [statRow({ aid: '2051', bas: 'B', median: 38000, andelKv: null, aidFull: '2051 Ingenjör' })];
        const { statIckeKv, klassKalla } = klassificeraStatistik(stat, nationellStub);
        expect(statIckeKv).toHaveLength(1);                 // prefix 20 → 20% kv → icke-kv
        expect(statIckeKv[0].källa).toBe('nationell');
        expect(klassKalla).toEqual({ lokal: 0, nationell: 1 });
    });

    it('statistikrad med 45 % kvinnor blir jämförelsekandidat med klassen blandad (ADR-60)', () => {
        const stat = [statRow({ aid: '3000', bas: 'B', median: 35000, andelKv: 45 })];
        const { statIckeKv, statByBas, klass } = klassificeraStatistik(stat, nationellStub);
        expect(statIckeKv).toHaveLength(1);
        expect(statIckeKv[0].klass).toBe('blandad');
        expect(statByBas.get('B')).toHaveLength(1);
        expect(klass.blandat).toBe(1);   // räknas fortfarande för diagnostiken
        expect(klass.ickeKv).toBe(1);    // alla jämförelsekandidater
    });

    it('statistikrad med exakt 60 %: kandidat med *Mer än 60 %*, kvinnodominerad med *60 % eller mer*', () => {
        const stat = [statRow({ aid: '3000', bas: 'B', median: 35000, andelKv: 60 })];
        expect(klassificeraStatistik(stat, nationellStub, { definition: 'do' }).statIckeKv).toHaveLength(1);
        const scb = klassificeraStatistik(stat, nationellStub, { definition: 'scb' });
        expect(scb.statIckeKv).toHaveLength(0);
        expect(scb.klass.kvDom).toBe(1);
    });

    it('klassar mer än 60 % som kvinnodominerat (skippas)', () => {
        const stat = [statRow({ aid: '5301', bas: 'B', median: 31000, andelKv: 80 })];
        const { statIckeKv, klass } = klassificeraStatistik(stat, nationellStub);
        expect(statIckeKv).toHaveLength(0);
        expect(klass.kvDom).toBe(1);
    });

    it('räknar oklassificerade när varken lokal könsdata eller den nationella reserven ger svar', () => {
        const stat = [statRow({ aid: '4444', bas: 'B', median: 35000, andelKv: null })];
        const { statIckeKv, klass } = klassificeraStatistik(stat, nationellStub);   // prefix 44 → null
        expect(statIckeKv).toHaveLength(0);
        expect(klass.oklassificerad).toBe(1);
    });

    it('hoppar över yrkesfamiljerubriker (icke-numeriskt AID) och median ≤ 0', () => {
        const stat = [
            statRow({ aid: '5 Vård', bas: 'B', median: 30000, andelKv: 20 }),
            statRow({ aid: '2051', bas: 'B', median: 0, andelKv: 20 })
        ];
        const { statIckeKv } = klassificeraStatistik(stat, nationellStub);
        expect(statIckeKv).toHaveLength(0);
    });
});

// ===================================================================
describe('byggPar — Steg 3 parbygge (v4 intern/extern)', () => {
    const orgKvDom = [
        { aid: '5301', bas: 'B', label: 'Undersköterska', n: 20, nKv: 16, kvinnoPct: 80, median: 30000, lons: Array(20).fill(30000) }
    ];
    const tomMap = () => new Map();

    it('flaggar externt par där statistikens median > org-median inom samma BAS', () => {
        const ext = statMap([{ aid: '2051', bas: 'B', label: 'Ingenjör', median: 38000, kvAndel: 25, källa: 'lokal' }]);
        const { pairs, jämförelse } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].gapKr).toBe(8000);
        expect(pairs[0].gapPct).toBeCloseTo(26.6667, 3);
        expect(pairs[0].jamforKalla).toBe('extern');
        expect(jämförelse.statHögre).toBe(1);
        expect(jämförelse.externaPar).toBe(1);
        expect(jämförelse.basMedExternFallback).toBe(1);
    });

    it('ett par exakt på minGap räknas (5 800 / 20 000 = 29 %, som med division först blir 28,999…)', () => {
        const org = [{ ...orgKvDom[0], median: 20000, lons: Array(20).fill(20000) }];
        const ext = statMap([{ aid: '2051', bas: 'B', median: 25800, kvAndel: 25, källa: 'lokal' }]);
        const { pairs } = byggPar(org, tomMap(), ext, { minGap: 29, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].gapPct).toBe(29);
    });

    it('prioriterar internt jämförelseyrke framför statistiken i samma BAS', () => {
        const intern = orgIckeKvPerBas([
            { aid: '7001', bas: 'B', label: 'Tekniker', n: 12, nKv: 2, kvinnoPct: 16.7, median: 35000, lons: Array(12).fill(35000) }
        ]);
        const ext = statMap([{ aid: '2051', bas: 'B', median: 38000, kvAndel: 25, källa: 'lokal' }]);
        const { pairs, jämförelse } = byggPar(orgKvDom, intern, ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].jamforKalla).toBe('intern');
        expect(pairs[0].maAid).toBe('7001');
        expect(pairs[0].maN).toBe(12);
        expect(jämförelse.internaPar).toBe(1);
        expect(jämförelse.externaPar).toBe(0);
        expect(jämförelse.basMedExternFallback).toBe(0);
    });

    it('faller tillbaka på statistiken i BAS som saknar internt jämförelseyrke', () => {
        const org2 = [
            { aid: '5301', bas: 'B', label: 'Usk', n: 20, nKv: 16, kvinnoPct: 80, median: 30000, lons: Array(20).fill(30000) },
            { aid: '5302', bas: 'C', label: 'Vårdbiträde', n: 10, nKv: 9, kvinnoPct: 90, median: 28000, lons: Array(10).fill(28000) }
        ];
        const intern = orgIckeKvPerBas([
            { aid: '7001', bas: 'B', label: 'Tekniker', n: 12, nKv: 2, kvinnoPct: 16.7, median: 35000, lons: Array(12).fill(35000) }
        ]); // bara BAS B
        const ext = statMap([{ aid: '2051', bas: 'C', median: 40000, kvAndel: 25, källa: 'lokal' }]); // bara BAS C
        const { pairs, jämförelse } = byggPar(org2, intern, ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(2);
        const internt = pairs.find(p => p.kvBas === 'B');
        const externt = pairs.find(p => p.kvBas === 'C');
        expect(internt.jamforKalla).toBe('intern');
        expect(externt.jamforKalla).toBe('extern');
        expect(jämförelse.internaPar).toBe(1);
        expect(jämförelse.externaPar).toBe(1);
        expect(jämförelse.basMedExternFallback).toBe(1);
    });

    it('utesluter par där jämförelseyrket ≤ organisationens', () => {
        const ext = statMap([{ aid: '2051', bas: 'B', median: 29000, kvAndel: 25, källa: 'lokal' }]);
        const { pairs, jämförelse } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(0);
        expect(jämförelse.statLägreEllerLika).toBe(1);
    });

    it('utesluter par i andra BAS-intervall', () => {
        const ext = statMap([{ aid: '2051', bas: 'C', median: 45000, kvAndel: 25, källa: 'lokal' }]);
        const { pairs, jämförelse } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(0);
        expect(jämförelse.gemensammaBas).toBe(0);
    });

    // 8 av 10 kvinnor hos organisationen (kvinnodominerad), 50 % i statistiken (blandad): samma kod får inte bli par.
    const egenKod = () => aggregeraOrgKvDom(orgRows({ aid: '111111', bas: 'C', label: 'Yrke A',
        kvLons: Array(8).fill(30000), maLons: Array(2).fill(30000) }), KVINNO_TROSKEL_STANDARD).orgKvDom;

    it('statistikens rad för samma AID-kod blir inte jämförelseyrke; en annan kod i intervallet blir det', () => {
        const { statByBas } = klassificeraStatistik([
            statRow({ aid: '111111', bas: 'C', median: 36000, andelKv: 50 }),
            statRow({ aid: '222222', bas: 'C', median: 38000, andelKv: 30 })
        ], nationellStub);
        expect(statByBas.get('C').map(r => r.aid).sort()).toEqual(['111111', '222222']);   // båda är kandidater i statistiken
        const { pairs, jämförelse } = byggPar(egenKod(), tomMap(), statByBas, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs.map(p => p.maAid)).toEqual(['222222']);
        expect(pairs.some(p => p.maAid === p.kvAid)).toBe(false);
        expect(jämförelse.möjligaPar).toBe(1);
        expect(jämförelse.basMedExternFallback).toBe(1);
    });

    it('är samma AID-kod den enda raden i statistikens intervall bildas inget par och ingen reserv räknas', () => {
        const { statByBas } = klassificeraStatistik([statRow({ aid: '111111', bas: 'C', median: 36000, andelKv: 50 })], nationellStub);
        const { pairs, jämförelse } = byggPar(egenKod(), tomMap(), statByBas, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(0);
        expect(jämförelse.möjligaPar).toBe(0);
        expect(jämförelse.externaPar).toBe(0);
        expect(jämförelse.basMedExternFallback).toBe(0);
    });

    it('filtrerar bort par under min-gap-tröskeln', () => {
        const ext = statMap([{ aid: '2051', bas: 'B', median: 30600, kvAndel: 25, källa: 'lokal' }]); // 2% gap
        const { pairs } = byggPar(orgKvDom, tomMap(), ext, { minGap: 5, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(0);
    });

    it('sorterar fallande på gapPct och respekterar topN', () => {
        const ext = statMap([
            { aid: '2051', bas: 'B', median: 33000, kvAndel: 25, källa: 'lokal' }, // 10%
            { aid: '2052', bas: 'B', median: 39000, kvAndel: 25, källa: 'lokal' }, // 30%
            { aid: '2053', bas: 'B', median: 36000, kvAndel: 25, källa: 'lokal' }  // 20%
        ]);
        const { pairs } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 2, rng: makeRng() });
        expect(pairs).toHaveLength(2);
        expect(pairs[0].maAid).toBe('2052');   // störst gap först
        expect(pairs[1].maAid).toBe('2053');
    });

    it('räknar alla par före topN-urvalet: totalt, varav över direktivnivån 5 % (ADR-61)', () => {
        const ext = statMap([
            { aid: '2051', bas: 'B', median: 30600, kvAndel: 25, källa: 'lokal' }, // 2 %: kvinnodominerade yrket 98 % av jämförelseyrket
            { aid: '2052', bas: 'B', median: 39000, kvAndel: 25, källa: 'lokal' }, // 30 %
            { aid: '2053', bas: 'B', median: 36000, kvAndel: 25, källa: 'lokal' }  // 20 %
        ]);
        const { pairs, antal } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 2, rng: makeRng() });
        expect(pairs).toHaveLength(2);
        expect(antal.totalt).toBe(3);
        expect(antal.overDirektiv).toBe(2);
        expect(antal.sakra).toBeGreaterThanOrEqual(0);
        expect(byggPar([], tomMap(), ext, {}).antal).toEqual({ totalt: 0, overDirektiv: 0, sakra: 0 });
    });

    it('sätter påverkansindex = |gap| × n_organisation', () => {
        const ext = statMap([{ aid: '2051', bas: 'B', median: 38000, kvAndel: 25, källa: 'lokal' }]);
        const { pairs } = byggPar(orgKvDom, tomMap(), ext, { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs[0].allvarsindex).toBe(8000 * 20);
    });

    it('beräknar gapCI på varje par (intern → diff-bootstrap, extern → konstant-bootstrap)', () => {
        const intern = orgIckeKvPerBas([
            { aid: '7001', bas: 'B', label: 'Tekniker', n: 12, nKv: 2, kvinnoPct: 16.7, median: 35000, lons: Array(12).fill(35000) }
        ]);
        const { pairs } = byggPar(orgKvDom, intern, new Map(), { minGap: 0, topN: 100, rng: makeRng() });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].gapCI).not.toBeNull();
        expect(pairs[0].gapCI.lo).toBeLessThanOrEqual(pairs[0].gapCI.hi);
    });
});

// ===================================================================
describe('[B5.3] likvardighetsparUr — full pipeline (v4)', () => {
    it('end-to-end: internt jämförelseyrke är primärt över jämförelsestatistiken', () => {
        const rng = makeRng();
        const data = [
            ...orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
                kvLons: Array(16).fill(30000), maLons: Array(4).fill(30000) }),   // 80% kv, n=20
            ...orgRows({ aid: '7001', bas: 'B', label: 'Tekniker',
                kvLons: Array(2).fill(36000), maLons: Array(10).fill(36000) })     // 16.7% kv → intern jämf
        ];
        const statistik = [
            statRow({ aid: '2051', bas: 'B', median: 99000, andelKv: 25, aidFull: '2051 Ingenjör' })
        ];
        const res = likvardighetsparUr({ data, statistik, nationellKlass: nationellStub,
            opts: { kvinnoTrosholdPct: 60, minGapPct: 5, topN: 100, rng } });
        expect(res.orgKvDom).toHaveLength(1);
        expect(res.orgIckeKv).toHaveLength(1);
        expect(res.pairs).toHaveLength(1);
        expect(res.pairs[0].jamforKalla).toBe('intern');     // intern vinner, INTE 2051
        expect(res.pairs[0].maAid).toBe('7001');
        expect(res.diagnostik.organisation.ickeKvFunna).toBe(1);
        expect(res.diagnostik.jämförelse.internaPar).toBe(1);
    });

    it('använder statistiken som reserv när organisationen saknar internt jämförelseyrke', () => {
        const rng = makeRng();
        const data = orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
            kvLons: Array(16).fill(30000), maLons: Array(4).fill(30000) });   // bara kv-dom, inga interna
        const statistik = [
            statRow({ aid: '2051', bas: 'B', median: 38000, andelKv: 25, aidFull: '2051 Ingenjör' }),
            statRow({ aid: '7000', bas: 'B', median: 41000, andelKv: 75, aidFull: '7000 Chef' })  // kv-dom → skippas
        ];
        const res = likvardighetsparUr({ data, statistik, nationellKlass: nationellStub,
            opts: { kvinnoTrosholdPct: 60, minGapPct: 5, topN: 100, rng } });
        expect(res.orgIckeKv).toHaveLength(0);
        expect(res.statIckeKv).toHaveLength(1);
        expect(res.pairs).toHaveLength(1);
        expect(res.pairs[0].jamforKalla).toBe('extern');
        expect(res.pairs[0].maAid).toBe('2051');
        expect(res.diagnostik.jämförelse.externaPar).toBe(1);
        expect(res.diagnostik.jämförelse.basMedExternFallback).toBe(1);
    });

    it('ett jämförelseyrke klassat ur den nationella reserven får källan nationell, inte SCB', () => {
        const data = orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
            kvLons: Array(16).fill(30000), maLons: Array(4).fill(30000) });
        const statistik = [statRow({ aid: '2051', bas: 'B', median: 38000, andelKv: null, aidFull: '2051 Ingenjör' })];
        const res = likvardighetsparUr({ data, statistik, nationellKlass: nationellStub,
            opts: { kvinnoTrosholdPct: 60, minGapPct: 5, topN: 100, rng: makeRng() } });
        expect(res.pairs).toHaveLength(1);
        expect(res.pairs[0].maKlassKort).toBe('nationell');
        expect(res.pairs[0].maKvAndel).toBe(20);
        expect(res.diagnostik.statistik.klassKalla).toEqual({ lokal: 0, nationell: 1 });
        expect(JSON.stringify(res.pairs[0])).not.toMatch(/SCB|Scb|scb/);
    });

    it('ger tomt resultat utan jämförbara BAS-intervall', () => {
        const data = orgRows({ aid: '5301', bas: 'A', kvLons: Array(12).fill(28000), maLons: [] });
        const statistik = [statRow({ aid: '2051', bas: 'C', median: 40000, andelKv: 20 })];
        const res = likvardighetsparUr({ data, statistik, nationellKlass: nationellStub });
        expect(res.pairs).toHaveLength(0);
        expect(res.diagnostik.jämförelse.gemensammaBas).toBe(0);
    });
});

// ===================================================================
describe('bootstrapMedianskillnadKr', () => {
    it('returnerar null vid för få observationer', () => {
        expect(bootstrapMedianskillnadKr([1, 2], [1, 2, 3], 100)).toBeNull();
    });

    it('ger ett intervall som omsluter den sanna medianskillnaden', () => {
        const kv = Array.from({ length: 50 }, (_, i) => 28000 + i * 50);
        const ma = Array.from({ length: 50 }, (_, i) => 33000 + i * 50);
        const ci = bootstrapMedianskillnadKr(kv, ma, 500);
        expect(ci).not.toBeNull();
        expect(ci.lo).toBeLessThanOrEqual(ci.hi);
        expect(ci.hi).toBeGreaterThan(0);   // ma tjänar mer
    });

    it('är deterministisk med injicerad RNG', () => {
        const kv = [10, 20, 30, 40, 50], ma = [60, 70, 80, 90, 100];
        const a = bootstrapMedianskillnadKr(kv, ma, 200, makeRng());
        const b = bootstrapMedianskillnadKr(kv, ma, 200, makeRng());
        expect(a).toEqual(b);
    });
});

describe('bootstrapMedianMotKonstantKr', () => {
    it('returnerar null vid för få observationer eller ogiltig konstant', () => {
        expect(bootstrapMedianMotKonstantKr([1, 2], 30000, 100)).toBeNull();
        expect(bootstrapMedianMotKonstantKr([1, 2, 3], 0, 100)).toBeNull();
    });

    it('positiv differens när konstanten ligger över urvalets median', () => {
        const org = Array.from({ length: 30 }, () => 30000);
        const ci = bootstrapMedianMotKonstantKr(org, 38000, 300, makeRng());
        expect(ci).not.toBeNull();
        expect(ci.lo).toBe(8000);   // konstant 38000 − median 30000
        expect(ci.hi).toBe(8000);
    });
});

// Referensen: den tidigare algoritmen, där varje dragning sorteras för medianen, med dragningarna ur de stigande
// sorterade lönerna (ADR-86) och symmetriska percentilindex. Den nya funktionen tar medianen ur en rangräkning och ska
// ge exakt samma intervall med samma rng.
function refMedian(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const sorterad = a => [...a].sort((x, y) => x - y);
const refIntervall = d => { const svans = Math.floor(d.length * 0.025); return { lo: d[svans], hi: d[d.length - 1 - svans] }; };
function refDiffKr(kvLons0, maLons0, B, rng) {
    const kvLons = sorterad(kvLons0), maLons = sorterad(maLons0);
    const diffs = new Array(B);
    const kvN = kvLons.length, maN = maLons.length;
    for (let b = 0; b < B; b++) {
        const sKv = new Array(kvN), sMa = new Array(maN);
        for (let i = 0; i < kvN; i++) sKv[i] = kvLons[(rng() * kvN) | 0];
        for (let i = 0; i < maN; i++) sMa[i] = maLons[(rng() * maN) | 0];
        diffs[b] = refMedian(sMa) - refMedian(sKv);
    }
    diffs.sort((a, b) => a - b);
    return refIntervall(diffs);
}
function refVsConstantKr(orgLons0, constMedian, B, rng) {
    const orgLons = sorterad(orgLons0), n = orgLons.length;
    const diffs = new Array(B);
    for (let b = 0; b < B; b++) {
        const sample = new Array(n);
        for (let i = 0; i < n; i++) sample[i] = orgLons[(rng() * n) | 0];
        diffs[b] = constMedian - refMedian(sample);
    }
    diffs.sort((a, b) => a - b);
    return refIntervall(diffs);
}
// Syntetiska löner: deterministiska, osorterade, med en del lika värden.
const loner = (n, s) => Array.from({ length: n }, (_, i) => 25000 + Math.round(((i * 7919 + s) % 1000) * 15 + (i % 13) * 3));

describe('bootstrapmedianen ur rangräkning ger samma intervall som sortering', () => {
    const fall = [
        ['n = 3 mot 3', loner(3, 1), loner(3, 2)],
        ['udda mot jämnt n', loner(11, 1), loner(4, 2)],
        ['jämnt mot udda n', loner(10, 3), loner(7, 4)],
        ['många lika löner', [30000, 30000, 30000, 31000, 31000, 29000, 30000, 30000], [33000, 33000, 34000, 33000, 33000, 33000]],
        ['alla lika', Array(9).fill(30000), Array(6).fill(35000)],
        ['decimaler', [30000.5, 29999.25, 30001.75, 30000.5, 30002], [33000.1, 32999.9, 33000.3, 33000.1]],
        ['stora grupper', loner(860, 5), loner(401, 6)]
    ];
    for (const [namn, kv, ma] of fall) {
        it(`bootstrapMedianskillnadKr: ${namn}`, () => {
            expect(bootstrapMedianskillnadKr(kv, ma, 1000, slumpFor(kv, ma))).toEqual(refDiffKr(kv, ma, 1000, slumpFor(kv, ma)));
            expect(bootstrapMedianskillnadKr(kv, ma, 200, makeRng())).toEqual(refDiffKr(kv, ma, 200, makeRng()));
        });
        it(`bootstrapMedianMotKonstantKr: ${namn}`, () => {
            expect(bootstrapMedianMotKonstantKr(kv, 38000, 1000, slumpFor(kv, [38000]))).toEqual(refVsConstantKr(kv, 38000, 1000, slumpFor(kv, [38000])));
            expect(bootstrapMedianMotKonstantKr(ma, 31000, 200, makeRng())).toEqual(refVsConstantKr(ma, 31000, 200, makeRng()));
        });
    }

    it('lönerna som skickas in ändras inte', () => {
        const kv = loner(11, 1), ma = loner(8, 2);
        const kvKopia = kv.slice(), maKopia = ma.slice();
        bootstrapMedianskillnadKr(kv, ma, 100, makeRng());
        bootstrapMedianMotKonstantKr(kv, 38000, 100, makeRng());
        expect(kv).toEqual(kvKopia);
        expect(ma).toEqual(maKopia);
    });

    // Vakten för prestandan: 2 000 + 1 000 löner med B = 1 000 tog omkring 340 ms när varje dragning
    // sorterades och tar omkring 20 ms med rangräkningen. Gränsen är generös (200 ms) så att en maskin under
    // full last inte fäller testet (det tog 107–110 ms när flera sviter kördes samtidigt), men den ser
    // fortfarande en återgång till sortering.
    it('2 000 + 1 000 löner med B = 1 000 tar under 200 ms', () => {
        const kv = loner(2000, 7), ma = loner(1000, 8);
        bootstrapMedianskillnadKr(kv.slice(0, 50), ma.slice(0, 50), 50, makeRng());   // uppvärmning av JIT
        const t0 = performance.now();
        const ci = bootstrapMedianskillnadKr(kv, ma, 1000, slumpFor(kv, ma));
        const ms = performance.now() - t0;
        expect(ci).not.toBeNull();
        expect(ms).toBeLessThan(200);
    });
});

describe('konstanter', () => {
    it('exponerar trösklar', () => {
        expect(KVINNO_TROSKEL_STANDARD).toBe(60);
    });
});

// ===================================================================
describe('byggParPoang — arbetsvärdering som krav-proxy', () => {
    // Kvinnodominerat yrke med LÄGRE lön, jämförelseyrke i ANNAN BAS men
    // likvärdiga krav enligt poäng → ska paras (BAS-läge skulle missa det).
    const kv = [{ aid: '5301', bas: 'B', label: 'Undersköterska', n: 10, nKv: 8,
        kvinnoPct: 80, median: 30000, lons: [29000, 30000, 31000] }];
    const internIckeKv = [{ aid: '4100', bas: 'D', label: 'Tekniker', n: 9, nKv: 1,
        kvinnoPct: 11, median: 34000, lons: [33000, 34000, 35000] }];

    it('parar kvinnodominerat mot likvärdigt (poäng inom band) i annan BAS', () => {
        const poang = new Map([['5301|B', 100], ['4100|D', 100]]);   // lika poäng
        const { pairs, jämförelse } = byggParPoang(kv, internIckeKv, poang,
            { rng: makeRng(), bandPct: 5 });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].maAid).toBe('4100');
        expect(pairs[0].maBas).toBe('D');           // korsar BAS-gräns
        expect(pairs[0].kvPoang).toBe(100);
        expect(pairs[0].maPoang).toBe(100);
        expect(jämförelse.kravProxy).toBe('poäng');
        expect(jämförelse.internaPar).toBe(1);
    });

    it('exkluderar jämförelseyrke med HÖGRE krav (poäng över bandet)', () => {
        const poang = new Map([['5301|B', 100], ['4100|D', 130]]);  // 130 > 100*1.05
        const { pairs } = byggParPoang(kv, internIckeKv, poang, { rng: makeRng(), bandPct: 5 });
        expect(pairs).toHaveLength(0);
    });

    it('inkluderar jämförelseyrke med LÄGRE krav (lägre poäng) och högre lön', () => {
        const poang = new Map([['5301|B', 100], ['4100|D', 70]]);   // lägre krav, högre lön
        const { pairs } = byggParPoang(kv, internIckeKv, poang, { rng: makeRng(), bandPct: 5 });
        expect(pairs).toHaveLength(1);
    });

    it('räknar kv-dom yrken utan poäng som kvUtanPoang', () => {
        const poang = new Map([['4100|D', 100]]);   // saknar 5301
        const { pairs, jämförelse } = byggParPoang(kv, internIckeKv, poang, { rng: makeRng() });
        expect(pairs).toHaveLength(0);
        expect(jämförelse.kvUtanPoang).toBe(1);
    });

    it('likvardighetsparUr väljer poäng-läge när poangByKey finns', () => {
        const data = [
            ...orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
                kvLons: [29000, 30000, 31000, 30000, 30000, 30000, 30000, 30000], maLons: [30000, 30000] }),
            ...orgRows({ aid: '4100', bas: 'D', label: 'Tekniker',
                kvLons: [34000], maLons: [33000, 34000, 35000, 34000, 34000, 34000, 34000, 34000, 34000] })
        ];
        const poangByKey = new Map([['5301|B', 100], ['4100|D', 100]]);
        const res = likvardighetsparUr({ data, statistik: [], nationellKlass: nationellStub,
            opts: { poangByKey, poangBandPct: 5, rng: makeRng() } });
        expect(res.diagnostik.jämförelse.kravProxy).toBe('poäng');
        expect(res.pairs.length).toBe(1);
        expect(res.pairs[0].maAid).toBe('4100');
    });

    // ADR-76: poängläget jämför bara med organisationens egna jämförelseetiketter. Statistikens rader har inga egna
    // poäng: en rad får inte poäng ur lönefilens tabell när organisationen har samma AID|BAS, eftersom etiketten då
    // oftast jämförs med sig själv i statistiken.
    it('jämförelsestatistiken ger inga par i poängläget, inte heller en rad med poäng ur lönefilens tabell', () => {
        const data = orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
            kvLons: [29000, 30000, 31000, 30000, 30000, 30000, 30000, 30000], maLons: [30000, 30000] });
        const statistik = [
            statRow({ aid: '5301', bas: 'B', median: 40000, andelKv: 50 }),   // samma AID|BAS: poäng ur lönefilens tabell
            statRow({ aid: '2001', bas: 'B', median: 40000, andelKv: 20 })    // ingen poäng i tabellen
        ];
        const poangByKey = new Map([['5301|B', 100]]);
        const res = likvardighetsparUr({ data, statistik, nationellKlass: nationellStub,
            opts: { poangByKey, poangBandPct: 5, rng: makeRng() } });
        expect(res.statIckeKv).toHaveLength(2);
        expect(res.pairs).toHaveLength(0);
        expect(res.diagnostik.jämförelse.externaPar).toBe(0);
        expect(res.diagnostik.jämförelse.basMedExternFallback).toBe(0);
    });

    it('faller tillbaka på BAS-läge utan poangByKey (oförändrat)', () => {
        const data = orgRows({ aid: '5301', bas: 'B', label: 'Undersköterska',
            kvLons: [29000, 30000, 31000], maLons: [30000] });
        const res = likvardighetsparUr({ data, statistik: [], nationellKlass: nationellStub,
            opts: { rng: makeRng() } });
        expect(res.diagnostik.jämförelse.kravProxy).toBe('bas');
    });
});

describe('lägre krav, högre lön', () => {
    const grupp = (aid, bas, kv, ma, lon) => [
        ...Array.from({ length: kv }, (_, i) => ({ aid, bas, lon: lon + i, kon: 'kvinna', yrkeLabel: `Yrke ${aid}` })),
        ...Array.from({ length: ma }, (_, i) => ({ aid, bas, lon: lon + i, kon: 'man', yrkeLabel: `Yrke ${aid}` })),
    ];
    const rng = () => 0.5;
    const kor = (data, opts = {}) => likvardighetsparUr({ data, opts: { rng, B: 50, ...opts } });

    it('par mot icke-kvinnodominerat yrke i lägre BAS med högre median', () => {
        const r = kor([...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'C', 2, 18, 34000)]);
        expect(r.lagreKrav).toHaveLength(1);
        const p = r.lagreKrav[0];
        expect(p).toMatchObject({ kvAid: '100', kvBas: 'E', maAid: '200', maBas: 'C', basSteg: 2, jamforKalla: 'intern' });
        expect(p.gapKr).toBeGreaterThan(0);
        expect(p.gapCI).not.toBeNull();
    });
    it('samma BAS, högre BAS och lägre eller lika median ger inget par', () => {
        expect(kor([...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'E', 2, 18, 34000)]).lagreKrav).toEqual([]);
        expect(kor([...grupp('100', 'C', 18, 2, 30000), ...grupp('200', 'E', 2, 18, 34000)]).lagreKrav).toEqual([]);
        expect(kor([...grupp('100', 'E', 18, 2, 34000), ...grupp('200', 'C', 2, 18, 30000)]).lagreKrav).toEqual([]);
        expect(kor([...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'C', 2, 18, 30000)]).lagreKrav).toEqual([]);
    });
    it('minGapPct gäller', () => {
        const d = [...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'C', 2, 18, 31000)];   // ~3,3 %
        expect(kor(d, { minGapPct: 5 }).lagreKrav).toEqual([]);
        expect(kor(d, { minGapPct: 3 }).lagreKrav).toHaveLength(1);
    });
    it('BAS-ordningen är fast: ett basRang i opts ignoreras (se §6 i likvardighetsmodellen.md)', () => {
        const d = [...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'C', 2, 18, 34000)];
        expect(kor(d, { basRang: { C: 5, E: 3 } }).lagreKrav[0].basSteg).toBe(2);
    });
    it('sortering: störst skillnad först, sedan fler BAS-steg', () => {
        const d = [...grupp('100', 'F', 18, 2, 30000), ...grupp('200', 'D', 2, 18, 33000), ...grupp('300', 'B', 2, 18, 36000)];
        expect(kor(d).lagreKrav.map(p => p.maAid)).toEqual(['300', '200']);
    });
    it('poängläget: lagreKrav är tom', () => {
        const d = [...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'C', 2, 18, 34000)];
        const poangByKey = new Map([['100', 50], ['200', 40]]);
        expect(kor(d, { poangByKey }).lagreKrav).toEqual([]);
    });
    it('utan poäng: ett par i samma BAS-intervall och ett med lägre krav', () => {
        const d = [...grupp('100', 'E', 18, 2, 30000), ...grupp('200', 'E', 2, 18, 33000), ...grupp('300', 'C', 2, 18, 36000)];
        const r = kor(d);
        expect(r.pairs.map(p => [p.kvAid, p.maAid])).toEqual([['100', '200']]);
        expect(r.lagreKrav.map(p => [p.kvAid, p.maAid])).toEqual([['100', '300']]);
    });
    it('byggParLagreKrav direkt: kvinnodominerat yrke i lägsta BAS ger inga par', () => {
        const f = [{ aid: '1', bas: 'A', label: 'x', n: 20, nKv: 18, kvinnoPct: 90, median: 30000, lons: [30000] }];
        const g = [{ aid: '2', bas: 'A', label: 'y', n: 20, nKv: 2, kvinnoPct: 10, median: 40000, lons: [40000] }];
        expect(byggParLagreKrav(f, g, { rang: b => b.charCodeAt(0), rng })).toEqual([]);
    });
});

describe('lägre krav: konfidensintervall bara för de par som behålls', () => {
    it('topN = 1 kostar lika många slumptal som en enda kandidat', () => {
        const g = (aid, bas, median, n = 12) => ({ aid, bas, label: aid, n, nKv: bas === 'E' ? n : 0, kvinnoPct: bas === 'E' ? 100 : 0, median, lons: Array.from({ length: n }, (_, i) => median + i) });
        const kv = [g('K', 'E', 30000)];
        const ma = [g('M1', 'C', 40000), g('M2', 'B', 38000), g('M3', 'A', 36000)];
        let anrop = 0; const rng = () => { anrop++; return 0.5; };
        byggParLagreKrav(kv, ma, { rang: b => b.charCodeAt(0), topN: 1, B: 20, rng });
        const medTopp1 = anrop; anrop = 0;
        byggParLagreKrav(kv, [ma[0]], { rang: b => b.charCodeAt(0), topN: 1, B: 20, rng });
        expect(medTopp1).toBe(anrop);
    });
});

describe('basRangordning: BAS-steg i bokstäver (se §6 i likvardighetsmodellen.md)', () => {
    it('A=1 och B → D är två steg även när C saknas', async () => {
        const { basRangordning } = await import('../src/lib/likvardighet.js');
        const rang = basRangordning(['A', 'B', 'D', 'E']);
        expect(rang('A')).toBe(1);
        expect(rang('D') - rang('B')).toBe(2);
        expect(rang('j')).toBe(10);
    });
    it('hela alfabetet A–Z har fast rang, också efter J', async () => {
        const { basRangordning } = await import('../src/lib/likvardighet.js');
        const rang = basRangordning(['K', 'Z', 'Ö']);
        expect(rang('K')).toBe(11);
        expect(rang('Z')).toBe(26);
        expect(rang('Ö')).toBeGreaterThan(100);   // inte en bokstav i A–Z: läggs efter bokstäverna
    });
});

// ===================================================================
describe('[B5.4] aldersjusteradSkillnad — jämförelseyrkets lön omräknad till den kvinnodominerade gruppens åldrar', () => {
    // Samma lönekurva i båda yrkena: lön = 20 000 × exp(0,02 × ålder). Skillnaden i rå median
    // beror då helt på att yrkena har olika åldrar.
    const kurva = alder => 20000 * Math.exp(0.02 * alder);
    const yrke = (aldrar, lonFn = kurva) => aldrar.map(alder => ({ lon: lonFn(alder), alder }));
    const unga = [24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35];
    const aldre = [45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56];
    const råPct = (kv, ma) => { const m = a => { const x = a.map(r => r.lon).sort((p, q) => p - q); return (x[x.length / 2 - 1] + x[x.length / 2]) / 2; }; return (m(ma) - m(kv)) / m(kv) * 100; };

    it('ung kvinnodominerad grupp mot äldre jämförelseyrke med samma lönekurva: rå skillnad > 0 men justerad ≈ 0', () => {
        const kv = yrke(unga), ma = yrke(aldre);
        expect(råPct(kv, ma)).toBeGreaterThan(30);
        const j = aldersjusteradSkillnad(kv, ma, { golv: 10 });
        expect(j).not.toBeNull();
        expect(j.metod).toBe('alder');
        expect(Math.abs(j.gapPct)).toBeLessThan(0.01);
        expect(Math.abs(j.gapKr)).toBeLessThan(5);
        expect(Math.abs(j.medianJusterad - kurva(29.5))).toBeLessThan(5);   // medianen av två prediktioner, inte kurvan mitt emellan
    });

    it('samma åldersfördelning: justerad ≈ rå', () => {
        const kv = yrke(unga), ma = yrke(unga, a => kurva(a) * 1.1);   // 10 % högre vid varje ålder
        const j = aldersjusteradSkillnad(kv, ma, { golv: 10 });
        expect(j).not.toBeNull();
        expect(j.gapPct).toBeCloseTo(råPct(kv, ma), 3);
        expect(j.gapPct).toBeCloseTo(10, 3);
    });

    it('för litet jämförelseyrke (under golvet) ger null; för liten åldersspridning ger null', () => {
        const kv = yrke(unga);
        expect(aldersjusteradSkillnad(kv, yrke(aldre.slice(0, 9)), { golv: 10 })).toBeNull();
        expect(aldersjusteradSkillnad(kv, yrke(aldre.slice(0, 9)), { golv: 9 })).not.toBeNull();
        expect(aldersjusteradSkillnad(kv, yrke([40, 41, 42, 43, 44, 40, 41, 42, 43, 44, 40, 41]), { golv: 10 })).toBeNull();
        expect(aldersjusteradSkillnad(kv, yrke(aldre).map(r => ({ lon: r.lon })), { golv: 10 })).toBeNull();   // åldrar saknas
        expect(aldersjusteradSkillnad([], yrke(aldre), { golv: 10 })).toBeNull();
    });

    it('byggPar fyller fältet på interna par och sätter null på externa; medelåldrar följer med', () => {
        const rows = [];
        unga.forEach(alder => rows.push({ aid: '5301', bas: 'B', lon: kurva(alder), alder, kon: 'kvinna', yrkeLabel: 'Undersköterska' }));
        aldre.forEach(alder => rows.push({ aid: '4100', bas: 'B', lon: kurva(alder), alder, kon: 'man', yrkeLabel: 'Tekniker' }));
        unga.forEach(alder => rows.push({ aid: '5302', bas: 'C', lon: kurva(alder), alder, kon: 'kvinna', yrkeLabel: 'Barnskötare' }));
        const { orgKvDom, orgIckeKv } = aggregeraOrgKvDom(rows, 60);
        expect(orgKvDom[0].aldrar).toHaveLength(12);
        const extern = statMap([statRow({ aid: '2051', bas: 'C', median: 60000, andelKv: 20 })]);
        const { pairs } = byggPar(orgKvDom, orgIckeKvPerBas(orgIckeKv), extern, { B: 20, rng: makeRng() });
        const intern = pairs.find(p => p.jamforKalla === 'intern');
        const ext = pairs.find(p => p.jamforKalla === 'extern');
        expect(intern.gapPct).toBeGreaterThan(30);
        expect(Math.abs(intern.aldersJusterad.gapPct)).toBeLessThan(0.01);
        expect(intern.kvMedelAlder).toBeCloseTo(29.5, 5);
        expect(intern.maMedelAlder).toBeCloseTo(50.5, 5);
        expect(intern.maNMa).toBe(12);
        expect(ext.aldersJusterad).toBeNull();
        expect(ext.maMedelAlder).toBeNull();
        expect(ext.kvMedelAlder).toBeCloseTo(29.5, 5);
    });

    it('ålder 0 är en saknad ålder (inläsningen ger 0 för en tom cell), som i resten av verktyget', () => {
        const rows = [];
        unga.forEach(alder => rows.push({ aid: '5301', bas: 'B', lon: kurva(alder), alder, kon: 'kvinna' }));
        rows.push({ aid: '5301', bas: 'B', lon: kurva(30), alder: 0, kon: 'kvinna' });
        aldre.forEach(alder => rows.push({ aid: '4100', bas: 'B', lon: kurva(alder), alder, kon: 'man' }));
        [0, 0, 0].forEach(alder => rows.push({ aid: '4100', bas: 'B', lon: kurva(50), alder, kon: 'man' }));
        const { orgKvDom, orgIckeKv } = aggregeraOrgKvDom(rows, 60);
        expect(orgKvDom[0].aldrar.filter(a => a === 0)).toEqual([]);
        const { pairs } = byggPar(orgKvDom, orgIckeKvPerBas(orgIckeKv), new Map(), { B: 20, rng: makeRng() });
        expect(pairs[0].kvMedelAlder).toBeCloseTo(29.5, 5);
        expect(pairs[0].maMedelAlder).toBeCloseTo(50.5, 5);
        // Lönekurvan skattas bara på dem med ålder, och prediktionerna görs bara för dem med ålder.
        expect(Math.abs(pairs[0].aldersJusterad.gapPct)).toBeLessThan(1);
        const kv = yrke(unga), ma = yrke(aldre);
        expect(aldersjusteradSkillnad([...kv, { lon: kurva(30), alder: 0 }], [...ma, { lon: kurva(50), alder: 0 }], { golv: 10 }).medianJusterad)
            .toBeCloseTo(aldersjusteradSkillnad(kv, ma, { golv: 10 }).medianJusterad, 6);
    });

    it('byggParPoang fyller fältet på samma sätt', () => {
        const rows = [];
        unga.forEach(alder => rows.push({ aid: '5301', bas: 'B', lon: kurva(alder), alder, kon: 'kvinna', yrkeLabel: 'Undersköterska' }));
        aldre.forEach(alder => rows.push({ aid: '4100', bas: 'C', lon: kurva(alder), alder, kon: 'man', yrkeLabel: 'Tekniker' }));
        const { orgKvDom, orgIckeKv } = aggregeraOrgKvDom(rows, 60);
        const poang = new Map([['5301', 300], ['4100', 300]]);
        const { pairs } = byggParPoang(orgKvDom, orgIckeKv, poang, { B: 20, rng: makeRng() });
        expect(pairs).toHaveLength(1);
        expect(Math.abs(pairs[0].aldersJusterad.gapPct)).toBeLessThan(0.01);
        expect(pairs[0].kvMedelAlder).toBeCloseTo(29.5, 5);
        expect(pairs[0].maNMa).toBe(12);
    });

    it('när rader i den kvinnodominerade gruppen saknar ålder räknas kvMedian på samma delmängd med känd ålder', () => {
        // Alla med känd ålder följer kurvan: justerad skillnad mot samma delmängd är ~0 trots rader utan ålder med avvikande lön.
        const kv = [...yrke(unga), { lon: 10000, alder: 0 }, { lon: 10000, alder: 0 }, { lon: 10000, alder: 0 }];
        const ma = yrke(aldre);
        const j = aldersjusteradSkillnad(kv, ma, { golv: 10 });
        expect(j).not.toBeNull();
        expect(Math.abs(j.gapPct)).toBeLessThan(0.01);
        expect(Math.abs(j.gapKr)).toBeLessThan(5);
    });

    it('rader utan ålder ger null på paret men paret finns kvar', () => {
        const rows = [];
        unga.forEach(alder => rows.push({ aid: '5301', bas: 'B', lon: kurva(alder), kon: 'kvinna' }));
        aldre.forEach(alder => rows.push({ aid: '4100', bas: 'B', lon: kurva(alder), kon: 'man' }));
        const { pairs } = likvardighetsparUr({ data: rows, opts: { B: 20, rng: makeRng() } });
        expect(pairs).toHaveLength(1);
        expect(pairs[0].aldersJusterad).toBeNull();
        expect(pairs[0].kvMedelAlder).toBeNull();
    });
});

// ===================================================================
describe('[B5.2] en definition av kvinnodominerat (ADR-60, §9.22)', () => {
    it('arKvinnodominerad: \'do\' är mer än gränsen, \'scb\' gränsen eller mer', () => {
        expect(arKvinnodominerad(60, 'do')).toBe(false);
        expect(arKvinnodominerad(60.01, 'do')).toBe(true);
        expect(arKvinnodominerad(60, 'scb')).toBe(true);
        expect(arKvinnodominerad(59.99, 'scb')).toBe(false);
        expect(arKvinnodominerad(55, 'do', 50)).toBe(true);
        expect(arKvinnodominerad(NaN, 'do')).toBe(false);
    });

    it('en andel exakt på gränsen avgörs som på gränsen, också när divisionen ger ett flyttal en aning bredvid', () => {
        // 11 av 20 ger 55,00000000000001 och 9 av 20 44,99999999999999 med nKv / n * 100.
        const kv = 11 / 20 * 100, ma = 9 / 20 * 100;
        expect(kv).not.toBe(55);
        expect(arKvinnodominerad(kv, 'do', 55)).toBe(false);
        expect(arKvinnodominerad(kv, 'scb', 55)).toBe(true);
        expect(konsklass(kv, 'do', 55)).toBe('blandad');
        expect(konsklass(ma, 'do', 55)).toBe('blandad');
        expect(konsklass(ma, 'scb', 55)).toBe('mansdominerad');
    });

    it('konsklass speglar gränsen för män och ger blandad däremellan', () => {
        expect(konsklass(39.9, 'do')).toBe('mansdominerad');
        expect(konsklass(40, 'do')).toBe('blandad');
        expect(konsklass(40, 'scb')).toBe('mansdominerad');
        expect(konsklass(50)).toBe('blandad');
        expect(konsklass(60, 'do')).toBe('blandad');
        expect(konsklass(60, 'scb')).toBe('kvinnodominerad');
        expect(konsklass(50, 'scb', 50)).toBe('blandad');
        expect(konsklass(null)).toBe('');
    });

    it('tabellerna per AID och BAS (dominans) använder samma klassning', () => {
        for (const def of ['do', 'scb']) {
            for (const pct of [0, 39.9, 40, 50, 60, 60.1, 100]) {
                const k = konsklass(pct, def);
                const d = dominans(pct, def);
                expect({ kvinnodominerad: 'Kvinnodominerad', mansdominerad: 'Mansdominerad', blandad: 'Könsblandad' }[k]).toBe(d);
            }
        }
    });

    it('ordlistans Jämn könsfördelning är sann för båda valen: gränsen 40/60 är fast, kvinnodominerat följer valet', async () => {
        // 60/40 är jämn könsfördelning (båda könen minst 40 %) men kvinnodominerad med X % eller mer.
        expect(konsklass(60, 'scb')).toBe('kvinnodominerad');
        expect(konsklass(60, 'do')).toBe('blandad');
        const { readFileSync } = await import('node:fs');
        const rad = readFileSync(new URL('../src/app/04-ordlista.js', import.meta.url), 'utf8').split('\n').find(l => l.includes("term:'Jämn könsfördelning'"));
        expect(rad).not.toMatch(/61\/39|könsdominerad/);
        expect(rad).toContain(kvDefinitionNamn('scb'));
        expect(rad).toContain(kvDefinitionNamn('do'));
        expect(rad).toContain('Likvärdigt arbetes inställningar');
    });
});

describe('jämförelseyrken: alla som inte är kvinnodominerade (ADR-60)', () => {
    const data = [
        ...orgRows({ aid: '403010', bas: 'C', label: 'Barnskötare', kvLons: Array(18).fill(30000), maLons: Array(2).fill(30000) }),   // 90 %
        ...orgRows({ aid: '502010', bas: 'C', label: 'Systemutvecklare', kvLons: Array(10).fill(36000), maLons: Array(10).fill(36000) }), // 50 %
        ...orgRows({ aid: '503012', bas: 'C', label: 'Drifttekniker', kvLons: Array(3).fill(38000), maLons: Array(17).fill(38000) })   // 15 %
    ];
    it('blandad grupp blir jämförelseyrke och paret bär klass och könsandel', () => {
        const res = likvardighetsparUr({ data, opts: { minGapPct: 0, B: 20, rng: makeRng() } });
        expect(res.orgIckeKv.map(g => g.aid).sort()).toEqual(['502010', '503012']);
        const par = res.pairs.find(p => p.maAid === '502010');
        expect(par).toBeDefined();
        expect(par.maKlass).toBe('blandad');
        expect(par.maKvinnoPct).toBeCloseTo(50, 5);
        expect(res.pairs.find(p => p.maAid === '503012').maKlass).toBe('mansdominerad');
        expect(res.opts.jamforelse).toBe('alla');
    });

    it("filtret 'mansdominerade' tar bort den blandade gruppen", () => {
        const res = likvardighetsparUr({ data, opts: { minGapPct: 0, B: 20, rng: makeRng(), jamforelse: 'mansdominerade' } });
        expect(res.orgIckeKv.map(g => g.aid)).toEqual(['503012']);
        expect(res.pairs.map(p => p.maAid)).toEqual(['503012']);
        expect(res.opts.jamforelse).toBe('mansdominerade');
    });

    it('lägre krav, högre lön använder samma mängd', () => {
        const d2 = [
            ...orgRows({ aid: '100', bas: 'E', kvLons: Array(18).fill(30000), maLons: Array(2).fill(30000) }),
            ...orgRows({ aid: '200', bas: 'C', kvLons: Array(10).fill(34000), maLons: Array(10).fill(34000) })   // 50 %, lägre BAS
        ];
        const alla = likvardighetsparUr({ data: d2, opts: { B: 20, rng: makeRng() } });
        expect(alla.lagreKrav.map(p => [p.kvAid, p.maAid, p.maKlass])).toEqual([['100', '200', 'blandad']]);
        const ma = likvardighetsparUr({ data: d2, opts: { B: 20, rng: makeRng(), jamforelse: 'mansdominerade' } });
        expect(ma.lagreKrav).toEqual([]);
    });

    it('externa par bär klassen från statistiken', () => {
        const d3 = orgRows({ aid: '5301', bas: 'B', kvLons: Array(16).fill(30000), maLons: Array(4).fill(30000) });
        const statistik = [statRow({ aid: '2051', bas: 'B', median: 38000, andelKv: 45 })];
        const res = likvardighetsparUr({ data: d3, statistik, nationellKlass: nationellStub, opts: { B: 20, rng: makeRng() } });
        expect(res.pairs).toHaveLength(1);
        expect(res.pairs[0].jamforKalla).toBe('extern');
        expect(res.pairs[0].maKlass).toBe('blandad');
        expect(res.pairs[0].maKvinnoPct).toBe(45);
        const ma = likvardighetsparUr({ data: d3, statistik, nationellKlass: nationellStub, opts: { B: 20, rng: makeRng(), jamforelse: 'mansdominerade' } });
        expect(ma.pairs).toHaveLength(0);
    });
});
