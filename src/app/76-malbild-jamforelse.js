// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ====================================================================
// 76-malbild-jamforelse.js — Jämförelse av två lönepolitiska målbilder
//
// Låter användaren ladda upp två lönepolitiska målbilder (Målbild A och Målbild B)
// och jämföra P10, median, P90, bandbredd samt tillkomna/borttagna grupper.
// Fungerar helt utan lönefil; när en lönefil är inläst visas även en frivillig
// konsekvensanalys mot organisationens löner med k-tröskelmaskering.
// ====================================================================

import { jamforMalbilder, konsekvensMotLoner, tolkaMalbildRader } from '../lib/malbild-jamforelse.js';
import { normaliseraNamn, personOrd } from '../lib/namn.js';
import { liknarPersonuppgift } from '../lib/organisationspaket.js';
import { namnFranFil } from '../lib/referens.js';
import { svKr, svPct, svTal } from '../lib/talformat.js';
import { stor } from '../lib/termer.js';
import { esc } from './01-html-och-tillganglighet.js';
import { doljLaddning, hamtaFalt, visaLaddning } from './03-hjalpfunktioner.js';
import { aktiveraSortering } from './05-tabeller-och-lankar.js';
import { kTroskel } from './06-k-troskel.js';
import { kMaskNot } from './06-maskeringsnoter.js';
import { T } from './09-termer.js';
import { rensaFigur, ritaFigur } from './10-diagramritare.js';
import { PALETT } from './10-diagramtema.js';
import { hamtaData, laggTillTabellverktyg, state } from './12-tillstand.js';
import { aterstallFilruta, lasTabellfil, markeraFilrutaInlast, ritaFilrutor } from './32-filinlasning.js';
import { synkaJamforelseFlik } from './38-referensfiler.js';
import { _laSlutsats } from './41-lika-arbete.js';

const POLICY_SYNONYMER = [
    ['bas'],
    ['aid', 'yrkeskod', 'befattningskod'],
    ['p10', '10e', '10'],
    ['median', 'med'],
    ['p90', '90e', '90']
];

let _statusFilter = 'alla';
let _basFilter = '';
let _diagramMatt = 'med';

const _DIAGRAM_MATT = {
    med:   { label: 'Median',             titel: 'medianlön',       pct: 'medDiffPct',   kr: 'medDiffKr',   a: r => r.a?.med,   b: r => r.b?.med },
    p10:   { label: 'P10 (golv)',         titel: 'P10',             pct: 'p10DiffPct',   kr: 'p10DiffKr',   a: r => r.a?.p10,   b: r => r.b?.p10 },
    p90:   { label: 'P90 (tak)',          titel: 'P90',             pct: 'p90DiffPct',   kr: 'p90DiffKr',   a: r => r.a?.p90,   b: r => r.b?.p90 },
    bredd: { label: 'Bandbredd (P90 − P10)', titel: 'bandbredd',    pct: 'breddDiffPct', kr: 'breddDiffKr', a: r => r.breddA,   b: r => r.breddB }
};

function _malbildNamn(slot) {
    const m = state.malbildJmf;
    if (slot === 'a') return m.aNamn || 'Målbild A';
    return m.bNamn || 'Målbild B';
}

function _dubblettText(n) {
    return n ? ` · ${n} ${n === 1 ? 'rad har' : 'rader har'} samma AID och BAS som en tidigare rad; den första används` : '';
}

function _rensaStatusEl(id) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.className = 'status-msg'; }
}

function _uppdateraKortStatus(slot) {
    const m = state.malbildJmf;
    const rader = slot === 'a' ? m.a : m.b;
    const namn = slot === 'a' ? m.aNamn : m.bNamn;
    const filnamn = slot === 'a' ? m.aFilnamn : m.bFilnamn;

    const kortIds = [`upload-cell-malbild-${slot}`, `upload-cell-malbild-${slot}-filer`];
    for (const kortId of kortIds) {
        const cell = document.getElementById(kortId);
        if (!cell) continue;
        const fnEl = cell.querySelector('.upload-filnamn');
        if (rader.length) {
            markeraFilrutaInlast(kortId, 'Inläst');
            if (fnEl) fnEl.textContent = filnamn || namn || `Målbild ${slot.toUpperCase()}`;
        } else {
            aterstallFilruta(kortId, 'upload-cell optional', 'Valfritt');
            if (fnEl) fnEl.textContent = '';
        }
    }

    const inputNamn = /** @type {HTMLInputElement|null} */ (document.getElementById(`malbild-${slot}-namn`));
    if (inputNamn && document.activeElement !== inputNamn) {
        inputNamn.value = rader.length ? namn : '';
    }
    const namnRad = document.getElementById(`malbild-${slot}-namn-rad`);
    if (namnRad) namnRad.hidden = !rader.length;
}

/** Synkar uppladdningskorten i Filer och kvalitet och i Löneläget mot state.malbildJmf. */
export function synkaMalbildFilerKort() {
    _uppdateraKortStatus('a');
    _uppdateraKortStatus('b');

    const harNagon = state.malbildJmf.a.length > 0 || state.malbildJmf.b.length > 0;
    const harBada = state.malbildJmf.a.length > 0 && state.malbildJmf.b.length > 0;

    const btnByt = /** @type {HTMLButtonElement|null} */ (document.getElementById('btn-malbild-byt'));
    if (btnByt) btnByt.disabled = !harNagon;
    const btnRensa = /** @type {HTMLButtonElement|null} */ (document.getElementById('btn-malbild-rensa'));
    if (btnRensa) btnRensa.disabled = !harNagon;

    const btnFilerOppna = /** @type {HTMLButtonElement|null} */ (document.getElementById('btn-malbild-filer-oppna'));
    if (btnFilerOppna) btnFilerOppna.disabled = !harNagon;

    for (const slot of ['a', 'b']) {
        const btnHamta = /** @type {HTMLButtonElement|null} */ (document.getElementById(`btn-malbild-${slot}-hamta-policy`));
        if (btnHamta) btnHamta.hidden = !(state.policy && state.policy.length > 0);
    }

    const filerSammanfattning = document.getElementById('malbild-filer-sammanfattning');
    if (filerSammanfattning) {
        if (harBada) {
            filerSammanfattning.textContent = `Redo: ${_malbildNamn('a')} (${state.malbildJmf.a.length} rader) jämförs med ${_malbildNamn('b')} (${state.malbildJmf.b.length} rader).`;
        } else if (harNagon) {
            filerSammanfattning.textContent = 'En målbild är inläst. Läs in den andra målbilden för att se jämförelsen.';
        } else {
            filerSammanfattning.textContent = 'Läs in två målbildsfiler (.csv eller .xlsx) för att jämföra dem i Löneläget.';
        }
    }
}

function _lasInMalbildFil(slot, file) {
    if (!file) return;
    const statusIds = [`malbild-${slot}-status`, `malbild-${slot}-filer-status`];
    visaLaddning();
    lasTabellfil(file, POLICY_SYNONYMER, res => {
        doljLaddning();
        if (!res.ok) {
            for (const id of statusIds) {
                const el = document.getElementById(id);
                if (el) { el.textContent = '' + res.error; el.className = 'status-msg error'; }
            }
            return;
        }
        const tolkad = tolkaMalbildRader(res.rows, hamtaFalt);
        if (!tolkad.rader.length) {
            for (const id of statusIds) {
                const el = document.getElementById(id);
                if (el) {
                    el.textContent = 'Inga giltiga rader — varje rad behöver en BAS-kolumn, en AID-kolumn eller båda, och inga negativa värden.';
                    el.className = 'status-msg error';
                }
            }
            return;
        }
        const namn = namnFranFil(file.name);
        if (slot === 'a') {
            state.malbildJmf.a = tolkad.rader;
            state.malbildJmf.aNamn = namn;
            state.malbildJmf.aFilnamn = file.name;
        } else {
            state.malbildJmf.b = tolkad.rader;
            state.malbildJmf.bNamn = namn;
            state.malbildJmf.bFilnamn = file.name;
        }

        const nAid = tolkad.rader.filter(p => p.aid).length;
        const nBas = tolkad.rader.filter(p => p.bas && !p.aid).length;
        const src = res.encoding === 'XLSX' ? res.format : res.encoding;
        const msg = `${tolkad.rader.length} ${tolkad.rader.length === 1 ? 'rad inläst' : 'rader inlästa'}`
            + (nAid ? ` (${nBas} per ${T.niva.en}, ${nAid} per ${T.kod.en})` : ` (per ${T.niva.en})`)
            + (tolkad.ejLasta ? ` · ${tolkad.ejLasta} ${tolkad.ejLasta === 1 ? 'rad' : 'rader'} utan BAS och AID eller med negativt värde lästes inte` : '')
            + _dubblettText(tolkad.dubbletter)
            + ` · ${src}`;

        for (const id of statusIds) {
            const el = document.getElementById(id);
            if (el) { el.textContent = msg; el.className = 'status-msg success'; }
        }

        synkaJamforelseFlik();
        synkaMalbildFilerKort();
        ritaFilrutor();
        ritaMalbildJamforelse();
    }, 'stallningstagande');
}

function _kopplaFilInput(inputId, slot) {
    const input = /** @type {HTMLInputElement|null} */ (document.getElementById(inputId));
    if (!input) return;
    input.addEventListener('change', e => {
        const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
        if (!file) return;
        /** @type {HTMLInputElement} */ (e.target).value = '';
        _lasInMalbildFil(slot, file);
    });
}

function _formateraKrDiff(v) {
    if (v == null || !isFinite(v)) return '–';
    if (v === 0) return '0 kr';
    return v > 0 ? `+${svKr(v)}` : svKr(v);
}

function _formateraPctDiff(v) {
    if (v == null || !isFinite(v)) return '–';
    if (v === 0) return '0,0 %';
    return v > 0 ? `+${svPct(v, 1)}` : svPct(v, 1);
}

function _statusEtikett(r) {
    if (r.status === 'ny') return 'Tillkommen i B';
    if (r.status === 'borttagen') return 'Borttagen i B';
    return r.andrad ? 'Ändrad' : 'Oförändrad';
}

function _figurDiffProcent(rader, namnA, namnB, matt = 'med') {
    const cfg = _DIAGRAM_MATT[matt] || _DIAGRAM_MATT.med;
    const gem = rader.filter(r => r.status === 'gemensam' && r[cfg.pct] != null);
    if (!gem.length) return null;
    const sorterade = [...gem].sort((x, y) => y[cfg.pct] - x[cfg.pct]);
    const namn = r => r.etikett;
    const varden = sorterade.map(r => +r[cfg.pct].toFixed(2));
    const minX = Math.min(0, ...varden);
    const maxX = Math.max(0, ...varden);
    const pad = Math.max(1, (maxX - minX) * 0.12);
    return {
        beskrivning: `Procentuell förändring av målbildens ${cfg.titel} från ${namnA} till ${namnB} per grupp`,
        paneler: 'auto',
        y: { skala: 'band', ordning: sorterade.map(namn), etikettMax: 34 },
        x: { skala: 'linjar', titel: `Förändring i ${cfg.titel} (%)`, format: 'pct', doman: [minX - pad, maxX + pad], nollinje: true },
        hojd: Math.max(240, 70 + Math.min(15, sorterade.length) * 28),
        legend: false,
        lager: [{
            marke: 'stapel',
            riktning: 'liggande',
            serie: `Förändring (${cfg.label})`,
            data: sorterade.map(r => ({
                y: namn(r),
                x: +r[cfg.pct].toFixed(2),
                krDiff: r[cfg.kr],
                valA: cfg.a(r),
                valB: cfg.b(r),
                farg: r[cfg.pct] > 0 ? PALETT.semantic.ok : r[cfg.pct] < 0 ? PALETT.semantic.fel : PALETT.semantic.neutral,
                etikett: _formateraPctDiff(r[cfg.pct])
            })),
            tips: d => [
                [d.y],
                [namnA, svKr(d.valA)],
                [namnB, svKr(d.valB)],
                ['Förändring', `${_formateraPctDiff(d.x)} (${_formateraKrDiff(d.krDiff)})`]
            ]
        }]
    };
}

function _figurSpannJamforelse(rader, namnA, namnB) {
    const gem = rader.filter(r => r.status === 'gemensam' && r.a && r.b && r.a.p90 > r.a.p10 && r.b.p90 > r.b.p10);
    if (!gem.length) return null;
    const namn = r => r.etikett;
    const allaBelopp = gem.flatMap(r => [r.a.p10, r.a.p90, r.b.p10, r.b.p90]);
    const minY = Math.min(...allaBelopp) * 0.96;
    const maxY = Math.max(...allaBelopp) * 1.03;

    return {
        beskrivning: `Lönespann (P10–P90) och median i ${namnA} jämfört med ${namnB}`,
        paneler: 'auto',
        y: { skala: 'band', ordning: gem.map(namn), etikettMax: 34 },
        x: { skala: 'linjar', titel: 'Månadslön (kr)', format: 'kr', doman: [minY, maxY] },
        hojd: Math.max(260, 80 + Math.min(15, gem.length) * 30),
        lager: [
            {
                marke: 'intervall',
                riktning: 'liggande',
                serie: `${namnA} (P10–P90)`,
                farg: PALETT.semantic.spann,
                tjocklek: 12,
                data: gem.map(r => ({ y: namn(r), lag: r.a.p10, hog: r.a.p90, med: r.a.med })),
                tips: d => [[d.y], [namnA, `P10 ${svKr(d.lag)} · Median ${svKr(d.med)} · P90 ${svKr(d.hog)}`]]
            },
            {
                marke: 'punkt',
                symbol: 'streck',
                serie: `${namnA} median`,
                farg: PALETT.semantic.neutral,
                storlek: 5,
                legend: false,
                data: gem.map(r => ({ y: namn(r), x: r.a.med })),
                tips: d => [[d.y], [`${namnA} median`, svKr(d.x)]]
            },
            {
                marke: 'intervall',
                riktning: 'liggande',
                serie: `${namnB} (P10–P90)`,
                farg: PALETT.serie[0],
                opacitet: 0.6,
                tjocklek: 6,
                data: gem.map(r => ({ y: namn(r), lag: r.b.p10, hog: r.b.p90, med: r.b.med })),
                tips: d => [[d.y], [namnB, `P10 ${svKr(d.lag)} · Median ${svKr(d.med)} · P90 ${svKr(d.hog)}`]]
            },
            {
                marke: 'punkt',
                serie: `${namnB} median`,
                farg: PALETT.serie[0],
                storlek: 4.5,
                data: gem.map(r => ({ y: namn(r), x: r.b.med })),
                tips: d => [[d.y], [`${namnB} median`, svKr(d.x)]]
            }
        ]
    };
}

function _ritaKonsekvensHtml(konsekvens, namnA, namnB) {
    const d = hamtaData();
    if (!d.length) {
        return `<p class="text-dampad-sm marg-0"><strong>Konsekvensanalys mot löner:</strong> Om du även läser in organisationens lönefil under <em>Filer och kvalitet</em> visas här hur många anställda som hamnar under P10, inom spannet och över P90 i respektive målbild.</p>`;
    }
    if (!konsekvens) {
        return `<p class="text-dampad-sm marg-0">Ingen av de inlästa löneraderna matchar ett giltigt spann (P10 &lt; P90) i både ${esc(namnA)} och ${esc(namnB)}.</p>`;
    }

    const t = konsekvens.totalt;
    const k = kTroskel();
    const maskA = t.maskeraTotalA;
    const maskB = t.maskeraTotalB;
    const underText = (maskA || maskB)
        ? `Färre än ${k} ${personOrd(k)}`
        : `${svTal(t.underA, 0)} (${svPct(t.underPctA, 1)}) till ${svTal(t.underB, 0)} (${svPct(t.underPctB, 1)})`;
    const overText = (maskA || maskB)
        ? `Färre än ${k} ${personOrd(k)}`
        : `${svTal(t.overA, 0)} (${svPct(t.overPctA, 1)}) till ${svTal(t.overB, 0)} (${svPct(t.overPctB, 1)})`;
    const overgangText = t.maskeraOvergang
        ? `Färre än ${k} ${personOrd(k)} i gemensamt spann`
        : `+${svTal(t.nyaUnder, 0)} hamnar under P10 · ${svTal(t.lamnarUnder, 0)} lämnar under P10`;

    const utelamnade = [];
    const tabellRader = konsekvens.grupper.map(g => {
        const gruppNamn = g.yrke && !String(g.yrke).startsWith(g.aid) ? `${g.aid} ${g.yrke}` : (g.yrke || g.aid);
        if (g.tier === 'masked' || g.sekundarMaskerad) {
            utelamnade.push(gruppNamn);
            return '';
        }
        const cellA = !g.harA ? '–' : g.tier === 'count' ? `${g.underA} av ${g.n} under P10` : `${g.underA} / ${g.inomA} / ${g.overA}`;
        const cellB = !g.harB ? '–' : g.tier === 'count' ? `${g.underB} av ${g.n} under P10` : `${g.underB} / ${g.inomB} / ${g.overB}`;
        const posA = g.tier === 'full' && g.medianPosA != null ? svPct(g.medianPosA * 100, 0) : (g.tier === 'count' ? `Endast antal (n < ${k})` : '–');
        const posB = g.tier === 'full' && g.medianPosB != null ? svPct(g.medianPosB * 100, 0) : (g.tier === 'count' ? `Endast antal (n < ${k})` : '–');
        return `<tr>
            <td>${esc(gruppNamn)}</td>
            <td>${esc(g.bas)}</td>
            <td class="t-hoger">${g.n}</td>
            <td class="t-mitt">${cellA}</td>
            <td class="t-mitt">${cellB}</td>
            <td class="t-hoger">${posA}</td>
            <td class="t-hoger">${posB}</td>
        </tr>`;
    }).join('');

    const konRad = (etikettKon, kd) => {
        if (!kd || (!kd.nMatchA && !kd.nMatchB)) return '';
        const maskAntal = kd.maskeradA || kd.maskeradB || kd.maskeradOvergang;
        const nText = maskAntal ? '–' : svTal(kd.nGemensam, 0);
        const u = (kd.maskeradA || kd.maskeradB)
            ? `Färre än ${k} ${personOrd(k)}`
            : `${svPct(kd.underPctA, 1)} till ${svPct(kd.underPctB, 1)}`;
        const o = (kd.maskeradA || kd.maskeradB)
            ? `Färre än ${k} ${personOrd(k)}`
            : `${svPct(kd.overPctA, 1)} till ${svPct(kd.overPctB, 1)}`;
        const ov = kd.maskeradOvergang
            ? `Färre än ${k} ${personOrd(k)}`
            : `${svTal(kd.nyaUnder, 0)} nya / ${svTal(kd.lamnarUnder, 0)} lämnar`;
        return `<tr>
            <td>${etikettKon}</td>
            <td class="t-hoger">${nText}</td>
            <td class="t-mitt">${u}</td>
            <td class="t-mitt">${o}</td>
            <td class="t-mitt">${ov}</td>
        </tr>`;
    };
    const konRader = [konRad('Kvinnor', konsekvens.perKon?.kvinnor), konRad('Män', konsekvens.perKon?.man)].filter(Boolean).join('');
    const underTextMeta = (maskA || maskB) ? `Under minsta gruppstorlek (${k} ${personOrd(k)})` : `Matchade i A: ${svTal(t.nMatchA, 0)} · i B: ${svTal(t.nMatchB, 0)}`;
    const gemTextMeta = t.maskeraOvergang ? `Under minsta gruppstorlek (${k} ${personOrd(k)})` : `Gemensamt spann: ${svTal(t.nGemensam, 0)} anställda`;

    return `
        <h3 class="fs-lg marg-0-0-8">Konsekvensanalys mot inlästa löner</h3>
        <p class="text-dampad-sm marg-0-0-12">Hur organisationens ${svTal(t.nTotal, 0)} anställda ligger mot spannet (under P10 / inom spann / över P90) i ${esc(namnA)} jämfört med ${esc(namnB)}.</p>
        <div class="slutsatser marg-b-12">
            ${_laSlutsats('Under P10 (A till B)', underText, underTextMeta)}
            ${_laSlutsats('Över P90 (A till B)', overText, gemTextMeta)}
            ${_laSlutsats('Rörelser över P10-gränsen', t.maskeraOvergang ? 'Maskerat' : `${svTal(t.nyaUnder, 0)} nya under P10`, overgangText)}
        </div>
        ${konRader ? `<div class="table-container marg-b-12">
            <table id="malbild-konsekvens-kon-table" class="data-table fs-sm" aria-label="Könsuppdelad konsekvensanalys mellan målbild A och B">
                <thead>
                    <tr>
                        <th>Påverkan per kön</th>
                        <th class="t-hoger">N (gemensamt spann)</th>
                        <th class="t-mitt">Under P10 (A till B)</th>
                        <th class="t-mitt">Över P90 (A till B)</th>
                        <th class="t-mitt">Nya / lämnar under P10</th>
                    </tr>
                </thead>
                <tbody>${konRader}</tbody>
            </table>
        </div>` : ''}
        <div class="table-container">
            <table id="malbild-konsekvens-table" class="data-table fs-sm" aria-label="Konsekvensanalys per ${esc(T.enhet.en)} mellan målbild A och B">
                <thead>
                    <tr>
                        <th>${stor(T.enhet.en)}</th>
                        <th>BAS</th>
                        <th class="t-hoger">N</th>
                        <th class="t-mitt">${esc(namnA)} (under/inom/över)</th>
                        <th class="t-mitt">${esc(namnB)} (under/inom/över)</th>
                        <th class="t-hoger">Medianläge A</th>
                        <th class="t-hoger">Medianläge B</th>
                    </tr>
                </thead>
                <tbody>${tabellRader || '<tr><td colspan="7" class="text-dampad-sm">Inga grupper når minsta gruppstorlek för redovisning.</td></tr>'}</tbody>
            </table>
        </div>
        ${utelamnade.length ? kMaskNot(utelamnade, `${T.enhet.en}|${T.enhet.fl}`) : ''}`;
}

/** Ritar jämförelsen av Målbild A och Målbild B i Löneläget. */
export function ritaMalbildJamforelse() {
    const wrap = document.getElementById('malbild-jmf-innehall');
    if (!wrap) return;

    const konsekvensEl = document.getElementById('malbild-jmf-konsekvens');
    const m = state.malbildJmf;
    const harA = m.a.length > 0;
    const harB = m.b.length > 0;
    if (!harA || !harB) {
        wrap.querySelectorAll('[id^="chart-"]').forEach(el => rensaFigur(el));
        wrap.innerHTML = `<p class="text-dampad-sm marg-t-12">${
            !harA && !harB
                ? 'Läs in två målbildsfiler ovan (Målbild A och Målbild B) för att se jämförelsen.'
                : 'En målbild är inläst. Läs in den andra målbilden för att visa jämförelsen.'
        }</p>`;
        if (konsekvensEl) {
            konsekvensEl.innerHTML = '';
            konsekvensEl.hidden = true;
        }
        return;
    }

    const namnA = _malbildNamn('a');
    const namnB = _malbildNamn('b');
    const jmf = jamforMalbilder(m.a, m.b);
    const s = jmf.sammanfattning;

    const basAlternativ = [...new Set(jmf.rader.map(r => r.bas).filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y), 'sv'));
    if (_basFilter && !basAlternativ.includes(_basFilter)) _basFilter = '';

    const filtrerade = jmf.rader.filter(r => {
        if (_statusFilter === 'andrade' && !(r.status === 'gemensam' && r.andrad)) return false;
        if (_statusFilter === 'nya' && r.status !== 'ny') return false;
        if (_statusFilter === 'borttagna' && r.status !== 'borttagen') return false;
        if (_basFilter && r.bas !== _basFilter) return false;
        return true;
    });

    const lyftText = s.storstaLyft
        ? `${s.storstaLyft.etikett} (${_formateraPctDiff(s.storstaLyft.medDiffPct)})`
        : 'Inga höjningar';
    const sankText = s.storstaSankning
        ? `${s.storstaSankning.etikett} (${_formateraPctDiff(s.storstaSankning.medDiffPct)})`
        : 'Inga sänkningar i medianlön';

    const tabellRader = filtrerade.map(r => {
        const statusKlass = r.status === 'ny' ? 'fg-ok' : r.status === 'borttagen' ? 'f-kritisk' : r.andrad ? '' : 'f-dampad';
        const medDiffKlass = r.medDiffKr > 0 ? 'fg-ok halvfet' : r.medDiffKr < 0 ? 'f-kritisk halvfet' : '';
        return `<tr>
            <td>${esc(r.etikett)}</td>
            <td class="${statusKlass}">${esc(_statusEtikett(r))}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.a ? r.a.p10 : ''}">${r.a ? svKr(r.a.p10) : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.b ? r.b.p10 : ''}">${r.b ? svKr(r.b.p10) : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.p10DiffPct ?? ''}">${r.status === 'gemensam' ? `${_formateraKrDiff(r.p10DiffKr)} (${_formateraPctDiff(r.p10DiffPct)})` : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.a ? r.a.med : ''}">${r.a ? svKr(r.a.med) : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.b ? r.b.med : ''}">${r.b ? svKr(r.b.med) : '–'}</td>
            <td class="t-hoger tabelltal ${medDiffKlass}" data-sort-value="${r.medDiffPct ?? ''}">${r.status === 'gemensam' ? `${_formateraKrDiff(r.medDiffKr)} (${_formateraPctDiff(r.medDiffPct)})` : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.a ? r.a.p90 : ''}">${r.a ? svKr(r.a.p90) : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.b ? r.b.p90 : ''}">${r.b ? svKr(r.b.p90) : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.p90DiffPct ?? ''}">${r.status === 'gemensam' ? `${_formateraKrDiff(r.p90DiffKr)} (${_formateraPctDiff(r.p90DiffPct)})` : '–'}</td>
            <td class="t-hoger tabelltal" data-sort-value="${r.breddDiffKr ?? ''}">${r.breddA != null && r.breddB != null ? `${svKr(r.breddA)} till ${svKr(r.breddB)} (${_formateraKrDiff(r.breddDiffKr)})` : (r.breddB != null ? svKr(r.breddB) : r.breddA != null ? svKr(r.breddA) : '–')}</td>
        </tr>`;
    }).join('');

    const loner = hamtaData();
    const konsekvens = loner.length ? konsekvensMotLoner(loner, m.a, m.b, kTroskel()) : null;

    wrap.innerHTML = `
        <div class="slutsatser marg-t-16">
            ${_laSlutsats('Matchade grupper', `${svTal(s.gemensamma, 0)} gemensamma`, `${s.andrade} ändrade · ${s.tillkomna} tillkomna · ${s.borttagna} borttagna`)}
            ${_laSlutsats('Medianförändring (Median)', _formateraPctDiff(s.med.medianPct), `${_formateraKrDiff(s.med.medianKr)} · P10: ${_formateraPctDiff(s.p10.medianPct)} · P90: ${_formateraPctDiff(s.p90.medianPct)}`)}
            ${_laSlutsats('Största lyft / sänkning', lyftText, sankText)}
            ${_laSlutsats('Bandbredd (P90 − P10)', _formateraKrDiff(s.bredd.medianKr), `Medianförändring: ${_formateraPctDiff(s.bredd.medianPct)} · ${s.med.hojda} höjda, ${s.med.sankta} sänkta`)}
        </div>

        <div class="benchmark-metric-bar marg-t-12">
            <label class="jmf-filter"><span>Visa status</span>
                <select id="malbild-filter-status" class="form-select">
                    <option value="alla"${_statusFilter === 'alla' ? ' selected' : ''}>Alla (${jmf.rader.length})</option>
                    <option value="andrade"${_statusFilter === 'andrade' ? ' selected' : ''}>Endast ändrade (${s.andrade})</option>
                    <option value="nya"${_statusFilter === 'nya' ? ' selected' : ''}>Tillkomna i B (${s.tillkomna})</option>
                    <option value="borttagna"${_statusFilter === 'borttagna' ? ' selected' : ''}>Borttagna i B (${s.borttagna})</option>
                </select>
            </label>
            <label class="jmf-filter"><span data-term-template="{Niva.en}">${stor(T.niva.en)}</span>
                <select id="malbild-filter-bas" class="form-select">
                    <option value="">Alla</option>
                    ${basAlternativ.map(b => `<option value="${esc(b)}"${_basFilter === b ? ' selected' : ''}>BAS ${esc(b)}</option>`).join('')}
                </select>
            </label>
        </div>

        <div class="card marg-t-12">
            <div class="chart-header rad-bryt-mitt gap-12 mellan marg-b-8">
                <h3 class="fs-lg marg-0">Förändring av ${esc((_DIAGRAM_MATT[_diagramMatt] || _DIAGRAM_MATT.med).titel)} (${esc(namnA)} till ${esc(namnB)})</h3>
                <label class="jmf-filter"><span>Mått</span>
                    <select id="malbild-diagram-matt" class="form-select">
                        ${Object.entries(_DIAGRAM_MATT).map(([k, v]) => `<option value="${k}"${_diagramMatt === k ? ' selected' : ''}>${v.label}</option>`).join('')}
                    </select>
                </label>
            </div>
            <div id="chart-malbild-diff"></div>
        </div>

        <div class="card marg-t-12">
            <h3 class="fs-lg marg-0-0-8">Lönespann P10–P90 och median (${esc(namnA)} mot ${esc(namnB)})</h3>
            <div id="chart-malbild-spann"></div>
        </div>

        <div class="card marg-t-16">
            <h3 class="fs-lg marg-0-0-8">Jämförelsetabell per grupp</h3>
            <div class="table-container">
                <table id="malbild-jmf-table" class="data-table fs-sm" aria-label="Jämförelse mellan ${esc(namnA)} och ${esc(namnB)}">
                    <thead>
                        <tr>
                            <th>Grupp</th>
                            <th>Status</th>
                            <th class="t-hoger">P10 A</th>
                            <th class="t-hoger">P10 B</th>
                            <th class="t-hoger">Δ P10</th>
                            <th class="t-hoger">Median A</th>
                            <th class="t-hoger">Median B</th>
                            <th class="t-hoger">Δ Median</th>
                            <th class="t-hoger">P90 A</th>
                            <th class="t-hoger">P90 B</th>
                            <th class="t-hoger">Δ P90</th>
                            <th class="t-hoger">Bandbredd A till B</th>
                        </tr>
                    </thead>
                    <tbody>${tabellRader || '<tr><td colspan="12" class="text-dampad-sm">Inga rader matchar aktuellt filter.</td></tr>'}</tbody>
                </table>
            </div>
        </div>
    `;

    if (konsekvensEl) {
        konsekvensEl.hidden = false;
        konsekvensEl.innerHTML = _ritaKonsekvensHtml(konsekvens, namnA, namnB);
    }

    const diffEl = document.getElementById('chart-malbild-diff');
    const figDiff = _figurDiffProcent(filtrerade, namnA, namnB, _diagramMatt);
    if (diffEl && figDiff) ritaFigur(diffEl, figDiff);
    else if (diffEl) { rensaFigur(diffEl); diffEl.innerHTML = '<p class="text-dampad-sm">Inga gemensamma rader med positivt värde i urvalet att visa i diagrammet.</p>'; }

    const spannEl = document.getElementById('chart-malbild-spann');
    const figSpann = _figurSpannJamforelse(filtrerade, namnA, namnB);
    if (spannEl && figSpann) ritaFigur(spannEl, figSpann);
    else if (spannEl) { rensaFigur(spannEl); spannEl.innerHTML = '<p class="text-dampad-sm">Inga gemensamma rader med giltigt spann (P10 &lt; P90) i urvalet att visa i diagrammet.</p>'; }

    document.getElementById('malbild-filter-status')?.addEventListener('change', e => {
        _statusFilter = /** @type {HTMLSelectElement} */ (e.target).value;
        ritaMalbildJamforelse();
    });
    document.getElementById('malbild-filter-bas')?.addEventListener('change', e => {
        _basFilter = /** @type {HTMLSelectElement} */ (e.target).value;
        ritaMalbildJamforelse();
    });
    document.getElementById('malbild-diagram-matt')?.addEventListener('change', e => {
        _diagramMatt = /** @type {HTMLSelectElement} */ (e.target).value;
        ritaMalbildJamforelse();
    });

    aktiveraSortering('malbild-jmf-table');
    laggTillTabellverktyg('malbild-jmf-table', 'malbild-jamforelse');
    if (konsekvens) {
        if (document.getElementById('malbild-konsekvens-kon-table')) {
            aktiveraSortering('malbild-konsekvens-kon-table');
            laggTillTabellverktyg('malbild-konsekvens-kon-table', 'malbild-konsekvens-kon');
        }
        aktiveraSortering('malbild-konsekvens-table');
        laggTillTabellverktyg('malbild-konsekvens-table', 'malbild-konsekvens');
    }
}

function _hamtaInlastStallningstagande(slot) {
    if (!state.policy || !state.policy.length) return;
    const namn = state.policyNamn || 'Inläst ställningstagande';
    const filnamn = state.filnamn.policy || null;
    if (slot === 'a') {
        state.malbildJmf.a = state.policy.map(p => ({ ...p }));
        state.malbildJmf.aNamn = namn;
        state.malbildJmf.aFilnamn = filnamn;
    } else {
        state.malbildJmf.b = state.policy.map(p => ({ ...p }));
        state.malbildJmf.bNamn = namn;
        state.malbildJmf.bFilnamn = filnamn;
    }
    synkaJamforelseFlik();
    synkaMalbildFilerKort();
    ritaMalbildJamforelse();
}

function _bytPlatsAB() {
    const m = state.malbildJmf;
    [m.a, m.b] = [m.b, m.a];
    [m.aNamn, m.bNamn] = [m.bNamn, m.aNamn];
    [m.aFilnamn, m.bFilnamn] = [m.bFilnamn, m.aFilnamn];
    synkaMalbildFilerKort();
    ritaMalbildJamforelse();
}

function _rensaMalbildJmf() {
    state.malbildJmf = { a: [], aNamn: '', aFilnamn: null, b: [], bNamn: '', bFilnamn: null };
    _statusFilter = 'alla';
    _basFilter = '';
    _diagramMatt = 'med';
    for (const id of ['malbild-a-status', 'malbild-b-status', 'malbild-a-filer-status', 'malbild-b-filer-status']) {
        _rensaStatusEl(id);
    }
    synkaJamforelseFlik();
    synkaMalbildFilerKort();
    ritaMalbildJamforelse();
}

function _kopplaNamn(slot) {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById(`malbild-${slot}-namn`));
    if (!el) return;
    const felEl = document.getElementById(`malbild-${slot}-namn-fel`);
    el.addEventListener('input', () => {
        const t = normaliseraNamn(el.value);
        if (t && liknarPersonuppgift(t)) {
            if (felEl) { felEl.textContent = 'Etiketten liknar ett personnummer och sparades inte.'; felEl.hidden = false; }
            return;
        }
        if (felEl) { felEl.textContent = ''; felEl.hidden = true; }
        if (slot === 'a') state.malbildJmf.aNamn = t || (state.malbildJmf.aFilnamn ? namnFranFil(state.malbildJmf.aFilnamn) : 'Målbild A');
        else state.malbildJmf.bNamn = t || (state.malbildJmf.bFilnamn ? namnFranFil(state.malbildJmf.bFilnamn) : 'Målbild B');
        ritaMalbildJamforelse();
    });
}

/** Nollställer modulens filterminne vid Rensa all data (26-rensning.js). */
export function malbildJmfSlapp() {
    _statusFilter = 'alla';
    _basFilter = '';
    _diagramMatt = 'med';
}

/** Kopplar filuppladdning, snabbknappar och namnändring för målbildsjämförelsen. */
export function uppstartMalbildJamforelse() {
    _kopplaFilInput('file-input-malbild-a', 'a');
    _kopplaFilInput('file-input-malbild-b', 'b');
    _kopplaFilInput('file-input-malbild-a-filer', 'a');
    _kopplaFilInput('file-input-malbild-b-filer', 'b');

    _kopplaNamn('a');
    _kopplaNamn('b');

    document.getElementById('btn-malbild-a-hamta-policy')?.addEventListener('click', () => _hamtaInlastStallningstagande('a'));
    document.getElementById('btn-malbild-b-hamta-policy')?.addEventListener('click', () => _hamtaInlastStallningstagande('b'));
    document.getElementById('btn-malbild-byt')?.addEventListener('click', _bytPlatsAB);
    document.getElementById('btn-malbild-rensa')?.addEventListener('click', _rensaMalbildJmf);

    document.getElementById('btn-malbild-filer-oppna')?.addEventListener('click', () => {
        const avsnitt = /** @type {HTMLDetailsElement|null} */ (document.getElementById('avsnitt-jmf-malbilder'));
        if (avsnitt) avsnitt.open = true;
    });

    synkaMalbildFilerKort();
}
