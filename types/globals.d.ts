// Deklarationer för de inlinade tredjepartsbiblioteken (vendor/) som appen når
// som globaler i dist/app.js. Avsiktligt minimala: biblioteken typas som `any`
// så att typkontrollen (npm run typecheck) gäller vår egen kod, inte deras API.
declare const d3: any;
declare const XLSX: any;
declare const Papa: any;
declare const JSZip: any;

// Appens egna fält på DOM-element ("expando"): tabellrader bär sitt dataunderlag (för export och
// länkade vyer), diagrambehållare sin figur. Deklareras här så att typkontrollen vet att de finns
// — och fångar en felstavning av dem.
interface Element {
    _markering?: string[];
    _sortInit?: boolean;
    _collapseInit?: boolean;
    _exportToolsInit?: boolean;
    _figur?: Record<string, any>;
    _figurVal?: {
        visaSma?: boolean;
        hojd?: number;
        bredd?: number;
        tomtext?: string;
        vidKlick?: Function;
        exportMedSma?: Function;
        exportBeskrivning?: string;
        exportAnteckning?: string;
        [k: string]: any;
    };
    _rfZoom?: { x: [number, number]; y: [number, number] };
    _gd?: Element;
    _rapportRow?: { kategori: string; bas: string; rad: Record<string, any>; polRow: PolicyRad | null };
    _paygapRow?: Record<string, any>;
    _euRow?: any;
    _prioItem?: Record<string, any>;
    _exportBeskrivning?: string;
}
