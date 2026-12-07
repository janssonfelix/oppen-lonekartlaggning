// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// Tester för diagramförbättringarna: K-skydd (S4) i Gruppdossier och Handlingsplan, fast höjd i efterlevnad,
// symboler + härledd linje i Krav mot lön, 95 % KI i livscykelns tips samt paneler: 'auto' på listdiagram.
import { describe, it, expect, beforeAll } from 'vitest';
import { createAppWindow } from './helpers/app-harness.js';

let win;

beforeAll(() => {
    win = createAppWindow();
    win.__lasInDemodata();
});

describe('Diagramförbättringar', () => {
    it('[S4] _gdFordelningFigur döljer könsuppdelning under tröskeln och exponerar inga individrader', () => {
        const utanKon = win.eval("_gdFordelningFigur({ aid: '206017', yrke: 'Sjuksköterska', bas: 'C', n: 15, nKv: 13, nMa: 2, median: 38000, p10: 34000, p90: 42000, loner: null, pol: null, bench: null })");
        expect(utanKon.lager.every(l => l.marke !== 'lada')).toBe(true);
        expect(utanKon.lager.map(l => l.data).flat().some(p => p.y === 'Kvinnor' || p.y === 'Män')).toBe(false);

        const medKon = win.eval("_gdFordelningFigur({ aid: '206017', yrke: 'Sjuksköterska', bas: 'C', n: 24, nKv: 12, nMa: 12, median: 38000, p10: 34000, p90: 42000, loner: { kv: Array(12).fill(37000), ma: Array(12).fill(39000) }, pol: null, bench: null })");
        expect(medKon.individer).toBeUndefined();
        expect(medKon.lager.every(l => l.marke === 'lada' && l.form === 'kvantiler')).toBe(true);
    });

    it('[S4] _hpSkalFigur tar bara med belopp från grupper som når minsta gruppstorlek', () => {
        const fig = win.eval(`(() => {
            const u = skalUnderlag([
                { nyckel: 'prio|A|C', grupp: 'A · BAS C', underlag: 'Prioritering', antal: 20, nMin: 12, skillnadKr: 2000, egen: false, skal: [{ kategori: 'marknad', belopp: 1000 }] },
                { nyckel: 'prio|B|C', grupp: 'B · BAS C', underlag: 'Prioritering', antal: 12, nMin: 3, skillnadKr: 2000, egen: false, skal: [{ kategori: 'erfarenhet', belopp: 900 }] }
            ], 10);
            return _hpSkalFigur(u);
        })()`);
        expect(fig).toBeTruthy();
        const kategorier = fig.lager[0].data.map(d => d.y);
        expect(kategorier).toContain('Marknad');
        expect(kategorier).not.toContain('Erfarenhet');
    });

    it('_lpFigurEfterlevnad har fast höjd även med många BAS-intervall', () => {
        const rows = Array.from({ length: 20 }, (_, i) => ({
            bas: String(i + 1),
            compliance: { under: 2, within: 8, over: 2, n: 12 }
        }));
        win.__testRows = rows;
        const fig = win.eval('_lpFigurEfterlevnad(window.__testRows)');
        expect(fig.hojd).toBe(320);
    });

    it('_lvKravFigur har tre skilda symboler och räknar om nivålinjen via harleddAv vid aktivt filter', () => {
        const fig = win.eval(`(() => {
            const vm = vymodellKravMotLon(hamtaData(), { k: 10, definition: aidbasDefinition(), grans: aidbasGrans(), poangByKey: null });
            return _lvKravFigur(vm);
        })()`);
        const punktLager = fig.lager.filter(l => l.marke === 'punkt');
        expect(punktLager.length).toBeGreaterThanOrEqual(2);
        expect(new Set(punktLager.map(l => l.symbol)).size).toBe(punktLager.length);
        const linje = fig.lager.find(l => l.marke === 'linje');
        expect(linje).toBeTruthy();
        expect(linje.harleddAv).toBeTruthy();
        expect(typeof linje.harleddAv.berakna).toBe('function');
        const omraknad = linje.harleddAv.berakna([
            { x: 'BAS A', y: 30000, bas: 'A' },
            { x: 'BAS A', y: 32000, bas: 'A' },
            { x: 'BAS B', y: 40000, bas: 'B' }
        ]);
        expect(omraknad).toEqual([
            { x: 'BAS A', y: 31000, bas: 'A' },
            { x: 'BAS B', y: 40000, bas: 'B' }
        ]);
    });

    it('_livscykelFigur-tipset visar 95 % KI och skillnad mot andra könet', () => {
        const tipsRader = win.eval(`(() => {
            const fig = _livscykelFigur({
                fixBas: 'C', alderFran: 30, alderTill: 60, gapFran: -2, gapTill: -5,
                predKvinna: [{ age: 30, lon: 35000, lo: 34000, hi: 36000 }],
                predMan: [{ age: 30, lon: 36000, lo: 35000, hi: 37000 }]
            });
            const kvLinje = fig.lager.find(l => l.marke === 'linje' && l.serie.includes('Kvinna'));
            return kvLinje.tips(kvLinje.data[0]);
        })()`);
        const etiketter = tipsRader.map(r => r[0]);
        expect(etiketter).toContain('95 % KI');
        expect(etiketter).toContain('Skillnad (kv mot mä)');
    });

    it('liggande listdiagram använder paneler: auto', () => {
        const rr = win.eval("_rrHantelFigur([{ namn: 'Yrke · BAS C', yrke: 'Yrke', aid: '1', bas: 'C', n: 20, org: { p10: 30000, median: 35000, p90: 40000 } }], { harStatistik: false, harStallningstagande: false })");
        expect(rr.paneler).toBe('auto');

        const ut = win.eval("utforskaFigur({ spec: { rad: 'bas', matt: 'median', delaKon: false }, celler: [{ rad: 'BAS C', value: 35000, n: 20, liten: false }] }, 'liggande', [])");
        expect(ut.paneler).toBe('auto');
    });

    it('vyväxlaren #demo-fordelning-vy växlar mellan histogram och ålderspyramid', () => {
        win.__ritaFlik('kon');
        const sel = win.document.getElementById('demo-fordelning-vy');
        expect(sel).toBeTruthy();
        expect(win.document.getElementById('chart-demo-hist')._figur.lager.some(l => l.marke === 'linje')).toBe(true);
        sel.value = 'pyramid';
        sel.dispatchEvent(new win.Event('change', { bubbles: true }));
        expect(win.document.getElementById('chart-demo-hist')._figur.x.format).toBe('pctAbs');
        sel.value = 'hist';
        sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    });

    it('vyväxlaren #skevhet-lador-vy växlar mellan lådagram och k-säkra kvantilpunkter', () => {
        win.__ritaFlik('matrix');
        const sel = win.document.getElementById('skevhet-lador-vy');
        expect(sel).toBeTruthy();
        sel.value = 'kvantiler';
        sel.dispatchEvent(new win.Event('change', { bubbles: true }));
        const fig = win.document.getElementById('chart-skevhet-lador')._figur;
        expect(fig.lager.every(l => l.marke === 'lada' && l.form === 'kvantiler')).toBe(true);
        sel.value = 'lada';
        sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    });

    it('percentiltabellen i Lönestruktur har 4 kolumner utan extra stapelkolumn', () => {
        win.__ritaFlik('struktur');
        const ths = win.document.querySelectorAll('#struktur-distribution table thead th');
        expect(ths.length).toBe(4);
    });

    it('_fcPottFigur och _abSkalFigur bygger liggande staplar med väntade serier', () => {
        const pott = win.eval("_fcPottFigur([{ bas: 'C', n: 20, generell: 10000, riktad: 5000 }])");
        expect(pott.lager.map(l => l.serie)).toEqual(['Generellt påslag', 'Riktade potter']);
        expect(pott.urval).toBeTruthy();

        const skal = win.eval("_abSkalFigur({ bedomningar: { kategorier: [{ namn: 'Marknad', forra: { summa: 800 }, nu: { summa: 500 } }] } }, 2025, 2026)");
        expect(skal.lager.map(l => l.serie)).toEqual(['2025', '2026']);
    });

    it('[S4] _laRitaSpridning utelämnar grupper där ett kön är under tröskeln', () => {
        win.__ritaFlik('matrix');
        const k = win.eval('kTroskel()');
        const fig = win.document.getElementById('chart-la-spridning')._figur;
        expect(fig).toBeTruthy();
        expect(fig.lager.flatMap(l => l.data).every(p => p.nKv >= k && p.nMa >= k)).toBe(true);
    });
});
