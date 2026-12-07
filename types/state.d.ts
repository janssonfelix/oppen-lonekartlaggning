// Konkreta typer för appens tillstånd (src/app/12-tillstand.js) och expando-fält (types/globals.d.ts).

interface Lonerad {
    bas: string;
    yrke: string;
    lon: number;
    alder: number;
    kon: string;
    aid?: string;
    yrkeLabel?: string;
    poang?: number | null;
    ansvarskoder?: string | null;
    ansvarsgrupp?: string | null;
    radnr?: number | null;
}

interface PolicyRad {
    aid?: string | null;
    bas?: any;
    p10: number;
    med: number;
    p90: number;
}

interface StatistikRad {
    aid: any;
    aidFull?: string;
    bas?: string;
    median: number;
    p10: number;
    p90: number;
    nKv: number | null;
    nMa: number | null;
    andelKv: number | null;
}

interface PrioConfig {
    atgardThreshold: number;
    akutMinN: number;
    bevakaThreshold: number;
    analyseraThreshold: number;
}

interface PrioWeights {
    avvikelse: number;
    volym: number;
    jamstalldhet: number;
}

interface CostSettings {
    months: number;
    poPct: any;
}

interface OrganisationProfil {
    name: string;
    benchmarkLabel: string;
    benchmarkLabelGenitive: string;
    benchmarkShort: string;
    basSystem: string;
    aidSystem: string;
    poPctNote: string;
    orgTyp: string;
    locale: string;
    notes: string;
}

interface Importprofil {
    id: string;
    namn: string;
    kalla: string;
    rubriker: { [roll: string]: string[] };
    kannetecken: string[];
}

interface RapportRecept {
    id: string;
    namn: string;
    spec: {
        rad: string;
        kolumn: string | null;
        matt: string;
        delaKon: boolean;
        slaIhop: boolean;
        urval: { lage: string; villkor: any[] };
        gruppVillkor: any[];
    };
    upprepa: string | null;
}

interface PerBasRecept {
    dim: string;
    rader: string[];
    matt: string[];
    konsgap: boolean;
    aldersgrupper: boolean;
    aldersgranser: number[];
}

interface Ogonblicksbild {
    timestamp: string;
    label: string;
    n: number;
    nKv: number;
    nMa: number;
    medianKv: number | null;
    medianMa: number | null;
    rawGapPct: any;
    unexplainedGapPct: number | null;
    unexplainedPValue: number | null;
    underlag: string | null;
    avgAge: number | null;
    nBas: number;
}

interface BootstrapCI {
    ratio: { point: number; lo: number; hi: number };
    gapPct: { point: number; lo: number; hi: number };
    elapsed: number;
    B: number;
}

interface PowerAnalysis {
    n: number;
    nKv: number;
    nMa: number;
    mdePct: number;
    sigma: number;
    sigmaKalla: 'inomGrupp' | 'helaUrvalet';
    sigmaHela: number;
    sigmaGrupper: number;
    balanced: boolean;
}

interface ForecastTarget {
    bas: string;
    aid: string;
    kon?: string;
    lonCap?: any;
    mode: string;
    value: number | null;
    dist?: string;
    targetLevel?: string;
    pool?: string;
    ursprung?: string;
    kalla?: string;
}

interface ForecastScenario {
    budgetTxt: string;
    targetsCount: number;
    nKv: number;
    nMa: number;
    grupper: Array<{ bas: string; aid: string; n: number; andelKv: number; kostnad: number }>;
    summary: {
        använt: number;
        totalKostnad: number;
        rawGapFore: number | null;
        rawGapEfter: number | null;
        oforklaratEfter: number | null;
        equityCost: number;
        leapfrog: number;
    };
}

interface PrognosUtfall {
    pott: number;
    pottAngiven: boolean;
    använt: number;
    kvar: number | null;
    overBudget: boolean;
    totalKostnad: number;
    lonsummaFore: number;
    lonsummaEfter: number;
    rawGapFore: number | null;
    rawGapEfter: number | null;
    generellCost: number;
    riktadCost: number;
    equityCost: number;
    leapfrog: Array<Record<string, any>>;
    alloc: {
        perPerson: Array<Record<string, any>>;
        perGroup: Array<Record<string, any>>;
        totals: { totalRaise: number; generellCost: number; riktadCost: number };
    };
}

interface IndividlyftUtfall {
    flagged: Array<{ bas: string; aid: string; lon: number; benchmark: number; kalla: string; shortfall: number }>;
    count: number;
    totalCost: number;
    perGroup: Array<{ bas: string; aid: string; count: number; cost: number }>;
}

interface PrognosTillstand {
    budget: { mode: string; value: number | null };
    generell: { mode: string; value: number | null };
    targets: ForecastTarget[];
    minGroupN: number;
    roundStep: number;
    years: number;
    scenarios: { A: ForecastScenario | null; B: ForecastScenario | null };
    result: PrognosUtfall | null;
    _remediation?: IndividlyftUtfall;
}

interface Forhandskontroll {
    tolkning: Array<{ radnr: number | null; anvands: boolean; celler: Record<string, any> }>;
    sammandrag: {
        totalt: number;
        anvands: number;
        bortfall: Array<{ kod: string; antal: number; text: string; exempel: string[] }>;
        ogiltigLon: { antal: number; exempel: string[] };
        ogiltigAlder: { antal: number; exempel: string[] };
        fodelsear: number;
    };
    fordelning: {
        bas: { varden: Array<{ bas: string; antal: number }>; ovanliga: string[] };
        kon: Array<{ 'rå': string; tolkat: string | null; antal: number }>;
        lon: { min: number; median: number; max: number } | null;
        alder: { min: number; max: number; utanfor: number } | null;
        smaBas: { k: number; bas: string[]; rader: number; andel: number };
    };
    varningar: Array<{ kod: string; niva: string; text: string }>;
    kolumner: {
        anvanda: Array<{ roll: string; rubrik: string }>;
        oanvanda: string[];
        profil: { namn: string; kalla: string; text?: string } | null;
    };
    filnamn?: string | null;
    vantar?: boolean;
    ejInlast?: boolean;
}

interface MalbildJamforelseTillstand {
    a: PolicyRad[];
    aNamn: string;
    aFilnamn: string | null;
    b: PolicyRad[];
    bNamn: string;
    bFilnamn: string | null;
}

interface AppTillstand {
    data: Lonerad[];
    policy: PolicyRad[];
    policyNamn: string | null;
    policyKortnamn: string | null;
    policyKalla: 'fil' | 'paket' | 'demo' | null;
    malbildJmf: MalbildJamforelseTillstand;
    statistik: StatistikRad[];
    statistikNamn: string | null;
    statistikKalla: 'fil' | 'paket' | 'demo' | null;
    paket: any;
    paketInbakat: null | { skapad: string; organisation: string; verktygsversion: string; verktygssha: string; text: string };
    isDemo: boolean;
    demoStort: boolean;
    prioConfig: PrioConfig;
    prioWeights: PrioWeights;
    costSettings: CostSettings;
    kLage: 'skarm' | 'export';
    utkastPerBas: boolean;
    rapportUrval: { ordning: string[]; med: string[]; fast?: string } | null;
    rapportTabeller: RapportRecept[];
    perBasRecept: PerBasRecept | null;
    forklaringsmodell: null | { bas: boolean; alder: boolean; yrkesgrupp: boolean; skal: string };
    gapUppdelning: null | { variabler: string[] };
    bristAids: Set<string>;
    scenarios: Ogonblicksbild[];
    snapshot: Ogonblicksbild | null;
    forraArsbokslut: any;
    profile: OrganisationProfil;
    filnamn: { data: string | null; policy: string | null; statistik: string | null };
    kTroskel: number;
    paketLas: { kTroskelLagst: number | null; inaktivitetMin: number | null; smaGrupperIExport: boolean };
    bootstrapCI: BootstrapCI | null;
    powerAnalysis: PowerAnalysis | null;
    forecast: PrognosTillstand;
    inactivityTimeoutMin: number;
    likvardighet: {
        kvinnoTrosholdPct: number;
        kvDomDefinition: 'do' | 'scb';
        jamforelse: 'alla' | 'mansdominerade';
        minGapPct: number;
        topN: number;
        poangBandPct: number;
        result: any;
    };
    arbetsvardering: { byKey: Map<string, number>; count: number; hasBas: boolean } | null;
    lonemanad: string;
    columnMap: { [roll: string]: string } | null;
    importprofiler: Importprofil[];
    importprofil: null | { id: string; namn: string; kalla: string; mappning: { [roll: string]: string } };
    forhandskontroll: Forhandskontroll | null;
    forhandskontrollStopp: boolean;
    ansvarKolumn: { namn: string; giltiga?: number | null; godkand?: boolean } | null;
    _dataHeaders: string[];
    dataAudit?: any;
    statistikHasP10?: boolean;
    statistikHasP90?: boolean;
    statistikHasKon?: boolean;
    _interntFel?: Array<{ plats: string; typ: string }>;
    _actionChecklistDone?: Set<string>;
    _lastStructureFile?: File | null;
    _lifecycleCache?: any;
    flerKolumner: { [tabell: string]: boolean };
    handlingsplan: {
        [nyckel: string]: {
            sakligt: string;
            ansvarig: string;
            tidsplan: string;
            status: string;
            egen?: boolean;
            atgard?: string;
            grupp?: string;
            skal?: { kategori: string; belopp: number; kommentar: string }[];
        };
    };
}
