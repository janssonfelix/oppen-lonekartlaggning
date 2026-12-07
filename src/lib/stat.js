// SPDX-License-Identifier: MIT
// Copyright 2026 Felix Jansson
/**
 * Öppen lönekartläggning — Pure statistical kernel
 *
 * Denna modul är ENDA KÄLLAN (single source of truth) för den matematiska
 * kärnan och kan testas via Vitest utan att ladda DOM/CSP. Appen importerar
 * modulen. tests/stat.test.js verifierar de numeriska resultaten.
 *
 * Funktioner exporterade:
 *   - median, kvantil, linjarRegression     (Stat-objektet i appen pekar hit)
 *   - matrisprodukt, invertera              (matrisalgebra)
 *   - anpassaOLS                            (OLS + HC3-robusta SE)
 *   - normalCdf                             (Φ; t-fördelningen vid df > 1e6)
 *   - bhJustera                             (Benjamini–Hochberg-korrigering för många tester)
 *   - percentilintervall                    (95 %-percentilintervallet ur sorterade dragningar)
 *   - avrundaSymmetriskt                    (avrundningen i talformaten: halvorna bort från noll)
 */

/**
 * Avrundar ett tal för visning till `dec` decimaler med halvorna bort från noll, så att ett tal och dess motsatta
 * tal alltid visas med samma siffror (Math.round avrundar halvorna uppåt: −1 600,5 blev −1 600 men 1 600,5 blev
 * 1 601). Noll blir 0, aldrig −0. Talformaten i appen och i lib använder den; beräkningar avrundar på sitt eget sätt.
 * @param {number} x
 * @param {number} [dec]
 * @returns {number}
 */
export function avrundaSymmetriskt(x, dec = 0) {
    const f = 10 ** dec, r = Math.sign(x) * Math.round(Math.abs(x) * f) / f;
    return r === 0 ? 0 : r;
}

/**
 * Beräknar median (P50) av en talsekvens.
 * @param {number[]} varden
 * @returns {number} 0 om tom, annars mittenelementet i sorterad lista.
 */
export function median(varden) {
    if (!varden.length) return 0;
    const s = [...varden].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Median av en STIGANDE sorterad lista utan positionerna i `bort` (stigande, unika), utan att listan kopieras. */
export function medianUtanPositioner(s, bort) {
    const n = s.length - bort.length;
    const vid = p => { let q = p; for (const b of bort) { if (b <= q) q++; else break; } return s[q]; };
    return n % 2 ? vid((n - 1) / 2) : (vid(n / 2 - 1) + vid(n / 2)) / 2;
}

/**
 * Kvantil via linjär interpolation (typ 7, samma som R's default).
 * @param {number[]} varden
 * @param {number} q ∈ [0,1]
 * @returns {number}
 */
export function kvantil(varden, q) {
    if (!varden.length) return 0;
    const s = [...varden].sort((a, b) => a - b);
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/**
 * Enkel linjär regression y = m·x + b via OLS minsta kvadrat.
 * @param {Array<[number, number]>} data
 * @returns {{m:number, b:number, r2:number} | null} null med färre än två punkter eller utan spridning i x
 *   (alla x lika): då finns ingen lutning att räkna
 */
export function linjarRegression(data) {
    const n = data.length;
    if (n < 2) return null;
    let sumX = 0, sumY = 0;
    for (let i = 0; i < n; i++) {
        sumX += data[i][0];
        sumY += data[i][1];
    }
    const meanX = sumX / n, meanY = sumY / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) {
        const dx = data[i][0] - meanX;
        const dy = data[i][1] - meanY;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }
    if (!(sxx > 1e-12 * (sxx + n * meanX * meanX))) return null;   // avrundningsfel: lika x med decimaler ger inte exakt 0
    const m = sxy / sxx;
    const b = meanY - m * meanX;
    let ssRes = 0;
    for (let i = 0; i < n; i++) {
        ssRes += (data[i][1] - (m * data[i][0] + b)) ** 2;
    }
    const ssTot = syy;
    return { m, b, r2: ssTot > 0 ? 1 - ssRes / ssTot : 0 };
}

/**
 * Standardnormal CDF Φ(x) — Abramowitz & Stegun 26.2.17 (abs.fel < 7.5e-8).
 * @param {number} x
 * @returns {number}
 */
export function normalCdf(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp((-x * x) / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
}

/** ln Γ(x) (Lanczos, g = 7, 9 koefficienter; relativt fel < 1e-13 för x > 0). */
function _lnGamma(x) {
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
        -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - _lnGamma(1 - x);
    x -= 1;
    let a = c[0];
    const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/**
 * Regulariserad ofullständig betafunktion I_x(a, b) via Lentz kedjebråk
 * (Numerical Recipes, betacf). Konvergerar snabbt för x < (a+1)/(a+b+2);
 * annars används symmetrin I_x(a,b) = 1 − I_{1−x}(b,a).
 */
function _regOfullstandigBeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    if (x > (a + 1) / (a + b + 2)) return 1 - _regOfullstandigBeta(1 - x, b, a);
    const lnFront = _lnGamma(a + b) - _lnGamma(a) - _lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
    const tiny = 1e-300;
    let c = 1, d = 1 - (a + b) * x / (a + 1);
    if (Math.abs(d) < tiny) d = tiny;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
        c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
        d = 1 / d; h *= d * c;
        aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
        d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
        c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < 3e-14) break;
    }
    return Math.exp(lnFront) * h / a;
}

/**
 * t-fördelningens CDF P(T ≤ t | df), exakt via den regulariserade ofullständiga
 * betafunktionen: P(|T| > t) = I_x(df/2, 1/2) med x = df / (df + t²).
 * Konvergerar mot normalfördelningen när df → ∞. (ADR-45: Hills approximation
 * gav vid df = 5 kvantilen 2,62 i stället för 2,57.)
 * @param {number} t  - teststatistika
 * @param {number} df - frihetsgrader (n − k)
 * @returns {number} P(T ≤ t)
 */
export function tFordelningCdf(t, df) {
    if (!isFinite(t) || !(df > 0)) return NaN;
    if (df > 1e6) return normalCdf(t);
    const x = df / (df + t * t);
    const twoSided = _regOfullstandigBeta(x, df / 2, 0.5);   // P(|T| > |t|)
    return t >= 0 ? 1 - twoSided / 2 : twoSided / 2;
}

/**
 * t-fördelningens kvantil: det t för vilket P(T ≤ t | df) = p. Används för
 * konfidensintervall (p = 0,975 ger halvbredden för 95 %). Inverterar tFordelningCdf
 * med bisektion, vid alla df (ADR-105; tFordelningCdf går själv över i normalfördelningen vid df > 1e6).
 * @param {number} p  - sannolikhet i (0, 1)
 * @param {number} df - frihetsgrader (n − k)
 * @returns {number} kvantilen, NaN vid ogiltiga argument
 */
export function tKvantil(p, df) {
    if (!(p > 0 && p < 1) || !(df > 0)) return NaN;
    const cdf = t => tFordelningCdf(t, df);
    let lo = -1, hi = 1;
    while (cdf(lo) > p) lo *= 2;
    while (cdf(hi) < p) hi *= 2;
    for (let i = 0; i < 100 && hi - lo > 1e-9; i++) {
        const mid = (lo + hi) / 2;
        if (cdf(mid) < p) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
}

/**
 * Tvåsidigt p-värde för en regressionskoefficient ur t-fördelningen med df = n − k, vid alla df (ADR-105).
 * @param {number} t - β / SE
 * @param {number} n    - antal observationer
 * @param {number} k    - antal regressorer
 * @returns {number} 2-sidigt p-värde
 */
export function pVardeTvasidigt(t, n, k) {
    const df = n - k;
    if (!isFinite(t) || !(df > 0)) return NaN;
    const absT = Math.abs(t);
    return 2 * tFordelningCdf(-absT, df);
}

/** Matrisprodukt C = A·B. */
export function matrisprodukt(A, B) {
    const m = A.length, n = B[0].length, p = B.length;
    const C = Array.from({ length: m }, () => new Array(n).fill(0));
    for (let i = 0; i < m; i++) {
        for (let k = 0; k < p; k++) {
            const a = A[i][k];
            if (a === 0) continue;
            for (let j = 0; j < n; j++) C[i][j] += a * B[k][j];
        }
    }
    return C;
}

/**
 * Matrisinvers via Gauss-Jordan med partial pivoting.
 * @param {number[][]} A
 * @returns {number[][]|null} null om singulär (pivotelement < 1e-10).
 */
export function invertera(A) {
    const n = A.length;
    const M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let i = 0; i < n; i++) {
        let max = Math.abs(M[i][i]), mr = i;
        for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > max) { max = Math.abs(M[k][i]); mr = k; }
        if (max < 1e-10) return null;
        if (mr !== i) [M[i], M[mr]] = [M[mr], M[i]];
        const piv = M[i][i];
        for (let j = 0; j < 2 * n; j++) M[i][j] /= piv;
        for (let k = 0; k < n; k++) {
            if (k === i) continue;
            const f = M[k][i];
            if (f === 0) continue;
            for (let j = 0; j < 2 * n; j++) M[k][j] -= f * M[i][j];
        }
    }
    return M.map(r => r.slice(n));
}

/**
 * OLS-estimat med klassisk + HC3-robusta vcov (Long & Ervin 2000).
 *
 * Returnerar:
 *   { beta, R2, n, k, vcovHC3, vcovClassic, rss, adjR2, sigma2, XtXinv, hHoga, utanSpridning }
 * utanSpridning = residualerna saknar spridning: varje residual är i kvadratiskt medel högst SPRIDNING_TOL gånger
 * utfallets nivå (max |y|, minst 1). Då är anpassningen exakt (eller utfallet konstant), och standardfel, p-värde och
 * intervall är flyttalsbrus; anroparen redovisar ingen osäkerhet. Koefficienter under samma tolerans sätts då till 0, så
 * att ett konstant utfall ger exakt 0 i stället för bruset.
 * hHoga = antalet observationer med hävstång h_i > 0,99; antalet visas i regressionskortets tekniska specifikation.
 * Bara en observation med h = 1 (en ensam person i en indikator, residualen 0) får vikten 0 i HC3-köttet; övriga
 * bidrar med e²/(1 − h)², också de med hög hävstång.
 * hTillagg (valfri) läggs till hävstången per rad innan HC3 och hHoga räknas: när X är inomtransformerad ger
 * 1/n_g per rad den fulla designens hävstång (ADR-77, inomYrkesgrupp i regression.js).
 *
 * @param {number[][]} X - n×k designmatris.
 * @param {number[]} y    - n-vektor.
 * @param {number[]|null} [hTillagg] - n-vektor som läggs till hävstången h_i (gruppdelen vid inomtransformation).
 * @returns {null | {beta:number[], R2:number, n:number, k:number, vcovHC3:number[][], vcovClassic:number[][], rss:number, adjR2:number, sigma2:number, XtXinv:number[][], hHoga:number, utanSpridning:boolean}}
 */
export function anpassaOLS(X, y, hTillagg = null) {
    if (!X || !X.length || !X[0]?.length) return null;
    const n = X.length, k = X[0].length;
    if (n < k + 2) return null;
    // Indikatorerna gör X glest: varje rad har få nollskilda kolumner. Summorna räknas bara över dem, i samma ordning
    // över raderna som en full matrisprodukt, så att resultatet är detsamma (en term som är 0 ändrar inte summan).
    const nz = X.map(row => { const ix = []; for (let a = 0; a < k; a++) if (row[a] !== 0) ix.push(a); return ix; });
    const XtX = Array.from({ length: k }, () => new Array(k).fill(0));
    const Xty = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
        const xi = X[i], ix = nz[i], yi = y[i];
        for (let p = 0; p < ix.length; p++) {
            const a = ix[p], va = xi[a], rad = XtX[a];
            for (let q = 0; q < ix.length; q++) { const b = ix[q]; rad[b] += va * xi[b]; }
            Xty[a] += va * yi;
        }
    }
    const XtXinv = invertera(XtX);
    if (!XtXinv) return null;
    let beta = matrisprodukt(XtXinv, Xty.map(v => [v])).map(r => r[0]);

    const yhat = X.map((row, i) => { let s = 0; for (const a of nz[i]) s += row[a] * beta[a]; return s; });
    const resid = y.map((yi, i) => yi - yhat[i]);
    const ymean = y.reduce((s, v) => s + v, 0) / n;
    let rss = 0, tss = 0;
    for (let i = 0; i < n; i++) {
        rss += resid[i] * resid[i];
        tss += (y[i] - ymean) ** 2;
    }
    const tol = SPRIDNING_TOL * y.reduce((m, v) => Math.max(m, Math.abs(v)), 1);
    const utanSpridning = rss <= n * tol * tol;
    if (utanSpridning) beta = beta.map(b => (Math.abs(b) < tol ? 0 : b));
    const R2 = tss > 0 ? 1 - rss / tss : 0;
    const sigma2 = n - k > 0 ? rss / (n - k) : 0;

    const vcovClassic = XtXinv.map(row => row.map(v => v * sigma2));

    // HC3: leverages h_i = x_i' (X'X)^-1 x_i (+ hTillagg_i)
    const h = X.map((xi, i) => {
        let s = hTillagg ? hTillagg[i] : 0;
        const ix = nz[i];
        for (let p = 0; p < ix.length; p++) {
            const a = ix[p], inv = XtXinv[a];
            let sa = 0;
            for (let q = 0; q < ix.length; q++) { const b = ix[q]; sa += inv[b] * xi[b]; }
            s += xi[a] * sa;
        }
        return s;
    });
    const hHoga = h.filter(hi => hi > 0.99).length;
    const meat = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) {
        const denom = (1 - h[i]) ** 2;
        const w = denom > 1e-12 ? (resid[i] * resid[i]) / denom : 0;
        const xi = X[i], ix = nz[i];
        for (let p = 0; p < ix.length; p++) {
            const a = ix[p], wa = w * xi[a], rad = meat[a];
            for (let q = 0; q < ix.length; q++) { const b = ix[q]; rad[b] += wa * xi[b]; }
        }
    }
    const breadMeat = matrisprodukt(XtXinv, meat);
    const vcovHC3 = matrisprodukt(breadMeat, XtXinv);
    const adjR2 = (n - k) > 0 ? 1 - (1 - R2) * (n - 1) / (n - k) : 0;

    return { beta, R2, n, k, vcovHC3, vcovClassic, rss, adjR2, sigma2, XtXinv, hHoga, utanSpridning };
}

/** Den relativa toleransen för en residual utan spridning i anpassaOLS: långt över flyttalsbruset (omkring 1e-15 av
 * nivån) och långt under en verklig löneskillnad (en krona på 100 000 kr är 1e-5 i log-lön). */
export const SPRIDNING_TOL = 1e-9;

/** z för 95 % tvåsidigt: trattens fält och slumpens gränser (konfidensbandet kring regressionslinjen använder t-kvantilen). */
export const Z_95 = 1.96;
/** Faktorn i minsta upptäckbara skillnad: 1,96 (α = 0,05 tvåsidigt) + 0,842 (styrka 80 %). */
export const Z_STYRKA = 2.802;
/** σ ur medianens absoluta avvikelse: 1,4826 × MAD är σ vid normalfördelning. */
export const MAD_TILL_SIGMA = 1.4826;
/** Medianens standardfel i förhållande till medelvärdets vid normalfördelning (√(π/2)). */
export const MEDIAN_SE_FAKTOR = 1.2533;

/** Percentilintervallets svans: andelen av de sorterade dragningarna som ligger under den nedre gränsen, och lika
 * många över den övre. */
export const KI_NEDRE = 0.025;

/**
 * Det 95-procentiga percentilintervallet ur en STIGANDE sorterad lista med dragningar (bootstrap, omkastning). Indexen
 * är symmetriska (ADR-86): den nedre gränsen är värdet med index golvet av n · 0,025 (räknat från 0), den övre värdet
 * med index n − 1 − golvet av n · 0,025, så att lika många dragningar ligger under den nedre som över den övre (med
 * B = 1000: 25 på var sida). Indexräkningen finns bara här, så att alla intervall i verktyget tas på samma sätt.
 * @param {ArrayLike<number>} sorterad
 * @returns {{lag:number, hog:number}}
 */
export function percentilintervall(sorterad) {
    const n = sorterad.length, svans = Math.floor(n * KI_NEDRE);
    return { lag: sorterad[svans], hog: sorterad[n - 1 - svans] };
}

/**
 * Benjamini–Hochbergs korrigering för många samtidiga tester (FDR). Ger q-värdena i samma ordning som indata:
 * q = min(1, p·m/rang) med p-värdena sorterade stigande, gjorda monotona bakifrån så att q inte minskar med
 * stigande rang. Lika p-värden får lika q. Ett enda test ger p oförändrat; en tom lista ger en tom lista.
 * Indata ska vara ändliga p-värden; anroparen väljer vilka tester som ingår (ett per BAS-intervall med
 * status ok i regressionen per BAS-intervall, så att kortet, Att göra och protokollet räknar på samma m).
 * Samma tal som statsmodels multipletests(method='fdr_bh').
 * @param {number[]} pVarden
 * @returns {number[]}
 */
export function bhJustera(pVarden) {
    const m = pVarden.length;
    const ordning = pVarden.map((_, i) => i).sort((a, b) => pVarden[a] - pVarden[b]);
    const q = new Array(m);
    let lagst = 1;
    for (let r = m; r >= 1; r--) {
        const i = ordning[r - 1];
        lagst = Math.min(lagst, pVarden[i] * m / r);
        q[i] = lagst;
    }
    return q;
}
