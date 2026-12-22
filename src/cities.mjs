// Cities: a GeoNames cities parser and a name search. Pure functions, no network, no DOM.
// The code lives in city-search.mjs (so the page can ship it without the licence URL below); this file re-exports it and holds the credit.
// Data: GeoNames "cities*.txt" (cities500 / cities1000 / cities5000 / cities15000), tab separated UTF-8, no header.
// The caller fetches and hosts the file; this module never does. Licence: CC BY 4.0, so the credit below must be shown.
export const GEONAMES_CREDIT = 'City data: GeoNames (geonames.org), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).';
export * from './city-search.mjs';
