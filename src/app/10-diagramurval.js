// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
// ====================================================================
// 10-diagramurval.js — Zoom, urval (filterrader) och underlag för ritade diagram (ADR-39)
// ====================================================================
import { arBortvald, harlettNot, namnIMening, talformat, underlagBeskrivning, underlagProva, underlagVarden, urvalBeskrivning, urvalEtikett, urvalLista, urvalSomLista, urvalSpann, urvalVarden, valideraFigur } from '../lib/figur.js';
import { tolkaTalStrikt } from '../lib/inlasning.js';
import { _rfBehallare, _rfGrundfigur, _rfNotKnapp, _rfRitaOm, _rfRitaSakert, _rfVisad, _rfVisaFel } from './10-diagramritare.js';

// ---- Zoom: diagrammet ritas om med det penslade områdets omfång som axlarnas domäner ----
// Domänerna kommer ur punkterna i området (som alla är ritade), med lite luft. Lagren är desamma, så träffar, tips
// och markering fungerar som vanligt; det som hamnar utanför klipps av panelen. En ny figur från vyn tar bort
// utsnittet. En export ritar om fliken i exportläget och visar då hela diagrammet; efteråt får skärmen tillbaka sitt
// utsnitt (_rfZoomSpara, _rfZoomAterge). Bara med Förhandsvisa på (ingen omritning) ritas bilden som den visas, och
// fotraden säger att den är ett utsnitt.
export function _rfZoomad(el, figur) {
    const z = el && el._rfZoom, f = figur || _rfGrundfigur(el);
    return z && f ? { ...f, x: { ...f.x, doman: z.x }, y: { ...f.y, doman: z.y } } : f;
}
export function _rfZooma(el) {
    const o = el && el._rfPensel && el._rfPensel.omfang;
    if (!o) return;
    const luft = ([a, b], log) => {
        if (log) return [a / 1.06, b * 1.06];
        const d = (b - a) * 0.04 || Math.abs(a) * 0.05 || 1;
        return [a - d, b + d];
    };
    const bas = _rfGrundfigur(el);
    el._rfZoom = { x: luft(o.x, bas.x.skala === 'log'), y: luft(o.y, bas.y.skala === 'log') };
    try { _rfRitaOm(el); } catch (e) { delete el._rfZoom; _rfVisaFel(el, e); return; }
    _rfZoomNot(el, true);
}
function _rfZoomAterstall(el) {
    if (!el || !el._rfZoom) return;
    delete el._rfZoom;
    _rfZoomNot(el, false);
    try { _rfRitaOm(el); } catch (e) { _rfVisaFel(el, e); }
}
function _rfZoomNot(el, visa) {
    let not = el._rfZoomNotEl;
    if (!visa) { if (not) not.remove(); delete el._rfZoomNotEl; return; }
    if (!not) {
        not = document.createElement('p');
        not.className = 'k-mask-note';
        not.setAttribute('role', 'status');
        not.setAttribute('data-rf', 'zoom');
        not.textContent = 'Diagrammet visar ett utsnitt. ';
        not.appendChild(_rfNotKnapp('Visa hela diagrammet', () => _rfZoomAterstall(el)));
        el.insertAdjacentElement('afterend', not);
        el._rfZoomNotEl = not;
    }
}
export function _rfZoomGlom(el) { delete el._rfZoom; _rfZoomNot(el, false); }
// En exports tur och retur ritar om med samma skärmdata, så utsnitten gäller efteråt: exportgrinden sparar dem per id när
// exporten börjar och lägger tillbaka dem när skärmen är tillbaka ritad, på behållare som är ritade och saknar eget utsnitt.
export function _rfZoomSpara() {
    return new Map([..._rfBehallare].filter(el => el._rfZoom && el.id).map(el => [el.id, el._rfZoom]));
}
/** @param {Map<string, any>} sparade */
export function _rfZoomAterge(sparade) {
    for (const [id, z] of sparade) {
        const el = document.getElementById(id);
        if (!el || !_rfBehallare.has(el) || !el._figur || el._rfZoom) continue;
        el._rfZoom = z;
        try { _rfRitaOm(el); } catch (e) { delete el._rfZoom; _rfVisaFel(el, e); continue; }
        _rfZoomNot(el, true);
    }
}

// ---- Urval: filtren ovanför diagrammet, en rad per dimension i figurens urval (figur.urval) ----
// En kategori (t.ex. BAS-intervall) får en knapprad med en knapp per värde (aria-pressed: värdet visas); den sista
// valda knappen kan inte väljas bort. Ett intervall (t.ex. antal personer i gruppen) får fälten Minst och Högst, som
// verkställs vid change: tomt fält är ingen gräns, gränserna ingår, och ett tal som inte går att läsa eller Minst
// större än Högst markerar fältet (aria-invalid) och ändrar inget. Ett intervall får dölja allt (då står
// "Inga grupper i urvalet" i diagrammet) eftersom det går att ändra i samma fält. Visa alla, sist i den sista raden,
// nollställer alla dimensioner. Ett filter döljer bara märken (ritaren behandlar dem som små punkter utan visaSma);
// inget tal räknas om, och rapportens bildväg (diagramTillBild) ritar alltid allt.
// En rad visas när kategorin har minst två värden, eller intervallet två olika tal (urvalSpann); annars gäller
// inget filter i den dimensionen.
// En kategori med `visning: 'lista'` eller fler än URVAL_LISTA_MAX värden (urvalSomLista) visas i stället som en
// hopfälld lista (<details>): summeringen "Yrkesgrupp: 12 av 40", ett sökfält som döljer poster som inte matchar, och
// knapparna Markera alla och Avmarkera alla (de gäller posterna som syns; med en sökning heter de "… träffarna").
// En kryssruta per värde (checked: värdet visas). I en lista får alla väljas bort — då står "Inga grupper i urvalet"
// i diagrammet, som för ett intervall. Listans öppna läge och sökningen följer med när raderna byggs om.
// Härledda lager (harleddAv): med ett aktivt filter räknas de om ur de synliga punkterna (_rfRitaOm), och noten säger
// vilka som gäller urvalet och vilka som inte ritas (för få synliga punkter).
// Minnet gäller per diagram och dimension (`${id}|${falt}`) under sessionen: det överlever rensaFigur, så att en vy
// som rensar före omritning behåller valet. En kategori minns sina bortvalda värden: varje ritaFigur tar minnet ∩
// figurens värden, ett bortvalt värde som saknas ignoreras (och gäller igen när det finns), och vore alla värden
// bortvalda visas alla. Ett intervall minns { min, max } och gäller också när figurens tal ligger utanför (noten
// säger då vad som gäller). Minnet sparas inte i konfigurationsfilen och glöms vid Rensa all data (_rfRensaAlla)
// och när ett nytt underlag läses in (glomForraUnderlaget i 32-filinlasning.js).
/** @type {Map<string, Set<string>|{min: number|null, max: number|null}>} */
const _rfUrvalMinne = new Map();
/** Glömmer urvalet i alla diagram (nytt underlag, Rensa all data). Diagram som redan är ritade behåller sitt tills de ritas igen. */
export function _rfUrvalGlom() { _rfUrvalMinne.clear(); }
function _rfUrvalNyckel(el, u) { return `${el.id}|${u.falt}`; }
/** Ett tomt filter. */
function _rfUrvalTomtFilter() { return { kategori: new Map(), intervall: new Map() }; }
/** En kopia av filtret (exporten får inte ändras av ett klick medan bilden görs). */
export function _rfUrvalKopia(f) {
    const ut = _rfUrvalTomtFilter();
    if (f && f.kategori) for (const [k, v] of f.kategori) ut.kategori.set(k, new Set(v));
    if (f && f.intervall) for (const [k, v] of f.intervall) ut.intervall.set(k, { ...v });
    return ut;
}
/** Är något filter aktivt (ett bortvalt värde eller en gräns)? */
function _rfUrvalAktivt(f) {
    return !!f && ([...(f.kategori ? f.kategori.values() : [])].some(s => s.size > 0) || !!(f.intervall && f.intervall.size));
}
// Sant när filtret döljer varje punkt som annars skulle ritas (skärmen och exportmenyns bild, som ritas med filtret).
export function _rfUrvalDoljerAllt(el) {
    const f = el._figurFilter, figur = _rfVisad(el);
    if (!_rfUrvalAktivt(f)) return false;
    const visaSma = !!(el._figurVal && el._figurVal.visaSma);
    for (const l of figur.lager) for (const d of l.data) if (d && (visaSma || !d.liten) && !arBortvald(figur, f, d)) return false;
    return true;
}
// Ett tal ur ett intervallfält med verktygets talinläsning ("1,5", "1 500", "−5"): null när fältet är tomt, NaN
// när det inte går att läsa.
function _rfUrvalLasTal(text) {
    const r = tolkaTalStrikt(String(text == null ? '' : text).replace(/−/g, '-'));
    if (r.status === 'empty') return null;
    return r.status === 'ok' && isFinite(r.value) ? r.value : NaN;
}
// Ett tal som text i ett intervallfält: decimalkomma, inget tusentalsmellanrum (det läses tillbaka likadant).
function _rfUrvalTalText(v) { return typeof v === 'number' && isFinite(v) ? String(v).replace('.', ',') : ''; }

// Vid ritaFigur: dimensionerna som får en rad, och filtret ur minnet.
export function _rfUrvalSatt(el) {
    const figur = el._figur, visaSma = !!el._figurVal.visaSma;
    const filter = _rfUrvalTomtFilter(), dims = [];
    if (el.id) {
        for (const u of urvalLista(figur)) {
            const minne = _rfUrvalMinne.get(_rfUrvalNyckel(el, u));
            if (u.typ === 'intervall') {
                const spann = urvalSpann(figur, u, { visaSma });
                if (!spann) continue;
                dims.push({ u, spann });
                const g = minne && !(minne instanceof Set) ? minne : null;
                if (g && (g.min != null || g.max != null)) filter.intervall.set(u.falt, { min: g.min, max: g.max });
            } else {
                const varden = urvalVarden(figur, u, { visaSma });
                if (varden.length < 2) continue;
                dims.push({ u, varden, lista: urvalSomLista(u, varden.length) });
                const bort = minne instanceof Set ? varden.filter(v => minne.has(v)) : [];
                filter.kategori.set(u.falt, new Set(bort.length < varden.length ? bort : []));
            }
        }
    }
    el._figurFilter = filter;
    el._rfUrvalFel = new Map();
    if (dims.length) el._rfUrvalDim = dims; else delete el._rfUrvalDim;
}
// Minnet för en dimension efter en ändring.
function _rfUrvalMinnas(el, o) {
    if (!el.id) return;
    const nyckel = _rfUrvalNyckel(el, o.u), f = el._figurFilter;
    if (o.u.typ === 'intervall') {
        const g = f.intervall.get(o.u.falt);
        if (g) _rfUrvalMinne.set(nyckel, { ...g }); else _rfUrvalMinne.delete(nyckel);
        return;
    }
    // De bortvalda nu, och bortvalda värden som inte finns i den här figuren.
    const forra = _rfUrvalMinne.get(nyckel);
    const ny = new Set(forra instanceof Set ? [...forra].filter(v => !o.varden.includes(v)) : []);
    for (const v of f.kategori.get(o.u.falt) || []) ny.add(v);
    if (ny.size) _rfUrvalMinne.set(nyckel, ny); else _rfUrvalMinne.delete(nyckel);
}
// Var fokus står i raderna (dimensionens fält och knappens värde, fältets gräns, listans sökfält, summering eller
// knappar), så att det följer med.
const _RF_URVAL_FOKUS = ['data-urval', 'data-urval-grans', 'data-urval-sok', 'data-urval-summering', 'data-urval-markera'];
function _rfUrvalFokus(rader) {
    const a = document.activeElement;
    const rad = a && rader.find(r => r.contains(a));
    if (!rad) return null;
    const attr = _RF_URVAL_FOKUS.find(n => a.hasAttribute(n));
    return { falt: rad.getAttribute('data-urval-falt'), alla: a.hasAttribute('data-urval-alla'), underlagAlla: a.hasAttribute('data-underlag-alla'), attr, varde: attr ? a.getAttribute(attr) : null };
}
// Listornas läge (öppen, sökningen) per fält, så att det följer med när raderna byggs om.
function _rfUrvalListLage(rader) {
    const ut = new Map();
    for (const r of rader) {
        const d = r.querySelector('details[data-urval-lista]'), sok = r.querySelector('input[data-urval-sok]');
        if (d) ut.set(r.getAttribute('data-urval-falt'), { oppen: /** @type {HTMLDetailsElement} */ (d).open, sok: sok ? /** @type {HTMLInputElement} */ (sok).value : '' });
    }
    return ut;
}
// Texten jämförs utan skiftläge och med blanksteg hopslagna.
function _rfUrvalSokNorm(t) { return String(t == null ? '' : t).toLocaleLowerCase('sv').replace(/\s+/g, ' ').trim(); }
// Raden för en dimension: role="group" med namnet, och fältet (eller för underlaget "underlag:<falt>") i data-urval-falt.
// En rad för underlaget har data-underlag och den synliga rubriken "Räkna för".
function _rfUrvalRadBas(o) {
    const rad = document.createElement('div');
    rad.className = 'diagram-urval';
    rad.setAttribute('role', 'group');
    rad.setAttribute('aria-label', o.underlag ? `Räkna för ${namnIMening(o.u.namn)}` : `Visa ${o.u.namn}`);
    rad.setAttribute('data-urval-falt', _rfUrvalRadNyckel(o));
    if (o.underlag) rad.setAttribute('data-underlag', o.u.falt);
    return rad;
}
function _rfUrvalRadNyckel(o) { return o.underlag ? `underlag:${o.u.falt}` : o.u.falt; }
// Knappens eller kryssrutans text för värdet: figurens urval (urvalEtikett), eller underlagets dimensions mall.
function _rfUrvalEtikett(el, o, v) {
    if (!o.underlag) return urvalEtikett(el._figur, o.u, v);
    return typeof o.u.etikett === 'string' ? o.u.etikett.split('{v}').join(String(v)) : String(v);
}
// De bortvalda värdena i dimensionen: filtret (el._figurFilter) eller underlagets val (el._rfUnderlagFilter).
function _rfUrvalBort(el, o) {
    const m = o.underlag ? el._rfUnderlagFilter : el._figurFilter && el._figurFilter.kategori;
    return (m && m.get(o.u.falt)) || new Set();
}
function _rfUrvalKategoriRad(el, o) {
    const rad = _rfUrvalRadBas(o);
    if (o.underlag) {
        const rubrik = document.createElement('span');
        rubrik.className = 'diagram-urval-namn';
        rubrik.setAttribute('aria-hidden', 'true');   // gruppens namn läses redan upp
        rubrik.textContent = `Räkna för ${namnIMening(o.u.namn)}`;
        rad.appendChild(rubrik);
    }
    for (const v of o.varden) {
        const b = _rfNotKnapp(_rfUrvalEtikett(el, o, v), () => _rfUrvalVaxla(el, o, v));
        b.setAttribute('data-urval', v);
        rad.appendChild(b);
    }
    _rfUnderlagUtelamnade(rad, o);
    return rad;
}
// En kategori som lista: <details> med summering, sökfält, Markera alla / Avmarkera alla och en kryssruta per värde.
function _rfUrvalListaRad(el, o, lage) {
    const rad = _rfUrvalRadBas(o);
    const det = document.createElement('details');
    det.className = 'diagram-urval-lista';
    det.setAttribute('data-urval-lista', '');
    if (lage && lage.oppen) det.open = true;
    const sum = document.createElement('summary');
    sum.setAttribute('data-urval-summering', '');
    det.appendChild(sum);
    const verktyg = document.createElement('div');
    verktyg.className = 'diagram-urval-listverktyg';
    const sok = document.createElement('input');
    sok.type = 'search';
    sok.className = 'form-select diagram-urval-sok';
    sok.autocomplete = 'off';
    sok.spellcheck = false;
    sok.setAttribute('data-urval-sok', '');
    // Liten begynnelsebokstav, men en förkortning i början (AID-etikett, BAS-intervall) behåller sina versaler.
    const namnSma = /^\p{Lu}\p{Lu}/u.test(o.u.namn) ? o.u.namn : o.u.namn.charAt(0).toLocaleLowerCase('sv') + o.u.namn.slice(1);
    sok.setAttribute('aria-label', `Sök ${namnSma}`);
    sok.placeholder = 'Sök';
    sok.value = lage && lage.sok ? lage.sok : '';
    verktyg.appendChild(sok);
    for (const vad of ['alla', 'inga']) {
        const b = _rfNotKnapp('', () => _rfUrvalMarkera(el, o, rad, vad === 'alla'));
        b.setAttribute('data-urval-markera', vad);
        verktyg.appendChild(b);
    }
    const traffar = document.createElement('span');
    traffar.className = 'diagram-urval-traffar';
    traffar.setAttribute('aria-live', 'polite');
    verktyg.appendChild(traffar);
    det.appendChild(verktyg);
    const poster = document.createElement('ul');
    poster.className = 'diagram-urval-poster';
    for (const v of o.varden) {
        const li = document.createElement('li'), etikett = document.createElement('label'), ruta = document.createElement('input');
        ruta.type = 'checkbox';
        ruta.setAttribute('data-urval', v);
        ruta.addEventListener('change', () => _rfUrvalVaxla(el, o, v));
        const text = document.createElement('span');
        text.textContent = _rfUrvalEtikett(el, o, v);
        etikett.append(ruta, text);
        li.appendChild(etikett);
        poster.appendChild(li);
    }
    det.appendChild(poster);
    rad.appendChild(det);
    _rfUnderlagUtelamnade(rad, o);
    sok.addEventListener('input', () => _rfUrvalSok(rad));
    _rfUrvalSok(rad);
    return rad;
}
// Sökningen i en lista: poster som inte matchar döljs, och knapparna säger om de gäller alla eller träffarna.
function _rfUrvalSok(rad) {
    const sok = /** @type {HTMLInputElement|null} */ (rad.querySelector('input[data-urval-sok]'));
    const q = _rfUrvalSokNorm(sok ? sok.value : '');
    let traff = 0, alla = 0;
    for (const li of rad.querySelectorAll('.diagram-urval-poster > li')) {
        const visa = !q || _rfUrvalSokNorm(li.textContent).includes(q);
        /** @type {HTMLElement} */ (li).hidden = !visa;
        alla++;
        if (visa) traff++;
    }
    const knapp = vad => rad.querySelector(`[data-urval-markera="${vad}"]`);
    const ma = knapp('alla'), av = knapp('inga');
    if (ma) ma.textContent = q ? 'Markera träffarna' : 'Markera alla';
    if (av) av.textContent = q ? 'Avmarkera träffarna' : 'Avmarkera alla';
    for (const b of [ma, av]) if (b) /** @type {HTMLButtonElement} */ (b).disabled = !traff;
    const t = rad.querySelector('.diagram-urval-traffar');
    if (t) t.textContent = q ? `${talformat(traff, 'antal')} av ${talformat(alla, 'antal')} träffar` : '';
}
// Markera alla / Avmarkera alla: gäller posterna som syns efter sökningen.
function _rfUrvalMarkera(el, o, rad, visa) {
    if (o.underlag) {
        const synliga = [...rad.querySelectorAll('.diagram-urval-poster > li')].filter(li => !(/** @type {HTMLElement} */ (li).hidden))
            .map(li => li.querySelector('input[data-urval]')?.getAttribute('data-urval')).filter(v => v != null);
        _rfUnderlagAndra(el, o, bort => { for (const v of synliga) { if (visa) bort.delete(v); else bort.add(v); } }, { markera: visa ? 'alla' : 'inga' });
        return;
    }
    const f = el._figurFilter;
    if (!f) return;
    const bort = f.kategori.get(o.u.falt) || new Set();
    f.kategori.set(o.u.falt, bort);
    const fore = bort.size;
    let andrat = false;
    for (const li of rad.querySelectorAll('.diagram-urval-poster > li')) {
        if (/** @type {HTMLElement} */ (li).hidden) continue;
        const ruta = li.querySelector('input[data-urval]'), v = ruta ? ruta.getAttribute('data-urval') : null;
        if (v == null) continue;
        if (visa && bort.has(v)) { bort.delete(v); andrat = true; }
        else if (!visa && !bort.has(v)) { bort.add(v); andrat = true; }
    }
    if (!andrat && bort.size === fore) return;
    _rfUrvalMinnas(el, o);
    _rfRitaSakert(el);
    _rfUrvalUppdatera(el);
}
function _rfUrvalIntervallRad(el, o) {
    const rad = document.createElement('div');
    rad.className = 'diagram-urval';
    rad.setAttribute('role', 'group');
    rad.setAttribute('aria-label', o.u.namn);
    rad.setAttribute('data-urval-falt', o.u.falt);
    const namn = document.createElement('span');
    namn.className = 'diagram-urval-namn';
    namn.setAttribute('aria-hidden', 'true');   // gruppens namn läses redan upp
    namn.textContent = o.u.namn;
    rad.appendChild(namn);
    const g = el._figurFilter.intervall.get(o.u.falt);
    for (const [grans, text] of [['min', 'Minst'], ['max', 'Högst']]) {
        const etikett = document.createElement('label');
        etikett.className = 'diagram-urval-grans';
        etikett.appendChild(document.createTextNode(`${text} `));
        // Text med decimalläge i stället för type="number": ett tal med decimalkomma ("1,5") ska nå verktygets
        // talinläsning, och en webbläsare med annat språk lämnar annars ett tomt värde.
        const falt = document.createElement('input');
        falt.type = 'text';
        falt.inputMode = 'decimal';
        falt.autocomplete = 'off';
        falt.className = 'form-select';
        falt.setAttribute('data-urval-grans', grans);
        falt.setAttribute('aria-label', `${o.u.namn}, ${text.toLowerCase()}`);
        falt.placeholder = talformat(o.spann[grans], o.u.format, { enhet: false });
        falt.value = g ? _rfUrvalTalText(g[grans]) : '';
        falt.addEventListener('change', () => _rfUrvalAndraIntervall(el, o, rad, falt));
        etikett.appendChild(falt);
        rad.appendChild(etikett);
    }
    return rad;
}
// Antalet aktiva filter i rutan "Filter": en dimension där något är bortvalt (också i underlaget, "Räkna för") eller
// där ett intervall är snävare än figurens hela spann.
function _rfUrvalAntalAktiva(el) {
    const f = el._figurFilter || _rfUrvalTomtFilter();
    let n = 0;
    for (const o of [...(el._rfUnderlagDim || []), ...(el._rfUrvalDim || [])]) {
        if (o.u.typ === 'intervall') {
            const g = f.intervall.get(o.u.falt);
            if (g && ((g.min != null && g.min > o.spann.min) || (g.max != null && g.max < o.spann.max))) n++;
        } else if (_rfUrvalBort(el, o).size) n++;
    }
    return n;
}
// Rubriken i rutan "Filter": "Filter: inga", "Filter: 1 aktivt" eller "Filter: N aktiva", med ordet Filter i fetstil.
function _rfUrvalFilterRubrik(rubrik, n) {
    const ord = document.createElement('strong');
    ord.textContent = 'Filter';
    rubrik.replaceChildren(ord, `: ${n === 0 ? 'inga' : n === 1 ? '1 aktivt' : `${talformat(n, 'antal')} aktiva`}`);
}
// Bygger filterraderna (eller tar bort dem) och visar noten. Raderna står i rutan "Filter" (data-urval-filter) direkt
// före behållaren, alltid utfälld så att filtren inte missas. Fokus på en knapp eller ett fält följer med till de nya raderna.
export function _rfUrvalVisa(el) {
    const forra = el._rfUrvalRader || [];
    const forraFilter = el._rfUrvalFilterEl || null;
    const fokus = _rfUrvalFokus(forra);
    const listor = _rfUrvalListLage(forra);
    for (const r of forra) r.remove();
    if (forraFilter) forraFilter.remove();
    delete el._rfUrvalRader;
    delete el._rfUrvalFilterEl;
    const und = el._rfUnderlagDim || [], dims = el._rfUrvalDim || [];
    if ((und.length || dims.length) && el.parentNode) {
        const bygg = o => (o.u.typ === 'intervall' ? _rfUrvalIntervallRad(el, o)
            : o.lista ? _rfUrvalListaRad(el, o, listor.get(_rfUrvalRadNyckel(o))) : _rfUrvalKategoriRad(el, o));
        // Underlagets rader först (de bestämmer vad som räknas), sedan filtren (de döljer märken i det som ritas).
        const underlagRader = und.map(bygg), filterRader = dims.map(bygg);
        /** @type {HTMLButtonElement|null} */ let alla = null;
        /** @type {HTMLButtonElement|null} */ let underlagAlla = null;
        if (underlagRader.length) {
            const k = _rfNotKnapp('Räkna för alla', () => _rfUnderlagAlla(el));
            k.setAttribute('data-underlag-alla', '');
            underlagRader[underlagRader.length - 1].appendChild(k);
            underlagAlla = k;
        }
        if (filterRader.length) {
            const k = _rfNotKnapp('Visa alla', () => _rfUrvalVisaAlla(el));
            k.setAttribute('data-urval-alla', '');
            filterRader[filterRader.length - 1].appendChild(k);
            alla = k;
        }
        const rader = [...underlagRader, ...filterRader];
        const filter = document.createElement('div');
        filter.className = 'diagram-filter';
        filter.setAttribute('data-urval-filter', '');
        const rubrik = document.createElement('p');
        rubrik.className = 'diagram-filter-rubrik';
        rubrik.setAttribute('data-urval-filtersummering', '');
        filter.appendChild(rubrik);
        for (const r of rader) filter.appendChild(r);
        el.insertAdjacentElement('beforebegin', filter);
        el._rfUrvalRader = rader;
        el._rfUrvalFilterEl = filter;
        if (fokus) {
            const rad = rader.find(r => r.getAttribute('data-urval-falt') === fokus.falt);
            const mal = fokus.alla ? alla : fokus.underlagAlla ? underlagAlla
                : rad && fokus.attr ? [...rad.querySelectorAll(`[${fokus.attr}]`)].find(k => k.getAttribute(fokus.attr) === fokus.varde) : null;
            if (mal && !(/** @type {HTMLElement} */ (mal)).hidden) /** @type {HTMLElement} */ (mal).focus();
        }
    }
    _rfUrvalUppdatera(el);
}
// Knapparnas lägen, Visa alla och noten efter filtret nu.
function _rfUrvalUppdatera(el) {
    const f = el._figurFilter || _rfUrvalTomtFilter();
    const avvisad = el._rfUnderlagAvvisad || null;
    for (const o of [...(el._rfUnderlagDim || []), ...(el._rfUrvalDim || [])]) {
        if (o.u.typ === 'intervall') continue;
        const rad = (el._rfUrvalRader || []).find(r => r.getAttribute('data-urval-falt') === _rfUrvalRadNyckel(o));
        if (!rad) continue;
        const bort = _rfUrvalBort(el, o);
        const synliga = o.varden.filter(v => !bort.has(v)).length;
        // Ett val som skyddsregeln avvisade markeras (aria-invalid) tills nästa ändring.
        for (const k of rad.querySelectorAll('[aria-invalid]')) k.removeAttribute('aria-invalid');
        if (avvisad && avvisad.falt === o.u.falt) {
            const mal = avvisad.markera ? rad.querySelector(`[data-urval-markera="${avvisad.markera}"]`)
                : [...rad.querySelectorAll('[data-urval]')].find(k => k.getAttribute('data-urval') === avvisad.varde);
            if (mal) mal.setAttribute('aria-invalid', 'true');
        }
        if (o.lista) {
            for (const ruta of rad.querySelectorAll('input[data-urval]')) /** @type {HTMLInputElement} */ (ruta).checked = !bort.has(ruta.getAttribute('data-urval'));
            const sum = rad.querySelector('[data-urval-summering]');
            const namn = o.underlag ? `Räkna för ${namnIMening(o.u.namn)}` : o.u.namn;
            if (sum) sum.textContent = `${namn}: ${synliga === o.varden.length ? `alla ${talformat(synliga, 'antal')}` : `${talformat(synliga, 'antal')} av ${talformat(o.varden.length, 'antal')}`}`;
            continue;
        }
        for (const b of rad.querySelectorAll('[data-urval]')) {
            const visas = !bort.has(b.getAttribute('data-urval'));
            b.setAttribute('aria-pressed', String(visas));
            if (visas && synliga <= 1) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
        }
    }
    const fel = el._rfUrvalFel || new Map();
    const rader = el._rfUrvalRader || [];
    const alla = rader.length ? rader[rader.length - 1].querySelector('[data-urval-alla]') : null;
    if (alla) /** @type {HTMLElement} */ (alla).hidden = !_rfUrvalAktivt(f) && !fel.size;
    const underlagAlla = rader.map(r => r.querySelector('[data-underlag-alla]')).find(Boolean);
    if (underlagAlla) /** @type {HTMLElement} */ (underlagAlla).hidden = !el._rfUnderlagText;
    const filterSum = el._rfUrvalFilterEl ? el._rfUrvalFilterEl.querySelector(':scope > [data-urval-filtersummering]') : null;
    if (filterSum) {
        const n = _rfUrvalAntalAktiva(el);
        _rfUrvalFilterRubrik(filterSum, n);
        el._rfUrvalFilterEl.toggleAttribute('data-aktivt', n > 0);
    }
    const harlett = harlettNot(el._rfHarlett);
    _rfUrvalNot(el, el._figur ? urvalBeskrivning(el._figur, f, { visaSma: !!(el._figurVal && el._figurVal.visaSma) }) : [], [...fel.values()], [...harlett.omraknade, ...harlett.utelamnade], _rfUnderlagNot(el));
}
function _rfUrvalVaxla(el, o, v) {
    if (o.underlag) {
        _rfUnderlagAndra(el, o, bort => {
            if (bort.has(v)) bort.delete(v);
            else if (o.lista || o.varden.length - bort.size > 1) bort.add(v);   // den sista valda knappen: inget händer
        }, { varde: v });
        return;
    }
    const f = el._figurFilter;
    if (!f) return;
    const bort = f.kategori.get(o.u.falt) || new Set();
    f.kategori.set(o.u.falt, bort);
    if (bort.has(v)) bort.delete(v);
    else if (!o.lista && o.varden.length - bort.size <= 1) return;   // den sista valda knappen (aria-disabled): inget händer
    else bort.add(v);
    _rfUrvalMinnas(el, o);
    // Ritningen först: noten (i _rfUrvalUppdatera) säger vad som hände med de härledda lagren i den nya bilden.
    _rfRitaSakert(el);
    _rfUrvalUppdatera(el);
}
// Ett intervallfält har ändrats: båda fälten läses. Ett fel markerar fältet och lämnar filtret som det var.
function _rfUrvalAndraIntervall(el, o, rad, andrat) {
    const f = el._figurFilter;
    if (!f) return;
    const falten = /** @type {HTMLInputElement[]} */ ([...rad.querySelectorAll('input[data-urval-grans]')]);
    /** @type {{min: number|null, max: number|null}} */
    const g = { min: null, max: null };
    let fel = '';
    for (const falt of falten) {
        const grans = falt.getAttribute('data-urval-grans') === 'max' ? 'max' : 'min';
        const v = _rfUrvalLasTal(falt.value);
        falt.removeAttribute('aria-invalid');
        if (Number.isNaN(v)) {
            falt.setAttribute('aria-invalid', 'true');
            fel = fel || `${grans === 'min' ? 'Minst' : 'Högst'} är inget tal`;
        } else g[grans] = v;
    }
    if (!fel && g.min != null && g.max != null && g.min > g.max) {
        andrat.setAttribute('aria-invalid', 'true');
        fel = 'Minst är större än högst';
    }
    if (fel) {
        el._rfUrvalFel.set(o.u.falt, `${o.u.namn}: ${fel}. Filtret är oförändrat.`);
        _rfUrvalUppdatera(el);
        return;
    }
    el._rfUrvalFel.delete(o.u.falt);
    const forra = f.intervall.get(o.u.falt) || { min: null, max: null };
    if (g.min == null && g.max == null) f.intervall.delete(o.u.falt); else f.intervall.set(o.u.falt, g);
    _rfUrvalMinnas(el, o);
    if (forra.min !== g.min || forra.max !== g.max) _rfRitaSakert(el);
    _rfUrvalUppdatera(el);
}
function _rfUrvalVisaAlla(el) {
    const f = el._figurFilter;
    if (!f) return;
    const aktivt = _rfUrvalAktivt(f);
    el._figurFilter = _rfUrvalTomtFilter();
    for (const o of el._rfUrvalDim || []) if (o.u.typ === 'kategori') el._figurFilter.kategori.set(o.u.falt, new Set());
    el._rfUrvalFel = new Map();
    if (el.id) for (const u of urvalLista(el._figur)) _rfUrvalMinne.delete(_rfUrvalNyckel(el, u));
    for (const falt of (el._rfUrvalRader || []).flatMap(r => [...r.querySelectorAll('input[data-urval-grans]')])) {
        /** @type {HTMLInputElement} */ (falt).value = '';
        falt.removeAttribute('aria-invalid');
    }
    if (aktivt) _rfRitaSakert(el);
    _rfUrvalUppdatera(el);
}
// Noten under diagrammet (samma stil och plats som zoomnoten) när ett filter är aktivt eller ett fält är fel.
// `delar` är filtret som text (urvalBeskrivning), samma text som exportens fotrad; `harlett` meningarna om de
// härledda lagren (harlettNot), sist.
// `underlag` är meningarna om underlaget (_rfUnderlagNot): ett avvisat val först, sedan vad diagrammet är räknat för.
function _rfUrvalNot(el, delar, fel = [], harlett = [], underlag = { fel: '', rakna: '', info: '' }) {
    let not = el._rfUrvalNotEl;
    const u = underlag || { fel: '', rakna: '', info: '' };
    if ((!delar || !delar.length) && !fel.length && !harlett.length && !u.fel && !u.rakna && !u.info) { if (not) not.remove(); delete el._rfUrvalNotEl; return; }
    if (!not) {
        not = document.createElement('p');
        not.className = 'k-mask-note';
        not.setAttribute('role', 'status');
        not.setAttribute('data-rf', 'urval');
        el.insertAdjacentElement('afterend', not);
        el._rfUrvalNotEl = not;
    }
    const urval = delar && delar.length ? `Diagrammet visar ett urval: ${delar.join('; ')}.` : '';
    const hela = urval || u.rakna ? 'Talen i texten och tabellerna gäller hela underlaget.' : '';
    not.textContent = [u.fel, ...fel, u.rakna, urval, hela, u.info, ...harlett].filter(Boolean).join(' ');
}
// rensaFigur: raderna och noten tas bort; minnet står kvar.
export function _rfUrvalTaBort(el) {
    for (const r of el._rfUrvalRader || []) r.remove();
    if (el._rfUrvalFilterEl) el._rfUrvalFilterEl.remove();
    delete el._rfUrvalRader;
    delete el._rfUrvalFilterEl;
    delete el._rfUrvalDim;
    delete el._rfUrvalFel;
    _rfUrvalNot(el, null);
}
// ---- Underlag: diagrammet räknat för en del av personerna (figur.underlag) ----
// Ett diagram som sammanfattar personer (lådor, fördelningar, percentiler) kan ha `figur.underlag = { dimensioner,
// rader, rita, k, kon? }` (se src/lib/figur.js). Raderna "Räkna för" står först bland filterraderna, med samma
// kontroller som en kategori (knappar, eller en lista med kryssrutor). Ett val räknar om diagrammet: rita(valda
// rader, { beskrivning }) är vyns egen beräkning med dess k-regler, och dess figur ritas i stället för originalet
// (el._rfUnderlagFigur; _rfGrundfigur). Ger rita en text i stället för en figur står texten i diagrammet.
//
// Skyddsregeln (underlagProva): både urvalet och resten — de övriga personerna i det underlag vyn ritar — ska ha
// noll eller minst k personer av vartdera könet. Ett val som bryter mot den görs inte: valet markeras (aria-invalid)
// och noten säger varför. Ett värde vars egen grupp inte klarar regeln står inte bland valen, och underlaget räknas
// för en dimension i taget (ett val i en annan dimension tar bort det förra, och noten säger det): skillnaden mellan
// två val är då alltid en förening av valbara, skyddade grupper.
//
// Noten: "Diagrammet är räknat för: sektor Vård och omsorg (120 personer)." Exportmenyns bild och diagramdata följer
// underlaget (fotraden och raden "Räknat för: …"); diagramTillBild (rapport, utskrift, ZIP, rapportunderlag) ritar
// alltid hela underlaget. Valet minns per diagram och dimension (`<id>|underlag:<falt>`) i samma minne som filtren och
// glöms med dem (_rfUrvalGlom). En kopia i Alla diagram har sitt eget val (sitt eget id).
function _rfUnderlagNyckel(el, u) { return `${el.id}|underlag:${u.falt}`; }
// Meningen när skyddsregeln stoppar ett val.
function _rfUnderlagRegelText(k) { return `Urvalet eller resten har färre än ${talformat(k, 'antal')} kvinnor eller män.`; }

// Vid ritaFigur: underlagets dimensioner (de med minst två valbara värden), valet ur minnet och figuren för valet.
export function _rfUnderlagSatt(el) {
    _rfUnderlagGlomEl(el);
    const u = el._figur && el._figur.underlag;
    if (!u || !el.id) return;
    const dims = [];
    const filter = new Map();
    /** @type {any} */ let vald = null;
    for (const dim of u.dimensioner) {
        const { varden, utelamnade } = underlagVarden(u, dim);
        if (varden.length < 2) continue;
        dims.push({ u: dim, varden, utelamnade, k: u.k, lista: urvalSomLista(dim, varden.length), underlag: true });
        const minne = _rfUrvalMinne.get(_rfUnderlagNyckel(el, dim));
        const bort = minne instanceof Set ? varden.filter(v => minne.has(v)) : [];
        // En dimension i taget: den första med ett minne gäller. Alla bortvalda i en knapprad: hela underlaget.
        const giltig = bort.length && !vald && (bort.length < varden.length || urvalSomLista(dim, varden.length));
        filter.set(dim.falt, new Set(giltig ? bort : []));
        if (giltig) vald = dim;
    }
    if (!dims.length) return;
    el._rfUnderlagDim = dims;
    el._rfUnderlagFilter = filter;
    // Ett val ur minnet som inte klarar regeln nu (en ny fil, en annan tröskel, ett annat BAS) gäller inte.
    if (vald && !underlagProva(u, filter).ok) {
        filter.set(vald.falt, new Set());
        el._rfUnderlagFel = `${_rfUnderlagRegelText(u.k)} Det tidigare valet för ${namnIMening(vald.namn)} gäller inte, och diagrammet visar hela underlaget.`;
    }
    _rfUnderlagRakna(el);
}

// Figuren för valet: rita(valda rader). Utan val: ingen (originalet ritas). Kastar om vyns rita kastar eller ger en
// ogiltig figur.
function _rfUnderlagRakna(el) {
    delete el._rfUnderlagFigur; delete el._rfUnderlagTom; delete el._rfUnderlagText; delete el._rfUnderlagAntal;
    const u = el._figur && el._figur.underlag;
    if (!u || !el._rfUnderlagFilter) return;
    const prov = underlagProva(u, el._rfUnderlagFilter);
    if (!prov.valet) return;
    const beskrivning = underlagBeskrivning(u, el._rfUnderlagFilter);
    el._rfUnderlagAntal = prov.valda.length;
    el._rfUnderlagText = `${beskrivning} (${talformat(prov.valda.length, 'antal')} ${prov.valda.length === 1 ? 'person' : 'personer'})`;
    if (!prov.valda.length) { el._rfUnderlagTom = 'Inga personer i urvalet'; return; }
    const ny = u.rita(prov.valda, { beskrivning });
    if (typeof ny === 'string' || ny == null) { el._rfUnderlagTom = ny || 'Inget att visa för urvalet'; return; }
    const { underlag: _bort, ...figur } = ny;   // underlaget hör till originalet
    valideraFigur(figur, `${el.id || 'diagram'}, underlag`);
    el._rfUnderlagFigur = figur;
}

// En ändring i en dimension: `andra(bort)` ändrar en kopia av dimensionens bortvalda värden. Klarar valet regeln
// räknas och ritas diagrammet om; annars ändras inget och valet markeras. `kalla` säger vilken kontroll som ändrades.
function _rfUnderlagAndra(el, o, andra, kalla) {
    const u = el._figur && el._figur.underlag, forra = el._rfUnderlagFilter;
    if (!u || !forra) return;
    const ny = new Map([...forra].map(([f, v]) => [f, new Set(v)]));
    const bort = ny.get(o.u.falt) || new Set();
    const fore = [...bort].sort().join('\u0000');
    andra(bort);
    ny.set(o.u.falt, bort);
    if ([...bort].sort().join('\u0000') === fore) return;
    // En dimension i taget: ett val här tar bort valet i de andra.
    const borttagna = [];
    if (bort.size) for (const d of el._rfUnderlagDim || []) {
        if (d.u.falt === o.u.falt) continue;
        const s = ny.get(d.u.falt);
        if (s && s.size) { borttagna.push(d.u); ny.set(d.u.falt, new Set()); }
    }
    if (!underlagProva(u, ny).ok) {
        el._rfUnderlagAvvisad = { falt: o.u.falt, ...kalla };
        el._rfUnderlagFel = `${_rfUnderlagRegelText(u.k)} Valet är inte gjort, och diagrammet är oförändrat.`;
        _rfUrvalUppdatera(el);
        return;
    }
    delete el._rfUnderlagAvvisad; delete el._rfUnderlagFel;
    el._rfUnderlagInfo = borttagna.length
        ? `Valet för ${borttagna.map(d => namnIMening(d.namn)).join(' och ')} togs bort: diagrammet räknas för en sak i taget.` : '';
    el._rfUnderlagFilter = ny;
    _rfUnderlagMinnas(el);
    _rfZoomGlom(el);
    try { _rfUnderlagRakna(el); _rfRitaOm(el); } catch (e) { _rfVisaFel(el, e); return; }
    _rfUrvalUppdatera(el);
}
// Minnet efter en ändring: dimensionen med ett val minns sina bortvalda värden, de andra glöms.
function _rfUnderlagMinnas(el) {
    if (!el.id) return;
    for (const d of el._rfUnderlagDim || []) {
        const nyckel = _rfUnderlagNyckel(el, d.u), b = el._rfUnderlagFilter.get(d.u.falt);
        if (b && b.size) _rfUrvalMinne.set(nyckel, new Set(b)); else _rfUrvalMinne.delete(nyckel);
    }
}
// "Räkna för alla": hela underlaget igen, och minnet glöms.
function _rfUnderlagAlla(el) {
    if (!el._rfUnderlagFilter) return;
    const hade = !!el._rfUnderlagText;
    for (const k of el._rfUnderlagFilter.keys()) el._rfUnderlagFilter.set(k, new Set());
    delete el._rfUnderlagAvvisad; delete el._rfUnderlagFel; delete el._rfUnderlagInfo;
    _rfUnderlagMinnas(el);
    if (hade) {
        _rfZoomGlom(el);
        try { _rfUnderlagRakna(el); _rfRitaOm(el); } catch (e) { _rfVisaFel(el, e); return; }
    }
    // Knappen döljs när den har gjort sitt: fokus till den första radens första knapp eller summering.
    const a = document.activeElement;
    if (a && a.hasAttribute && a.hasAttribute('data-underlag-alla')) {
        const forsta = (el._rfUrvalRader || [])[0]?.querySelector('[data-urval], [data-urval-summering]');
        if (forsta) /** @type {HTMLElement} */ (forsta).focus();
    }
    _rfUrvalUppdatera(el);
}
// Meningarna om underlaget i noten: ett avvisat val, vad diagrammet är räknat för, och ett val som togs bort.
function _rfUnderlagNot(el) {
    return { fel: el._rfUnderlagFel || '', rakna: el._rfUnderlagText ? `Diagrammet är räknat för: ${el._rfUnderlagText}.` : '', info: el._rfUnderlagInfo || '' };
}
// Värden som inte går att välja (för få kvinnor eller män i gruppen): en kort text sist i raden, utan namn.
function _rfUnderlagUtelamnade(rad, o) {
    if (!o.underlag || !o.utelamnade) return;
    const t = document.createElement('span');
    t.className = 'diagram-urval-traffar';
    t.setAttribute('data-underlag-utelamnade', '');
    t.textContent = `${talformat(o.utelamnade, 'antal')} till går inte att välja för sig: färre än ${talformat(o.k, 'antal')} kvinnor eller män`;
    rad.appendChild(t);
}
// Tar bort allt om underlaget från behållaren (rensaFigur, ny figur). Minnet står kvar.
export function _rfUnderlagGlomEl(el) {
    for (const k of ['_rfUnderlagDim', '_rfUnderlagFilter', '_rfUnderlagFigur', '_rfUnderlagTom', '_rfUnderlagText', '_rfUnderlagAntal',
        '_rfUnderlagFel', '_rfUnderlagAvvisad', '_rfUnderlagInfo']) delete el[k];
}

