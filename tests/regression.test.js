/**
 * Lib-tester för src/lib/regression.js, direkt mot modulen (utan jsdom och utan appen).
 *
 * Prövar "Endast kön"-steget i den sekventiella dekomponeringen mot statsmodels-värdet. Kvantilregressionen mot
 * den exakta LP-lösningen (≡ quantreg::rq) prövas i tests/stat-referens.test.js.
 * Fixturerna och referensvärdena beskrivs i filhuvudet till tests/stat-referens.test.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { anpassaOLS as fitOLSRef, pVardeTvasidigt, tKvantil } from '../src/lib/stat.js';
import { stegvisGap, kvantilregression, FORKLARINGSMODELL_STANDARD, TILLFOR_GRANS_PP,
    normaliseraForklaringsmodell, forklaringsmodellArStandard, modellFras, modellBeskrivning, modellVariabler,
    variabelTillfor, gapPerBas, blinderOaxaca, kvantilDesign, kvantilregressionAllaTau, harAlderIRader, huvudregression,
    justeradSkillnad } from '../src/lib/regression.js';
import { perBasRegression } from '../src/lib/vymodell-regressionskort.js';
import { aldersjusteradSkillnad } from '../src/lib/likvardighet.js';
import { ickeTom } from './helpers/paastaende.js';

const here = dirname(fileURLToPath(import.meta.url));
const las = f => JSON.parse(readFileSync(join(here, 'fixtures', f), 'utf8'));
const fx = las('stat-referens.json');
const ref = las('stat-referens-varden.json');
const refKv = las('stat-referens-kvantil.json');

const pct = b => (Math.exp(b) - 1) * 100;
const y = fx.design.map(d => d.y);

describe('[B3.2] stegvisGap: steget "Endast kön"', () => {
    it('könsgapet i procent matchar statsmodels-referensen', () => {
        const basList = [...new Set(fx.rows.map(r => r.bas))].sort();
        const steg = stegvisGap(fx.rows.map(r => ({ ...r })), fx.ageMean, basList, { golv: 10 });
        expect(steg[0].name).toBe('Endast kön');
        expect(steg[0].status).toBe('ok');
        expect(steg[0].gapPct).toBeCloseTo(pct(ref.sekventiell.endastKon[1]), 8);
    });
});

describe('förklaringsmodellen som värde (ADR-56)', () => {
    const m = (bas, alder, yrkesgrupp = false, skal = '') => ({ bas, alder, yrkesgrupp, skal });
    it('standard: null och undefined ger fullmodellen utan yrkesgrupp, utan varningar', () => {
        expect(FORKLARINGSMODELL_STANDARD).toEqual(m(true, true));
        expect(TILLFOR_GRANS_PP).toBe(0.5);
        for (const v of [null, undefined]) {
            const r = normaliseraForklaringsmodell(v);
            expect(r.modell).toEqual(m(true, true));
            expect(r.varningar).toEqual([]);
        }
        expect(forklaringsmodellArStandard(m(true, true))).toBe(true);
        expect(forklaringsmodellArStandard(m(true, false))).toBe(false);
        expect(forklaringsmodellArStandard(m(true, true, false, 'skäl'))).toBe(false);
    });
    it('booleska fält tvingas: ett annat värde än true räknas som falskt', () => {
        const r = normaliseraForklaringsmodell({ alder: 'ja', bas: true });
        expect(r.modell.alder).toBe(false);
        expect(r.modell.bas).toBe(true);
        expect(r.modell.yrkesgrupp).toBe(false);
        expect(r.varningar).toEqual([]);   // fältet är giltigt men avslaget
    });
    it('yrkesgrupp kräver BAS: BAS kryssas i med en varning', () => {
        const r = normaliseraForklaringsmodell({ yrkesgrupp: true, bas: false, alder: true });
        expect(r.modell).toEqual(m(true, true, true));
        expect(r.varningar.join(' ')).toMatch(/BAS/);
    });
    it('yrkesgrupp utan yrke i datat: stängs av med en varning', () => {
        const r = normaliseraForklaringsmodell({ yrkesgrupp: true, bas: true, alder: true }, { harYrke: false });
        expect(r.modell.yrkesgrupp).toBe(false);
        expect(r.varningar.length).toBe(1);
    });
    it('skälet klipps till 300 tecken och blir tomt när det inte är en sträng; fel typ ger standard med varning', () => {
        expect(normaliseraForklaringsmodell({ bas: true, alder: true, skal: 'x'.repeat(400) }).modell.skal).toHaveLength(300);
        expect(normaliseraForklaringsmodell({ bas: true, alder: true, skal: 42 }).modell.skal).toBe('');
        const r = normaliseraForklaringsmodell('full');
        expect(r.modell).toEqual(m(true, true));
        expect(r.varningar.length).toBe(1);
    });
    it('frasen för de sex kombinationerna', () => {
        expect(modellFras(m(true, true))).toBe('ålder och BAS-intervall');
        expect(modellFras(m(true, false))).toBe('BAS-intervall');
        expect(modellFras(m(false, true))).toBe('ålder');
        expect(modellFras(m(true, false, true))).toBe('BAS-intervall och AID-etikett');
        expect(modellFras(m(true, true, true))).toBe('ålder, BAS-intervall och AID-etikett');
        expect(modellFras(m(false, false))).toBe('');
    });
    it('beskrivningen för modelDesc och variablerna i fast ordning', () => {
        expect(modellBeskrivning(m(true, true))).toBe('kön + ålder + BAS-intervall (indikatorer)');
        expect(modellBeskrivning(m(true, false))).toBe('kön + BAS-intervall (indikatorer)');
        expect(modellBeskrivning(m(false, true))).toBe('kön + ålder');
        expect(modellBeskrivning(m(false, false))).toBe('kön');
        expect(modellBeskrivning(m(true, false, true))).toBe('kön + BAS-intervall (indikatorer) + AID-etikett inom BAS (fasta effekter)');
        expect(modellVariabler(m(true, true, true))).toEqual(['bas', 'alder', 'yrkesgrupp']);
        expect(modellVariabler(m(false, true))).toEqual(['alder']);
        expect(modellVariabler(m(false, false))).toEqual([]);
    });
});

describe('stegvisGap med vald modell (ADR-56)', () => {
    const rader = () => fx.rows.map(r => ({ ...r }));
    const basList = [...new Set(fx.rows.map(r => r.bas))].sort();
    const kor = modell => stegvisGap(rader(), fx.ageMean, basList, { golv: 10, modell: { yrkesgrupp: false, skal: '', ...modell } });
    const namn = steg => steg.map(s => s.name);
    it('standardmodellen ger stegen och talen i statsmodels-referensen', () => {
        const steg = kor({ bas: true, alder: true });
        expect(namn(steg)).toEqual(['Endast kön', '+ BAS-intervall', '+ Ålder', '+ Yrkesgrupp']);
        expect(steg[0].gapPct).toBeCloseTo(pct(ref.sekventiell.endastKon[1]), 8);
        // Referensens plusBas/plusAlder är den linjära BAS-rangen (före ADR-44); stegen jämförs med dagens anrop utan modell.
        expect(stegvisGap(rader(), fx.ageMean, basList, { golv: 10 }).map(s => s.gapPct)).toEqual(steg.map(s => s.gapPct));
    });
    it('bara BAS, bara ålder, endast kön: stegen följer valet', () => {
        expect(namn(kor({ bas: true, alder: false }))).toEqual(['Endast kön', '+ BAS-intervall', '+ Yrkesgrupp']);
        expect(namn(kor({ bas: false, alder: true }))).toEqual(['Endast kön', '+ Ålder']);
        expect(namn(kor({ bas: false, alder: false }))).toEqual(['Endast kön']);
    });
    it('+ Ålder ovanpå ingenting ger samma gap som modellen kön + ålder', () => {
        const steg = kor({ bas: false, alder: true });
        const Xa = fx.design.map(d => [1, d.kv, d.alderC]);
        const f = fitOLSRef(Xa, y);
        expect(steg[1].gapPct).toBeCloseTo(pct(f.beta[1]), 8);
    });
    it('yrkesgrupp vald: steget + Yrkesgrupp är sist och ok; utan ålder räknas det utan ålderskolumn', () => {
        const medAlder = kor({ bas: true, alder: true, yrkesgrupp: true });
        expect(namn(medAlder)).toEqual(['Endast kön', '+ BAS-intervall', '+ Ålder', '+ Yrkesgrupp']);
        expect(medAlder[3].status).toBe('ok');
        const utanAlder = kor({ bas: true, alder: false, yrkesgrupp: true });
        expect(namn(utanAlder)).toEqual(['Endast kön', '+ BAS-intervall', '+ Yrkesgrupp']);
        expect(utanAlder[2].status).toBe('ok');
        expect(utanAlder[2].gapPct).not.toBeCloseTo(medAlder[3].gapPct, 6);
    });
});

describe('[B3.6] variabelTillfor (ADR-56)', () => {
    const rader = () => fx.rows.map(r => ({ ...r }));
    const basList = [...new Set(fx.rows.map(r => r.bas))].sort();
    it('utan yrke: raderna bas och alder, ΔR² ≥ 0, gapMed = fullmodellens gap, gapUtan = stegets gap utan variabeln', () => {
        const t = variabelTillfor(rader(), fx.ageMean, basList, { golv: 10, harYrke: false });
        expect(t.rader.map(r => r.variabel)).toEqual(['bas', 'alder']);
        const standard = stegvisGap(rader(), fx.ageMean, basList, { golv: 10 });
        expect(t.full.gapPct).toBeCloseTo(standard.find(s => s.name === '+ Ålder').gapPct, 10);
        for (const r of t.rader) {
            expect(r.status).toBe('ok');
            expect(r.deltaR2pp).toBeGreaterThanOrEqual(0);
            expect(r.gapMed).toBeCloseTo(t.full.gapPct, 10);
            expect(r.tillforLite).toBe(r.deltaR2pp < TILLFOR_GRANS_PP);
        }
        const utanAlder = stegvisGap(rader(), fx.ageMean, basList, { golv: 10, modell: { bas: true, alder: false, yrkesgrupp: false, skal: '' } });
        expect(t.rader[1].gapUtan).toBeCloseTo(utanAlder[1].gapPct, 10);
        const utanBas = stegvisGap(rader(), fx.ageMean, basList, { golv: 10, modell: { bas: false, alder: true, yrkesgrupp: false, skal: '' } });
        expect(t.rader[0].gapUtan).toBeCloseTo(utanBas[1].gapPct, 10);
    });
    it('med yrke: en tredje rad som mäts ovanpå fullmodellen', () => {
        const t = variabelTillfor(rader(), fx.ageMean, basList, { golv: 10, harYrke: true });
        expect(t.rader.map(r => r.variabel)).toEqual(['bas', 'alder', 'yrkesgrupp']);
        expect(t.rader[2].gapUtan).toBeCloseTo(t.full.gapPct, 10);
        expect(t.rader[2].status).toBe('ok');
    });
    it('förslaget: när lönen inte beror på ålder föreslås ålder tas bort, inte BAS', () => {
        let seed = 7;
        const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        const basar = ['A', 'B', 'C', 'D'];
        const rows = Array.from({ length: 400 }, (_, i) => {
            const bas = basar[i % 4];
            return { kon: rnd() < 0.5 ? 'kvinna' : 'man', bas, alder: 25 + Math.floor(rnd() * 40),
                lon: Math.round(25000 * (1 + 0.15 * basar.indexOf(bas)) * Math.exp((rnd() - 0.5) * 0.02)) };
        });
        const ageMean = rows.reduce((s, r) => s + r.alder, 0) / rows.length;
        const t = variabelTillfor(rows, ageMean, basar, { golv: 10, harYrke: false });
        expect(t.forslag.tabort).toEqual(['alder']);
        expect(t.rader[0].tillforLite).toBe(false);
    });
});

describe('kvantilDesign: kvantilregressionen på huvudmodellens design (ADR-63)', () => {
    const rader = () => fx.rows.map(r => ({ ...r }));
    const m = (bas, alder, yrkesgrupp = false) => ({ bas, alder, yrkesgrupp, skal: '' });
    it('standardmodellen: intercept, kön, centrerad ålder och en indikator per BAS-intervall utom det första', () => {
        const d = kvantilDesign(rader(), FORKLARINGSMODELL_STANDARD);
        expect(d.kolumner).toEqual(refKv.standard.kolumner);
        expect(d.basList).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
        expect(d.ageMean).toBe(fx.ageMean);
        expect(d.rader).toHaveLength(100);
        d.X.forEach((x, i) => {
            const r = fx.rows[i];
            expect(x).toEqual([1, r.kon === 'kvinna' ? 1 : 0, r.alder - fx.ageMean, ...['B', 'C', 'D', 'E', 'F'].map(b => (r.bas === b ? 1 : 0))]);
        });
        expect(d.y).toEqual(fx.rows.map(r => Math.log(r.lon)));
    });
    it('indikatorer i stället för BAS-rang: BAS-kolumnerna är 0/1 och högst en etta per rad', () => {
        const d = kvantilDesign(rader(), FORKLARINGSMODELL_STANDARD);
        const bas = d.X.map(x => x.slice(3));
        expect(bas.flat().every(v => v === 0 || v === 1)).toBe(true);
        expect(bas.every(r => r.reduce((s, v) => s + v, 0) <= 1)).toBe(true);
    });
    it('följer förklaringsmodellen: utan ålder ingen ålderskolumn, bara ålder inga BAS-kolumner, yrkesgrupp ingår aldrig', () => {
        const std = kvantilDesign(rader(), m(true, true));
        const utanAlder = kvantilDesign(rader(), m(true, false));
        expect(utanAlder.kolumner).toEqual(refKv.baraBas.kolumner);
        expect(utanAlder.kolumner).not.toContain('alder');
        expect(utanAlder.X[0]).toHaveLength(std.X[0].length - 1);
        expect(kvantilDesign(rader(), m(false, true)).kolumner).toEqual(['intercept', 'kvinna', 'alder']);
        expect(kvantilDesign(rader(), m(false, false)).kolumner).toEqual(['intercept', 'kvinna']);
        // Yrkesgrupp inom BAS väljs bort här (fasta effekter per AID × BAS hör till huvudregressionen, inte kvantilerna).
        expect(kvantilDesign(rader(), m(true, true, true)).kolumner).toEqual(std.kolumner);
    });
    it('utan ålder i modellen behövs ingen ålder i raderna (lönefil utan ålder)', () => {
        const utan = fx.rows.map(({ alder: _a, ...r }) => r);
        const d = kvantilDesign(utan, m(true, false));
        expect(d.rader).toHaveLength(100);
        expect(d.X.flat().every(Number.isFinite)).toBe(true);
        const q = kvantilregressionAllaTau(utan, { modell: m(true, false) });
        expect(q.results.every(r => !r.error && Number.isFinite(r.konPct))).toBe(true);
    });
    it('samma rader som huvudregressionen: en rad utan ålder i en fil med ålder ingår inte, också med ålder bortvald', () => {
        const utanAlderRad = { ...fx.rows[0], alder: 0, lon: fx.rows[0].lon * 3 };
        const med = [...rader(), utanAlderRad];
        const d = kvantilDesign(med, m(true, false));
        expect(d.rader).toHaveLength(100);
        expect(d.rader).not.toContain(utanAlderRad);
        expect(kvantilregressionAllaTau(med, { modell: m(true, false) }).n).toBe(100);
        // Huvudregressionens steg räknar inte heller raden: samma tal med och utan den.
        const basList = [...new Set(fx.rows.map(r => r.bas))].sort();
        const steg = rr => stegvisGap(rr, fx.ageMean, basList, { golv: 10, modell: m(true, false) }).map(s => s.gapPct);
        expect(steg(med)).toEqual(steg(rader()));
    });
    it('basList och ageMean kan ges utifrån; referensen är det första intervallet i listan', () => {
        const d = kvantilDesign(rader(), FORKLARINGSMODELL_STANDARD, { ageMean: 40, basList: ['B', 'A', 'C', 'D', 'E', 'F'] });
        expect(d.kolumner.slice(3)).toEqual(['bas:A', 'bas:C', 'bas:D', 'bas:E', 'bas:F']);
        expect(d.X[0][2]).toBe(fx.rows[0].alder - 40);
    });
});

describe('[B3.5] kvantilregressionAllaTau på indikatormodellen (ADR-63)', () => {
    it('tar förklaringsmodellen, inte en rangfunktion, och ger könsprocenten per τ och skillnaden P90 − P10', () => {
        const q = kvantilregressionAllaTau(fx.rows.map(r => ({ ...r })));
        expect(q.n).toBe(100);
        expect(q.kolumner).toEqual(refKv.standard.kolumner);
        expect(q.results.map(r => r.tau)).toEqual([0.1, 0.5, 0.9]);
        for (const r of q.results) expect(Math.abs(r.konPct - pct(refKv.standard[String(r.tau)].beta[1]))).toBeLessThan(0.3);
        expect(q.diffP90P10).toBeCloseTo(q.results[2].konPct - q.results[0].konPct, 12);
        // En rang-parameter har ingen verkan längre.
        const medRang = kvantilregressionAllaTau(fx.rows.map(r => ({ ...r })), { rang: () => () => 1 });
        expect(medRang.results).toEqual(q.results);
    });
    it('samma skattning som kvantilregression på kvantilDesign (appen och bootstrappen delar matrisen)', () => {
        const d = kvantilDesign(fx.rows.map(r => ({ ...r })), FORKLARINGSMODELL_STANDARD);
        const q = kvantilregressionAllaTau(fx.rows.map(r => ({ ...r })));
        for (const r of ickeTom(q.results)) expect(r.konPct).toBe(pct(kvantilregression(d.X, d.y, r.tau).beta[1]));
    });
    it('returnerar null när X är tom eller saknar kolumner', () => {
        expect(kvantilregression([], [])).toBeNull();
        expect(kvantilregression([], [], 0.5)).toBeNull();
        expect(kvantilregression([[]], [1], 0.5)).toBeNull();
    });
    it('konvergerat: hela β mot toleransen i lib, könskoefficienten för kortet', () => {
        const d = kvantilDesign(fx.rows.map(r => ({ ...r })), FORKLARINGSMODELL_STANDARD);
        // Vid τ = 0,9 kryper intercept och BAS-indikatorer vid varvtaket, men könskoefficienten står still.
        const p90 = kvantilregression(d.X, d.y, 0.9);
        expect(p90.konvergerat).toBe(false);
        expect(p90.andring[1]).toBeLessThan(1e-5);
        expect(kvantilregression(d.X, d.y, 0.9, 200).konvergerat).toBe(true);
        expect(kvantilregression(d.X, d.y, 0.5, 1).andring[1]).toBeGreaterThan(1e-5);
        expect(kvantilregressionAllaTau(fx.rows.map(r => ({ ...r }))).results.every(r => r.konvergerat === true)).toBe(true);
    });
});

// ---- Lönefil utan ålder (ADR-64): kön + BAS, inga ålderskolumner ----
/** 3 BAS × 2 kön, deterministiska löner, ålder 0 (ålderskolumnen saknas: inläsningen ger 0). */
function utanAlder(nPer = 30) {
    const rader = [];
    ['A', 'B', 'C'].forEach((bas, j) => {
        for (let i = 0; i < nPer; i++) {
            for (const kon of ['kvinna', 'man']) {
                const lon = 28000 + j * 3000 + (kon === 'man' ? 1200 : 0) + ((i * 37) % 23) * 90;
                rader.push({ bas, kon, lon, alder: 0, aid: '5301', yrke: '5301 Undersköterska' });
            }
        }
    });
    return rader;
}

describe('modellerna utan ålder i lönefilen (ADR-64)', () => {
    it('harAlderIRader: någon rad med ålder > 0', () => {
        expect(harAlderIRader(utanAlder())).toBe(false);
        expect(harAlderIRader([{ alder: 0 }, { alder: 41 }])).toBe(true);
        expect(harAlderIRader([])).toBe(false);
    });
    it('normaliseraForklaringsmodell tvingar bort ålder med en varning; standarden är oförändrad', () => {
        const { modell, varningar } = normaliseraForklaringsmodell({ bas: true, alder: true }, { harAlder: false });
        expect(modell.alder).toBe(false);
        expect(modell.bas).toBe(true);
        expect(varningar.join(' ')).toMatch(/ålder/i);
        expect(normaliseraForklaringsmodell(null, { harAlder: false }).modell.alder).toBe(false);
        expect(normaliseraForklaringsmodell(null).modell).toEqual({ ...FORKLARINGSMODELL_STANDARD });
        expect(FORKLARINGSMODELL_STANDARD.alder).toBe(true);
    });
    it('stegvisGap räknar kön och BAS utan åldersteg', () => {
        const steg = stegvisGap(utanAlder(), 0, ['A', 'B', 'C'], { golv: 10 });
        expect(steg.map(s => s.name)).not.toContain('+ Ålder');
        expect(steg[0].status).toBe('ok');
        expect(steg.find(s => s.name === '+ BAS-intervall').status).toBe('ok');
    });
    it('variabelTillfor utan ålder: fullmodellen är kön + BAS och ålder har ingen rad', () => {
        const t = variabelTillfor(utanAlder(), 0, ['A', 'B', 'C'], { golv: 10 });
        expect(t.full.status).toBe('ok');
        expect(t.rader.map(x => x.variabel)).not.toContain('alder');
        expect(t.forslag.tabort).not.toContain('alder');
    });
    it('[B3.3] gapPerBas kör kön utan ålderskolumn', () => {
        const ut = gapPerBas(utanAlder(), ['A', 'B', 'C'], { golv: 10 });
        expect(ut).toHaveLength(3);
        for (const b of ut) {
            expect(b.status).toBe('ok');
            expect(b.n).toBe(60);
            expect(Number.isFinite(b.gapPct)).toBe(true);
            expect(b.gapPct).toBeLessThan(0);
        }
    });
    it('blinderOaxaca delar upp på BAS utan ålder', () => {
        const bo = blinderOaxaca(utanAlder(), { golv: 10 });
        expect(bo).not.toBeNull();
        expect(bo.modell.alder).toBe(false);
        expect(Object.keys(bo.components)).not.toContain('age');
        expect(bo.n).toBe(180);
        expect(bo._raw.q + bo._raw.u + bo._raw.i).toBeCloseTo(bo._raw.rawGapLog, 9);
    });
    it('kvantilregressionAllaTau skattar utan ålderskolumn', () => {
        const q = kvantilregressionAllaTau(utanAlder());
        expect(q).not.toBeNull();
        expect(q.n).toBe(180);
        for (const r of q.results) expect(Number.isFinite(r.konPct)).toBe(true);
    });
    it('aldersjusteradSkillnad ger null utan ålder', () => {
        const r = utanAlder();
        expect(aldersjusteradSkillnad(r.filter(d => d.kon === 'kvinna'), r.filter(d => d.kon === 'man'))).toBeNull();
    });
});

describe('modellerna filtrerar själva bort rader de inte kan räkna', () => {
    const rader = () => fx.rows.map(r => ({ ...r }));
    const basList = [...new Set(fx.rows.map(r => r.bas))].sort();
    // En rad med okänt kön skulle annars kodas som man (kvinna = 0) och flytta könsgapet.
    const okand = () => ({ ...fx.rows[0], kon: 'okänt', lon: fx.rows[0].lon * 3 });
    const utanLon = () => ({ ...fx.rows[1], lon: 0 });
    const gap = steg => steg.map(s => [s.name, s.status, s.gapPct]);
    it('stegvisGap: rad med okänt kön eller lön 0 räknas inte', () => {
        const utan = stegvisGap(rader(), fx.ageMean, basList, { golv: 10 });
        const med = stegvisGap([...rader(), okand(), utanLon()], fx.ageMean, basList, { golv: 10 });
        expect(gap(med)).toEqual(gap(utan));
    });
    it('variabelTillfor: rad med okänt kön eller lön 0 räknas inte', () => {
        const utan = variabelTillfor(rader(), fx.ageMean, basList, { golv: 10, harYrke: true });
        const med = variabelTillfor([...rader(), okand(), utanLon()], fx.ageMean, basList, { golv: 10, harYrke: true });
        expect(med.full).toEqual(utan.full);
        expect(med.rader).toEqual(utan.rader);
    });
    it('rad med ålder 0 räknas inte när lönefilen har ålder', () => {
        const utan = stegvisGap(rader(), fx.ageMean, basList, { golv: 10 });
        const med = stegvisGap([...rader(), { ...fx.rows[2], alder: 0 }], fx.ageMean, basList, { golv: 10 });
        expect(gap(med)).toEqual(gap(utan));
    });
});

describe('ett utfall utan spridning har ingen regression att redovisa', () => {
    // 25 kvinnor och 25 män per intervall med olika åldrar; lon(kvinna, i) ger lönen.
    const rader = (lon, basar = ['A']) => basar.flatMap(bas => Array.from({ length: 50 }, (_, i) => {
        const kvinna = i < 25;
        return { kon: kvinna ? 'kvinna' : 'man', bas, alder: 25 + (i % 25), lon: lon(kvinna, i, bas), aid: `${bas}1`, yrke: 'Yrke' };
    }));
    const utanTal = r => { expect(r.pValue ?? null).toBeNull(); expect(r.ciLow ?? null).toBeNull(); expect(r.ciHigh ?? null).toBeNull(); expect(r.R2 ?? null).toBeNull(); };
    it('gapPerBas: alla i intervallet har samma lön, gapet är 0 och inget p-värde', () => {
        const [b] = gapPerBas(rader(() => 24000), ['A'], { golv: 10 });
        expect(b.status).toBe('ingen_spridning');
        expect(b.gapPct).toBe(0);
        utanTal(b);
    });
    it('gapPerBas: kvinnor på en lön och män på en annan, gapet är lönekvoten och inget p-värde', () => {
        const [b] = gapPerBas(rader(kv => (kv ? 22000 : 24000)), ['A'], { golv: 10 });
        expect(b.status).toBe('ingen_spridning');
        expect(b.gapPct).toBeCloseTo((22000 / 24000 - 1) * 100, 9);
        utanTal(b);
    });
    it('perBasRegression räknar inte ett intervall utan spridning som ett test', () => {
        const brus = (kv, i) => 24000 + 37 * ((i * 7) % 13) - (kv ? 300 : 0);
        const perBas = gapPerBas(rader((kv, i, bas) => (bas === 'A' ? 24000 : brus(kv, i)), ['A', 'B']), ['A', 'B'], { golv: 10 });
        expect(perBas.map(b => b.status)).toEqual(['ingen_spridning', 'ok']);
        expect(perBasRegression(perBas).antalTester).toBe(1);
    });
    it('stegen och huvudregressionen: samma lön i hela underlaget ger ingen skattning', () => {
        const alla = rader(() => 24000, ['A', 'B']);
        for (const s of stegvisGap(alla, 37, ['A', 'B'], { golv: 10 })) {
            expect(s.status).toBe('ingen_spridning');
            expect(s.gapPct).toBe(0);
        }
        const h = huvudregression(alla, { kInstalld: 10, golv: 10 });
        expect(h.errorCode).toBe('ingen_spridning');
        expect(justeradSkillnad(alla)).toMatchObject({ pct: 0, low: null, high: null });
    });
});

describe('Blinder-Oaxaca i verktygets tecken: kvinnor mot män', () => {
    // Kvinnorna finns mest i det högre BAS-intervallet men får 5 % mindre inom intervallet: den förklarade delen drar åt
    // kvinnornas fördel och den oförklarade åt männens.
    const rader = () => {
        const ut = [], lagg = (bas, kon, n, lon) => { for (let i = 0; i < n; i++) ut.push({ bas, kon, alder: 30 + (i % 20), lon: lon * (1 + ((i % 5) - 2) * 0.004) }); };
        lagg('A', 'kvinna', 10, 30000 * 0.95); lagg('A', 'man', 40, 30000);
        lagg('B', 'kvinna', 40, 40000 * 0.95); lagg('B', 'man', 10, 40000);
        return ut;
    };
    const medelLog = r => r.reduce((s, d) => s + Math.log(d.lon), 0) / r.length;
    it('den råa skillnaden är kvinnors genomsnittliga log-lön mot mäns, och andelarna behåller tecknet', () => {
        const r = rader(), bo = blinderOaxaca(r, { golv: 10 });
        const ra = (Math.exp(medelLog(r.filter(d => d.kon === 'kvinna')) - medelLog(r.filter(d => d.kon === 'man'))) - 1) * 100;
        expect(bo.rawGapPct).toBeCloseTo(ra, 9);
        expect(bo.rawGapPct).toBeGreaterThan(0);
        expect(bo.unexplainedPct).toBeLessThan(0);
        expect(bo.explainedPct).toBeGreaterThan(bo.rawGapPct);
        expect(bo.andelForklarad + bo.andelOforklarad).toBeCloseTo(100, 9);
        expect(bo.andelOforklarad).toBeLessThan(0);
        expect(bo).not.toHaveProperty('endowmentPct');
    });
    it('när kvinnor och män har exakt samma lön blir andelForklarad och andelOforklarad null', () => {
        const samma = [];
        for (const bas of ['A', 'B']) {
            for (let i = 0; i < 15; i++) {
                const alder = 28 + (i % 15);
                const lon = (bas === 'A' ? 30000 : 38000) * Math.exp(0.008 * (alder - 35) + ((i % 5) - 2) * 0.005);
                samma.push({ bas, kon: 'kvinna', alder, lon });
                samma.push({ bas, kon: 'man', alder, lon });
            }
        }
        const bo = blinderOaxaca(samma, { golv: 10 });
        expect(bo).not.toBeNull();
        expect(bo.rawGapPct).toBeCloseTo(0, 9);
        expect(bo.andelForklarad).toBeNull();
        expect(bo.andelOforklarad).toBeNull();
    });
});

describe('explainedShare vid teckenbyte och _regInomYrkesgrupp mot full design', () => {
    it('explainedShare bevarar tecken och blir över 100 % när kontrollvariablerna vänder gapets tecken', () => {
        const rader = [];
        const lagg = (bas, kon, n, basLon) => {
            for (let i = 0; i < n; i++) {
                const alder = 28 + (i % 12);
                const lon = basLon * (kon === 'kvinna' ? 1.03 : 1.0) * Math.exp(0.004 * (alder - 33) + ((i % 5) - 2) * 0.003);
                rader.push({ bas, kon, alder, lon, aid: `${bas}1`, yrke: `${bas}1 Yrke` });
            }
        };
        // Kvinnor dominerar lägre BAS A och tjänar 3 % mer inom varje BAS → råa skillnaden negativ, justerad positiv.
        lagg('A', 'kvinna', 20, 28000);
        lagg('A', 'man', 5, 28000);
        lagg('B', 'kvinna', 5, 42000);
        lagg('B', 'man', 20, 42000);
        const res = huvudregression(rader, { modell: { bas: true, alder: true, yrkesgrupp: false }, kInstalld: 10, golv: 10 });
        expect(res.error).toBeUndefined();
        const first = res.sequential[0].gapPct;
        const last = res.sequential[res.sequential.length - 2].gapPct;   // sista OLS-steget före + Yrkesgrupp
        expect(first).toBeLessThan(-0.1);
        expect(last).toBeGreaterThan(0);
        expect(res.explainedShare).toBeGreaterThan(100);
        expect(res.explainedShare).toBeCloseTo(((first - last) / first) * 100, 10);
    });

    it('huvudregression med yrkesgrupp: true ger samma tal och intervall som anpassaOLS med fulla gruppindikatorer', () => {
        const rader = [];
        const grupper = [
            { bas: 'A', aid: '101', basLon: 29000, nKv: 6, nMa: 5 },
            { bas: 'A', aid: '102', basLon: 32000, nKv: 5, nMa: 6 },
            { bas: 'B', aid: '201', basLon: 36000, nKv: 6, nMa: 5 },
            { bas: 'C', aid: '301', basLon: 41000, nKv: 5, nMa: 6 },
        ];
        let radIdx = 0;
        for (const g of grupper) {
            for (let i = 0; i < g.nKv + g.nMa; i++) {
                const kv = i < g.nKv;
                const alder = 26 + ((radIdx * 5) % 35);
                const brus = ((radIdx * 7) % 11 - 5) * 0.008;
                const lon = g.basLon * Math.exp((kv ? -0.06 : 0) + 0.005 * (alder - 40) + brus);
                rader.push({ bas: g.bas, aid: g.aid, yrke: `${g.aid} Yrke`, kon: kv ? 'kvinna' : 'man', alder, lon });
                radIdx++;
            }
        }
        const res = huvudregression(rader, { modell: { bas: true, alder: true, yrkesgrupp: true }, kInstalld: 10, golv: 5 });
        expect(res.error).toBeUndefined();
        expect(res.modell.yrkesgrupp).toBe(true);

        // Full designmatris med intercept + kön + centrerad ålder + en indikator per AID×BAS-grupp utom den första.
        const ageMean = rader.reduce((s, d) => s + d.alder, 0) / rader.length;
        const nycklar = [...new Set(rader.map(d => `${d.aid}|${d.bas}`))].sort();
        const gruppInd = nycklar.slice(1);
        const Xfull = rader.map(d => [
            1,
            d.kon === 'kvinna' ? 1 : 0,
            d.alder - ageMean,
            ...gruppInd.map(ny => (`${d.aid}|${d.bas}` === ny ? 1 : 0))
        ]);
        const yFull = rader.map(d => Math.log(d.lon));
        const full = fitOLSRef(Xfull, yFull);
        expect(full).not.toBeNull();

        const b = full.beta[1];
        const seR = Math.sqrt(full.vcovHC3[1][1]);
        const seC = Math.sqrt(full.vcovClassic[1][1]);
        const tq = tKvantil(0.975, full.n - full.k);
        expect(res.n).toBe(full.n);
        expect(res.k).toBe(full.k);
        expect(res.konPct).toBeCloseTo((Math.exp(b) - 1) * 100, 9);
        expect(res.pValue).toBeCloseTo(pVardeTvasidigt(b / seR, full.n, full.k), 9);
        expect(res.R2).toBeCloseTo(full.R2, 9);
        expect(res.adjR2).toBeCloseTo(full.adjR2, 9);
        expect(res.konPctLow).toBeCloseTo((Math.exp(b - tq * seR) - 1) * 100, 9);
        expect(res.konPctHigh).toBeCloseTo((Math.exp(b + tq * seR) - 1) * 100, 9);
        expect(res.konPctLowClassical).toBeCloseTo((Math.exp(b - tq * seC) - 1) * 100, 9);
        expect(res.konPctHighClassical).toBeCloseTo((Math.exp(b + tq * seC) - 1) * 100, 9);
    });
});
