// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ====================================================================
// 32-kolumnmappning.js — Kolumnmappnings-UI, importprofiler och filrutor
// ====================================================================
import { OBLIGATORISKA_ROLLER, profilFranMappning, valideraImportprofiler } from '../lib/importprofiler.js';
import { gissaKolumnmappning } from '../lib/inlasning.js';
import { tolkaPaket } from '../lib/organisationspaket.js';
import { stor } from '../lib/termer.js';
import { meddelaSkarmlasare, esc } from './01-html-och-tillganglighet.js';
import { doljLaddning, _importprofilFor, _importprofilKalla, importprofilText, laddaNer } from './03-hjalpfunktioner.js';
import { ikon } from './03-ikoner.js';
import { T } from './09-termer.js';
import { state } from './12-tillstand.js';
import { _fkVantar } from './17-forhandskontroll.js';
import { _paketFilnamn, skapaPaketMedImportprofil } from './29-organisationspaket.js';
import { dataStatus, lasInStrukturfil } from './32-filinlasning.js';

// Kolumnmappnings-guide. Visas efter inläsning om en obligatorisk roll
// inte kunde auto-matchas mot någon CSV-rubrik (olika personalsystem döper
// kolumner olika). Låter användaren peka ut rätt kolumn och läsa in igen.
// Vilka roller som är obligatoriska står i OBLIGATORISKA_ROLLER (lib/importprofiler.js); ålder är valfri men
// rekommenderad (ADR-64).
export const KOLUMNMAPPNING_ROLLER = [
    { role: 'bas',    label: stor(T.niva.en) },
    // Fältet är AID-etiketten; kolumnen i lönefilen heter ofta något annat, och tipset säger det.
    { role: 'yrke',   label: stor(T.enhet.en), tips: 'i lönefilen ofta Yrke eller Befattning' },
    { role: 'lon',    label: 'Månadslön' },
    { role: 'alder',  label: 'Ålder' },
    { role: 'kon',    label: 'Kön' },
    { role: 'poang',  label: 'Arbetsvärdering (poäng)' },
    { role: 'ansvar', label: 'Ansvarskod (AID)' }
].map(r => ({ ...r, required: OBLIGATORISKA_ROLLER.includes(r.role) }));
/**
 * Vilka värden kolumnmappningen har för varje roll: det användaren valt, annars importprofilen som gäller för
 * rubrikerna (organisationspaketets, konfigurationsfilens, de inbyggda), annars det som känns igen på delsträng.
 */
export function _kolumnval(headers) {
    const auto = gissaKolumnmappning(headers), eff = {};
    const profil = _importprofilFor(headers);
    const prof = profil ? profil.mappning : {};
    KOLUMNMAPPNING_ROLLER.forEach(({ role }) => {
        const vald = state.columnMap && state.columnMap[role];   // en vald rubrik gäller bara om filen har den
        eff[role] = role === 'ansvar' && state.columnMap?.ansvar === '' ? '' : (vald && headers.includes(vald) ? vald : '') || prof[role] || auto[role] || '';
    });
    /** @type {{[roll: string]: string|null}} */
    const kand = { ...auto, ...prof };   // det som känns igen utan att användaren valt: profilen före delsträngarna
    return { auto: kand, eff, profil };
}

// ---- Spara en gjord mappning som importprofil ----
// Knappen visas när kolumnerna pekats ut för hand och filen därefter lästs in. Profilen bär bara filens rubriknamn
// (src/lib/importprofiler.js) och sparas för sessionen; konfigurationsfilen tar den med till nästa gång.
let _senasteInlasningLyckades = false;
let _profilBesked = '';
export function _sattInlasningsstatus(lyckades, besked) {
    if (lyckades !== null && lyckades !== undefined) _senasteInlasningLyckades = lyckades;
    if (besked !== undefined) _profilBesked = besked;
}
const IMPORTPROFIL_STANDARDNAMN = 'Vår personallista';
const IMPORTPROFIL_NAMNFEL = 'Profilen sparades inte: namnet ska vara högst 80 tecken och får inte likna ett personnummer.';

/** Den gjorda mappningen som profil (källan konfiguration), eller null när den inte går att spara. */
function _profilUrMappning(namn) {
    const headers = state._dataHeaders || [];
    return profilFranMappning({ namn, kalla: 'konfiguration', mappning: _kolumnval(headers).eff, rubriker: headers });
}
/** En sparad profil med samma rubriker som den gjorda mappningen, eller null. */
function _sparadProfilForMappning() {
    const p = _profilUrMappning(IMPORTPROFIL_STANDARDNAMN);
    if (!p) return null;
    const nyckel = JSON.stringify(p.rubriker);
    return (state.importprofiler || []).find(x => JSON.stringify(x.rubriker) === nyckel) || null;
}
/**
 * Sparar den gjorda mappningen som importprofil för sessionen (ersätter en egen profil med samma id).
 * @returns {{ok:true, profil:any}|{ok:false, fel:string}}
 */
function sparaImportprofil(namn) {
    const p = _profilUrMappning(String(namn ?? '').trim() || IMPORTPROFIL_STANDARDNAMN);
    if (!p) return { ok: false, fel: IMPORTPROFIL_NAMNFEL };
    const ovriga = (state.importprofiler || []).filter(x => !(x.kalla === 'konfiguration' && x.id === p.id));
    const egna = ovriga.filter(x => x.kalla === 'konfiguration');
    const kontroll = valideraImportprofiler([...egna, p], { kalla: 'konfiguration' });
    if (kontroll.fel) return { ok: false, fel: `Profilen sparades inte: ${kontroll.fel} Ta bort någon i Inställningar först.` };
    state.importprofiler = [...ovriga, p];
    return { ok: true, profil: p };
}
/**
 * Bygger ett nytt organisationspaket ur det inlästa paketets egna delar och profilen, och laddar ner det. Paketet
 * prövas som vid inläsning; formuläret Skapa paket läses inte.
 */
function laggTillImportprofilIPaket(profil) {
    if (!state.paket) return { ok: false, fel: 'Inget organisationspaket är inläst.' };
    // Paketet byggs ur det inlästa paketets delar; formuläret Skapa paket påverkar det inte och prövas inte här.
    const paket = skapaPaketMedImportprofil(profil);
    const kontroll = tolkaPaket(JSON.stringify(paket));
    if (!kontroll.ok) return { ok: false, fel: 'Paketet kan inte skapas: ' + kontroll.fel };
    const blob = new Blob([JSON.stringify(paket, null, 2)], { type: 'application/json' });
    return { ok: true, filnamn: laddaNer(blob, _paketFilnamn(paket.organisation.namn)) };
}
/** Rutan längst ned i kolumnmappningen: spara mappningen, eller vilken profil den redan är sparad som. */
function _importprofilRuta(missing) {
    if (!_senasteInlasningLyckades || !state.columnMap || missing.length || !state.data.length || !_profilUrMappning(IMPORTPROFIL_STANDARDNAMN)) return '';
    const sparad = _sparadProfilForMappning();
    const besked = `<p id="colmap-profil-status" class="text-dampad-sm marg-6-0" role="status">${esc(_profilBesked)}</p>`;
    const paketKnapp = state.paket ? ` <button id="colmap-till-paket" class="btn btn-secondary btn-sm" type="button">Lägg till i organisationspaketet</button>` : '';
    if (sparad) {
        return `<div class="colmap-profil ram-t-1-kant pad-t-10 marg-t-12">
            <p class="fs-sm marg-6-0">${ikon('bock')} Sparad som importprofil <strong>${esc(sparad.namn)}</strong> (${esc(_importprofilKalla(sparad.kalla))}).
            Spara konfigurationen i Spara och jämför år så följer den med till nästa gång.</p>
            ${state.paket && sparad.kalla !== 'organisationspaket' ? `<div class="rad-bryt gap-10">${paketKnapp.trim()}</div>` : ''}${besked}</div>`;
    }
    return `<div class="colmap-profil ram-t-1-kant pad-t-10 marg-t-12">
        <strong class="fs-sm">Spara mappningen</strong>
        <p class="text-dampad-sm lh-1_5 marg-6-0">Nästa gång en fil med samma rubriker läses in känns kolumnerna igen utan mappning. Profilen bär bara rubrikernas namn, inga värden ur filen. Den följer med när du sparar konfigurationen${state.paket ? ', och kan läggas till i organisationspaketet så att fler får den' : ''}.</p>
        <div class="rad-bryt botten gap-10">
            <label class="faltkolumn"><span>Profilens namn</span>
                <input type="text" id="colmap-profil-namn" class="form-select" maxlength="80" autocomplete="off" value="${esc(IMPORTPROFIL_STANDARDNAMN)}"></label>
            <button id="colmap-spara-profil" class="btn btn-primary btn-sm" type="button">Spara som importprofil</button>${paketKnapp}
        </div>${besked}</div>`;
}
/** De obligatoriska roller som ingen rubrik i filen svarar mot. */
export function _kolumnerSomSaknas(headers) {
    const { eff } = _kolumnval(headers);
    return KOLUMNMAPPNING_ROLLER.filter(r => r.required && !eff[r.role]);
}
/**
 * Filen gav inget underlag: obligatoriska kolumner känns inte igen, eller ingen rad gick att använda. Filkortet säger
 * det i varningsfärg, flikarna låses inte upp, och kolumnmappningen rullas in i bild med fokus i första fältet som
 * saknar kolumn.
 */
export function _visaEjInlast(saknas, stats) {
    doljLaddning();
    const harUnderlag = state.data.length > 0;
    const skal = [];
    if (saknas.length) skal.push(`filens rubriker kändes inte igen (${saknas.map(m => m.label).join(', ')} saknas)`);
    else {
        const n = (antal, text) => { if (antal) skal.push(`${antal} ${antal === 1 ? 'rad' : 'rader'} ${text}`); };
        n(stats.excludedNoBas, `utan ${T.niva.en}`);
        n(stats.excludedZeroLon, 'utan lön');
        n(stats.excludedMissingKon, 'utan kön');
        if (!skal.length) skal.push('filen har inga rader');
    }
    dataStatus.textContent = `Inga rader lästes in: ${skal.join(', ')}.`
        + (saknas.length ? ' Peka ut kolumnerna i kolumnmappningen nedan.' : '')
        + (harUnderlag ? ' Det tidigare inlästa underlaget ligger kvar.' : '');
    dataStatus.className = 'status-msg warning';
    if (!harUnderlag) {
        const badge = document.querySelector('#upload-cell-data .upload-badge');
        if (badge) {
            badge.classList.remove('required', 'optional', 'loaded');
            badge.classList.add('varning');
            badge.textContent = saknas.length ? 'Kolumnmappning behövs' : 'Inga rader lästa';
        }
    }
    visaKolumnmappningOmBehov();
    _visaKolumnmappning();
}
/** Fäller ut kolumnmappningen, rullar den in i bild och sätter fokus i första fältet som saknar kolumn. */
export function _visaKolumnmappning() {
    const panel = document.getElementById('column-map-panel');
    if (!panel) return;
    // Mappningen står i Filer och kvalitet: fliken visas om filen lästes in medan en annan flik var öppen.
    const filer = document.querySelector('.nav-item[data-tab="filer"]');
    if (filer && !filer.classList.contains('active')) /** @type {HTMLElement} */ (filer).click();
    panel.querySelector('details')?.setAttribute('open', '');
    panel.scrollIntoView?.({ block: 'center' });
    /** @type {HTMLInputElement} */ ((panel.querySelector('select.colmap-saknas') || panel.querySelector('select')))?.focus?.({ preventScroll: true });
}
export function visaKolumnmappningOmBehov() {
    const headers = state._dataHeaders || [];
    let panel = document.getElementById('column-map-panel');
    // En fil som väntar på Läs in (förhandskontrollen) har inte tagit över rubrikerna: förra filens mappning visas inte.
    if (_fkVantar) { if (panel) panel.style.display = 'none'; return; }
    const row = document.getElementById('upload-row');
    if (!panel && row && row.parentNode) {
        panel = document.createElement('div');
        panel.id = 'column-map-panel';
        panel.style.marginTop = '12px';
        row.parentNode.insertBefore(panel, row.nextSibling);
    }
    if (!panel) return;
    if (!headers.length) { panel.style.display = 'none'; panel.innerHTML = ''; return; }

    const { auto, eff, profil } = _kolumnval(headers);
    const profilRad = profil ? `<p class="colmap-kand fs-sm marg-6-0">${esc(importprofilText(profil))}</p>` : '';
    const missing = KOLUMNMAPPNING_ROLLER.filter(r => r.required && !eff[r.role]);

    const selects = KOLUMNMAPPNING_ROLLER.map(({ role, label, required, tips }) => {
        const opts = ['<option value="">— ingen —</option>']
            .concat(headers.map(h => `<option value="${esc(h)}"${eff[role] === h ? ' selected' : ''}>${esc(h)}</option>`))
            .join('');
        const saknas = required && !eff[role];
        return `<label class="faltkolumn">
            <span>${esc(label)}${required ? ' <span class="f-kritisk">*</span>' : ' <span class="f-dampad">(valfri)</span>'}${tips ? ` <span class="f-dampad">(${esc(tips)})</span>` : ''}</span>
            <select data-colmap-role="${role}" class="form-select${saknas ? ' colmap-saknas' : ''}">${opts}</select>
        </label>`;
    }).join('');

    const head = missing.length
        ? `<strong class="f-kritisk">${ikon('statusVarning')} Kolumnmappning behövs</strong>
           <p class="fs-sm lh-1_5 marg-6-0">Verktyget kände inte igen ${missing.map(m => `<strong>${esc(m.label)}</strong>`).join(', ')}. Peka ut rätt kolumn nedan och läs in igen.</p>
           <p class="colmap-rubriker f-dampad fs-sm lh-1_5 marg-6-0">Filens rubriker: ${headers.map(h => `<code>${esc(h)}</code>`).join(', ')}</p>${profilRad}`
        : `<strong>${ikon('bock')} Kolumnerna kändes igen</strong>
           <p class="text-dampad-sm marg-6-0">Verktyget kände igen alla obligatoriska kolumner. Justera vid behov om någon matchats fel.</p>${profilRad}`;

    panel.innerHTML = `
        <details class="card${missing.length ? ' ram-v-3-kritisk' : ''}" open>
            <summary class="pekare fw-600 pad-6-0">Kolumnmappning (filens kolumner till verktygets fält)</summary>
            <div class="pad-t-10">
                ${head}
                <div class="rutnat gap-12 kolumner-auto-200 marg-10-0">${selects}</div>
                <div class="rad-bryt gap-10">
                    <button id="colmap-apply" class="btn btn-primary btn-sm" type="button">Tillämpa mappning &amp; läs in igen</button>
                    <button id="colmap-reset" class="btn btn-secondary btn-sm" type="button">Återställ verktygets val</button>
                </div>
                ${_importprofilRuta(missing)}
            </div>
        </details>`;
    panel.style.display = 'block';

    const namnFalt = () => /** @type {HTMLInputElement|null} */ (panel.querySelector('#colmap-profil-namn'));
    const visaBesked = text => { _profilBesked = text; visaKolumnmappningOmBehov(); meddelaSkarmlasare(text); };
    panel.querySelector('#colmap-spara-profil')?.addEventListener('click', () => {
        const r = sparaImportprofil(namnFalt()?.value);
        visaBesked(r.ok ? `Importprofilen ${r.profil.namn} är sparad för sessionen.` : r.fel);
    });
    panel.querySelector('#colmap-till-paket')?.addEventListener('click', () => {
        // Rutan har namnfältet tills profilen är sparad; därefter gäller den sparade profilen.
        let profil = _sparadProfilForMappning();
        if (namnFalt()) {
            const r = sparaImportprofil(namnFalt()?.value);
            if (!r.ok) { visaBesked(r.fel); return; }
            profil = r.profil;
        }
        if (!profil) { visaBesked(IMPORTPROFIL_NAMNFEL); return; }
        const n = laggTillImportprofilIPaket(profil);
        visaBesked(n.ok ? `Ett nytt organisationspaket med importprofilen ${profil.namn} är nedladdat (${n.filnamn}). Dela det i stället för det förra.` : n.fel);
    });

    panel.querySelector('#colmap-apply')?.addEventListener('click', () => {
        const map = {};
        panel.querySelectorAll('[data-colmap-role]').forEach(sel => {
            const role = sel.getAttribute('data-colmap-role');
            if (/** @type {HTMLInputElement} */ (sel).value) map[role] = /** @type {HTMLInputElement} */ (sel).value;
            // Ansvarskoden är valfri personuppgift: ett aktivt "— ingen —" ska stå sig mot autoigenkänningen.
            else if (role === 'ansvar' && auto.ansvar) map.ansvar = '';
        });
        const nyMappning = Object.keys(map).length ? map : null;
        const f = state._lastStructureFile;
        if (f) lasInStrukturfil(f, nyMappning);
        else { state.columnMap = nyMappning; dataStatus.textContent = 'Läs in filen igen för att tillämpa mappningen.'; dataStatus.className = 'status-msg'; }
    });
    panel.querySelector('#colmap-reset')?.addEventListener('click', () => {
        const f = state._lastStructureFile;
        if (f) lasInStrukturfil(f, null);
        else state.columnMap = null;
    });
}

// ---- Markera upload-cell som "loaded" + visuell badge ----
export function markeraFilrutaInlast(cellId, badgeText) {
    const cell = document.getElementById(cellId);
    if (!cell) return;
    cell.classList.remove('required', 'optional');
    cell.classList.add('loaded');
    const badge = cell.querySelector('.upload-badge');
    if (badge) {
        badge.classList.remove('required', 'optional', 'varning');
        badge.classList.add('loaded');
        badge.innerHTML = `${ikon('bock', 12)} ${esc(badgeText || 'Inläst')}`;   // bocken är en linjeikon, texten säger resten
    }
    const inl = cell.querySelector('.upload-inlast');
    if (inl) /** @type {HTMLElement} */ (inl).hidden = false;
    ritaFilrutor();
}
export function aterstallFilruta(cellId, originalClass, originalBadge) {
    const cell = document.getElementById(cellId);
    if (!cell) return;
    // classList.add kastar på tokens med mellanslag ("upload-cell required") —
    // splitta så "Rensa all data" inte avbryts halvvägs.
    const tokens = String(originalClass || '').split(/\s+/).filter(Boolean);
    cell.classList.remove('loaded');
    if (tokens.length) cell.classList.add(...tokens);
    const badge = cell.querySelector('.upload-badge');
    if (badge) {
        badge.classList.remove('loaded', 'varning');
        // Badgen ska bara ha badge-varianten (required/optional), inte cell-klasser
        const badgeTokens = tokens.filter(t => t === 'required' || t === 'optional');
        if (badgeTokens.length) badge.classList.add(...badgeTokens);
        badge.textContent = originalBadge;
    }
    const inl = cell.querySelector('.upload-inlast');
    if (inl) /** @type {HTMLElement} */ (inl).hidden = true;
    ritaFilrutor();
}

// Filnamnsraden i varje inläst filruta (ADR-36).
export function ritaFilrutor() {
    const fn = state.filnamn || {};
    const rad = (cellId, text) => {
        const el = document.querySelector(`#${cellId} .upload-filnamn`);
        if (el) el.innerHTML = text ? `${ikon('bock', 14)} ${esc(text)}` : '';
    };
    rad('upload-cell-data', state.isDemo ? (state.demoStort ? 'Demodata, stort demo' : 'Demodata') : fn.data);
    rad('upload-cell-policy', state.policyKalla === 'paket' ? 'Ur organisationspaketet' : state.policyKalla === 'demo' ? 'Demots ställningstagande' : fn.policy);
    rad('upload-cell-stat', state.statistikKalla === 'paket' ? 'Ur organisationspaketet' : state.statistikKalla === 'demo' ? 'Demots jämförelsestatistik' : fn.statistik);
    // Lönefilens importprofil: "Känd uppsättning: Namn (källa)". Demodatan läses inte ur en fil.
    const ip = /** @type {HTMLElement|null} */ (document.querySelector('#upload-cell-data .upload-importprofil'));
    if (ip) {
        const t = !state.isDemo && state.data.length ? importprofilText(state.importprofil) : '';
        ip.textContent = t;
        ip.hidden = !t;
    }
}
