// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * App- och integrationstester för jämförelse av två lönepolitiska målbilder (src/app/76-malbild-jamforelse.js).
 */
import { describe, it, expect } from 'vitest';
import { createAppWindow } from './helpers/app-harness.js';

function medTvaMalbilder(w) {
    w.__state.malbildJmf = {
        a: [
            { aid: '', bas: 'C', p10: 30000, med: 35000, p90: 40000 },
            { aid: '206017', bas: 'D', p10: 36000, med: 41000, p90: 47000 }
        ],
        aNamn: 'Målbild 2025',
        aFilnamn: 'malbild_2025.csv',
        b: [
            { aid: '', bas: 'C', p10: 32000, med: 37000, p90: 42500 },
            { aid: '206017', bas: 'D', p10: 37500, med: 42500, p90: 49000 }
        ],
        bNamn: 'Målbild 2026',
        bFilnamn: 'malbild_2026.csv'
    };
    w.eval('synkaJamforelseFlik(); synkaMalbildFilerKort();');
}

describe('målbildsjämförelse i appen', () => {
    it('[B6.12] låser upp Löneläget utan lönefil, döljer lönedatadelar och ritar båda diagrammen', () => {
        const w = createAppWindow();
        const d = w.document;
        const tab = d.getElementById('tab-benchmark');
        expect(tab.getAttribute('aria-disabled')).toBe('true');

        medTvaMalbilder(w);
        expect(tab.hasAttribute('aria-disabled')).toBe(false);
        expect(tab.hidden).toBe(false);

        w.__ritaFlik('benchmark');
        expect(d.getElementById('avsnitt-jmf-malbilder').open).toBe(true);
        expect(d.getElementById('avsnitt-jmf-bandkartor').hidden).toBe(true);
        expect(d.getElementById('avsnitt-jmf-statistik').hidden).toBe(true);

        const diffFig = d.getElementById('chart-malbild-diff')._figur;
        const spannFig = d.getElementById('chart-malbild-spann')._figur;
        expect(diffFig).toBeTruthy();
        expect(diffFig.lager[0].marke).toBe('stapel');
        expect(spannFig).toBeTruthy();
        expect(spannFig.lager.length).toBe(4);
        expect(d.querySelectorAll('#malbild-jmf-table tbody tr').length).toBe(2);

        // Byte av mått i förändringsdiagrammet till P10 uppdaterar diagrammet
        const sel = d.getElementById('malbild-diagram-matt');
        sel.value = 'p10';
        sel.dispatchEvent(new w.Event('change'));
        const diffP10 = d.getElementById('chart-malbild-diff')._figur;
        expect(diffP10.x.titel).toMatch(/P10/);
    });

    it('byter plats A ↔ B, avvisar personnummer i etikettfält och töms vid Rensa all data', () => {
        const w = createAppWindow();
        const d = w.document;
        medTvaMalbilder(w);
        w.__ritaFlik('benchmark');

        const forstaFore = d.getElementById('chart-malbild-diff')._figur.lager[0].data[0].x;
        expect(forstaFore).toBeGreaterThan(0);

        d.getElementById('btn-malbild-byt').click();
        expect(w.__state.malbildJmf.aNamn).toBe('Målbild 2026');
        const forstaEfter = d.getElementById('chart-malbild-diff')._figur.lager[0].data[0].x;
        expect(forstaEfter).toBeLessThan(0);

        // Personnummer i etikettfält avvisas
        const namnA = d.getElementById('malbild-a-namn');
        namnA.value = '19800101-1234';
        namnA.dispatchEvent(new w.Event('input'));
        expect(w.__state.malbildJmf.aNamn).toBe('Målbild 2026');
        expect(d.getElementById('malbild-a-namn-fel').hidden).toBe(false);

        // Global rensning nollställer både state och filter
        w.eval('_rensaAllData()');
        expect(w.__state.malbildJmf.a.length).toBe(0);
        expect(w.__state.malbildJmf.b.length).toBe(0);
        expect(d.getElementById('tab-benchmark').getAttribute('aria-disabled')).toBe('true');
    });

    it('visar konsekvensanalys med könsuppdelning när lönefil (demodata) är inläst', () => {
        const w = createAppWindow();
        const d = w.document;
        w.__lasInDemodata();
        medTvaMalbilder(w);
        w.__ritaFlik('benchmark');

        expect(d.getElementById('malbild-jmf-konsekvens')).not.toBeNull();
        expect(d.querySelectorAll('#malbild-konsekvens-kon-table tbody tr').length).toBe(2);
    });
});
