/**
 * Enhetstester för jämförelse av två lönepolitiska målbilder (src/lib/malbild-jamforelse.js).
 */
import { describe, it, expect } from 'vitest';
import {
    tolkaMalbildRader,
    uppslagPolicy,
    jamforMalbilder,
    konsekvensMotLoner
} from '../src/lib/malbild-jamforelse.js';

describe('tolkaMalbildRader', () => {
    it('tolkar BAS- och AID-rader, filtrerar ogiltiga och räknar dubbletter', () => {
        const res = tolkaMalbildRader([
            { BAS: 'C', P10: '30 000', Median: '35 000', P90: '40 000' },
            { AID: '206017', BAS: 'D', P10: '36000', Median: '40000', P90: '46000' },
            { BAS: 'C', P10: '31000', Median: '36000', P90: '41000' }, // dubblett
            { BAS: '', AID: '', P10: '30000', Median: '35000', P90: '40000' }, // saknar nyckel
            { BAS: 'E', P10: '-100', Median: '35000', P90: '40000' } // negativt värde
        ]);

        expect(res.rader).toHaveLength(3);
        expect(res.ejLasta).toBe(2);
        expect(res.dubbletter).toBe(1);
        expect(res.rader[0]).toEqual({ aid: '', bas: 'C', p10: 30000, med: 35000, p90: 40000 });
        expect(res.rader[1]).toEqual({ aid: '206017', bas: 'D', p10: 36000, med: 40000, p90: 46000 });
    });
});

describe('uppslagPolicy', () => {
    const pol = [
        { aid: null, bas: 'C', p10: 30000, med: 35000, p90: 40000 },
        { aid: '206017', bas: null, p10: 34000, med: 38000, p90: 44000 },
        { aid: '206017', bas: 'C', p10: 35000, med: 39000, p90: 45000 }
    ];

    it('följer specificitetsordningen AID+BAS → AID → BAS', () => {
        expect(uppslagPolicy(pol, '206017', 'C')?.med).toBe(39000);
        expect(uppslagPolicy(pol, '206017', 'D')?.med).toBe(38000);
        expect(uppslagPolicy(pol, '999999', 'C')?.med).toBe(35000);
        expect(uppslagPolicy(pol, '999999', 'Z')).toBeNull();
    });
});

describe('jamforMalbilder', () => {
    it('beräknar kr, procent, bandbredd, tillkomna och borttagna', () => {
        const a = [
            { aid: null, bas: 'A', p10: 25000, med: 30000, p90: 35000 },   // bredd 10 000 → ändrad (+10 % med)
            { aid: null, bas: 'B', p10: 30000, med: 35000, p90: 40000 },   // oförändrad
            { aid: '100100', bas: 'C', p10: 40000, med: 50000, p90: 60000 } // borttagen i B
        ];
        const b = [
            { aid: null, bas: 'A', p10: 26000, med: 33000, p90: 38000 },   // bredd 12 000 (+2 000, +20 %)
            { aid: null, bas: 'B', p10: 30000, med: 35000, p90: 40000 },   // oförändrad
            { aid: '200200', bas: 'D', p10: 32000, med: 37000, p90: 43000 } // tillkommen i B
        ];

        const res = jamforMalbilder(a, b);
        const s = res.sammanfattning;

        expect(s.antalA).toBe(3);
        expect(s.antalB).toBe(3);
        expect(s.gemensamma).toBe(2);
        expect(s.andrade).toBe(1);
        expect(s.oforandrade).toBe(1);
        expect(s.tillkomna).toBe(1);
        expect(s.borttagna).toBe(1);
        expect(s.med.hojda).toBe(1);
        expect(s.med.sankta).toBe(0);
        expect(s.med.oforandrade).toBe(1);
        expect(s.storstaLyft?.bas).toBe('A');
        expect(s.storstaLyft?.medDiffPct).toBeCloseTo(10, 5);
        expect(s.storstaSankning).toBeNull();

        const radA = res.rader.find(r => r.bas === 'A');
        expect(radA?.status).toBe('gemensam');
        expect(radA?.medDiffKr).toBe(3000);
        expect(radA?.medDiffPct).toBeCloseTo(10, 5);
        expect(radA?.breddA).toBe(10000);
        expect(radA?.breddB).toBe(12000);
        expect(radA?.breddDiffKr).toBe(2000);
        expect(radA?.breddDiffPct).toBeCloseTo(20, 5);

        expect(res.rader.find(r => r.bas === 'C')?.status).toBe('borttagen');
        expect(res.rader.find(r => r.bas === 'D')?.status).toBe('ny');
    });

    it('visar yrkesbenämning för känd AID-kod och faller tillbaka på AID-kod för okänd', () => {
        const res = jamforMalbilder(
            [
                { aid: '206017', bas: 'C', p10: 32000, med: 36000, p90: 42000 },
                { aid: '999999', bas: 'D', p10: 35000, med: 40000, p90: 45000 }
            ],
            [
                { aid: '206017', bas: 'C', p10: 33000, med: 37500, p90: 43500 },
                { aid: '999999', bas: 'D', p10: 36000, med: 41000, p90: 46000 }
            ]
        );
        const kand = res.rader.find(r => r.aid === '206017');
        const okand = res.rader.find(r => r.aid === '999999');
        expect(kand?.etikett).toMatch(/^206017 .+ · BAS C$/);
        expect(okand?.etikett).toBe('AID 999999 · BAS D');
    });
});

describe('konsekvensMotLoner', () => {
    it('[B6.12] räknar förflyttningar mellan A och B samt respekterar k-tröskeln', () => {
        const polA = [{ aid: null, bas: 'C', p10: 30000, med: 35000, p90: 40000 }];
        const polB = [{ aid: null, bas: 'C', p10: 33000, med: 38000, p90: 43000 }];

        // 10 personer i grupp 100100 (full analys vid k=10), 3 personer i grupp 200200 (maskeras vid k=10)
        const loner = [
            ...Array.from({ length: 10 }, (_, i) => ({
                bas: 'C', yrke: '100100 Handläggare', kon: i % 2 ? 'K' : 'M', alder: 40,
                lon: i < 4 ? 31000 : 36000
            })),
            ...Array.from({ length: 3 }, () => ({
                bas: 'C', yrke: '200200 Specialist', kon: 'K', alder: 42, lon: 31000
            }))
        ];

        const kRes = konsekvensMotLoner(loner, polA, polB, 10);
        expect(kRes).not.toBeNull();
        expect(kRes.totalt.nMatchA).toBe(13);
        expect(kRes.totalt.underA).toBe(0);
        expect(kRes.totalt.underB).toBe(7); // 4 i grupp 100100 + 3 i grupp 200200
        expect(kRes.totalt.nyaUnder).toBe(7);

        const gFull = kRes.grupper.find(g => g.aid === '100100');
        const gMask = kRes.grupper.find(g => g.aid === '200200');
        expect(gFull?.tier).toBe('full');
        // Kompletterande S4-undertryckning: eftersom exakt en grupp (200200) maskeras,
        // blir minsta synliga grupp (100100) sekundärt maskerad mot totalen.
        expect(gFull?.sekundarMaskerad).toBe(true);
        expect(gFull?.underB).toBeNull();
        expect(gMask?.tier).toBe('masked');
        expect(gMask?.underB).toBeNull();
        expect(gMask?.medianPosB).toBeNull();
    });

    it('beräknar könsuppdelad konsekvens (perKon) med k-tröskelmaskering per kön', () => {
        const polA = [{ aid: null, bas: 'C', p10: 30000, med: 35000, p90: 40000 }];
        const polB = [{ aid: null, bas: 'C', p10: 33000, med: 38000, p90: 43000 }];
        // 10 kvinnor (över k=10): 6 hamnar under nya P10 (33 000)
        // 4 män (under k=10): ska maskeras i perKon.man
        const loner = [
            ...Array.from({ length: 10 }, (_, i) => ({
                bas: 'C', yrke: '100100 Handläggare', kon: 'kvinna', alder: 40,
                lon: i < 6 ? 31000 : 36000
            })),
            ...Array.from({ length: 4 }, () => ({
                bas: 'C', yrke: '100100 Handläggare', kon: 'man', alder: 40, lon: 31000
            }))
        ];

        const kRes = konsekvensMotLoner(loner, polA, polB, 10);
        // Kompletterande undertryckning (S4): eftersom män < 10 (n = 4) maskeras även kvinnor
        // så att total minus synligt kön inte läcker männens utfall.
        expect(kRes?.perKon.kvinnor.nMatchB).toBe(10);
        expect(kRes?.perKon.kvinnor.maskeradB).toBe(true);
        expect(kRes?.perKon.kvinnor.kompletterandeMaskerad).toBe(true);
        expect(kRes?.perKon.kvinnor.underB).toBeNull();
        expect(kRes?.perKon.kvinnor.underPctB).toBeNull();
        expect(kRes?.perKon.kvinnor.nyaUnder).toBeNull();

        expect(kRes?.perKon.man.nMatchB).toBe(4);
        expect(kRes?.perKon.man.maskeradB).toBe(true);
        expect(kRes?.perKon.man.underB).toBeNull();
        expect(kRes?.perKon.man.underPctB).toBeNull();

        // Utan något litet kön (0 män, 10 kvinnor) ska kvinnor inte maskeras av kompletterande undertryckning
        const baraKvinnor = loner.filter(r => r.kon === 'kvinna');
        const kBaraKv = konsekvensMotLoner(baraKvinnor, polA, polB, 10);
        expect(kBaraKv?.perKon.kvinnor.maskeradB).toBe(false);
        expect(kBaraKv?.perKon.kvinnor.underB).toBe(6);
        expect(kBaraKv?.perKon.kvinnor.underPctB).toBeCloseTo(60, 5);
        expect(kBaraKv?.perKon.kvinnor.nyaUnder).toBe(6);
    });
});
