// The words on the shop signs of the map's buildings (src/fronts.mjs). They say what KIND of shop it is, never the real shop's name: the front is our
// guess, so it must not carry somebody's name. Pure: drawing them is src/frontpaint.mjs.
// A sign: [type letter (SHOP_TYPES in mapitems.mjs), words in Malaysia, words elsewhere, board colour, letter colour]. Words in Malaysia and Singapore
// mix Malay and English, as the streets there do.
export const SIGNS = Object.freeze([
  ['f', 'RESTORAN', 'RESTAURANT', '#b3201c', '#ffe9a8'], ['f', 'NASI KANDAR', 'NOODLE HOUSE', '#1d6b3c', '#ffffff'], ['f', 'KEDAI MAKAN', 'FOOD CORNER', '#f0c419', '#9c1d14'],
  ['f', 'MEE & NASI', 'RICE & NOODLES', '#ffffff', '#b3201c'], ['f', 'RESTORAN ANEKA', 'SEAFOOD', '#14487a', '#ffffff'], ['f', 'SATAY & SUP', 'GRILL', '#7c1f16', '#f7d774'],
  ['c', 'KOPITIAM', 'COFFEE HOUSE', '#5b3a21', '#f4e3c3'], ['c', 'KAFE', 'CAFE', '#20362f', '#e9e2cf'], ['c', 'KEDAI ROTI', 'BAKERY', '#f2e6cf', '#7a3e1d'], ['c', 'TEH & KEK', 'TEA & CAKES', '#dfe9df', '#2f5a45'],
  ['b', 'BISTRO', 'BISTRO', '#1b1b1f', '#e8b04b'], ['b', 'RESTOBAR', 'BAR', '#2a1a2e', '#f2d3e0'],
  ['g', 'MINI MARKET', 'MINI MARKET', '#12703d', '#ffffff'], ['g', 'KEDAI RUNCIT', 'GROCERIES', '#d8452a', '#ffffff'], ['g', 'PASAR SEGAR', 'FRESH MARKET', '#3c8b2f', '#fff6c9'], ['g', 'BUAH-BUAHAN', 'FRUITS', '#f2a41f', '#3a2a10'],
  ['g', '24 JAM', 'OPEN 24 HOURS', '#1b4f9c', '#ffffff'],
  ['w', 'BUTIK', 'BOUTIQUE', '#f4efe8', '#2b2b2b'], ['w', 'TEKSTIL', 'TEXTILES', '#7a1f4b', '#f6d9a9'], ['w', 'KASUT & BEG', 'SHOES & BAGS', '#202a44', '#ffffff'], ['w', 'PAKAIAN', 'CLOTHING', '#c9372c', '#ffffff'], ['w', 'KEDAI EMAS', 'JEWELLER', '#6d1014', '#f3cd63'],
  ['m', 'FARMASI', 'PHARMACY', '#ffffff', '#0f7a3f'], ['m', 'KLINIK', 'CLINIC', '#ffffff', '#14559a'], ['m', 'KLINIK GIGI', 'DENTIST', '#dcecf7', '#14559a'], ['m', 'OPTIK', 'OPTICIAN', '#173f6b', '#ffffff'],
  ['h', 'HOTEL', 'HOTEL', '#26324a', '#f0d58c'], ['h', 'RUMAH TUMPANGAN', 'GUEST HOUSE', '#4d2f20', '#f3e6cd'], ['h', 'HOTEL BAJET', 'BUDGET HOTEL', '#c8321f', '#ffffff'],
  ['o', 'PEJABAT', 'OFFICE', '#dfe3e6', '#27343d'], ['o', 'PENGURUP WANG', 'MONEY CHANGER', '#f5c518', '#1b1b1b'], ['o', 'PERCETAKAN', 'PRINTING', '#0e6a8a', '#ffffff'], ['o', 'INSURANS', 'INSURANCE', '#ffffff', '#8a1c1c'],
  ['r', 'SALON RAMBUT', 'HAIR SALON', '#e7d5e6', '#5a2a5f'], ['r', 'GUNTING RAMBUT', 'BARBER', '#1e3a68', '#ffffff'], ['r', 'DOBI', 'LAUNDRY', '#2aa0c8', '#ffffff'], ['r', 'SPA & URUT', 'SPA', '#5f7a52', '#f5efdc'],
  ['s', 'KEDAI HARDWARE', 'HARDWARE', '#e0661c', '#ffffff'], ['s', 'ALAT ELEKTRIK', 'ELECTRICAL', '#f3d31c', '#14315f'], ['s', 'KEDAI BUKU', 'BOOKS & PAPER', '#2f5d8c', '#ffffff'], ['s', 'TELEFON BIMBIT', 'PHONE SHOP', '#141414', '#7de0ff'],
  ['s', 'TAYAR & BATERI', 'TYRES & BATTERIES', '#1f1f1f', '#f2b705'], ['s', 'PERABOT', 'FURNITURE', '#7b4a24', '#fff1d6'], ['s', 'KEDAI BUNGA', 'FLOWERS', '#f7e6ee', '#a12a5c'], ['s', 'CENDERAMATA', 'GIFTS', '#b6344f', '#ffffff'],
  ['s', 'KEDAI BASIKAL', 'BICYCLES', '#1f6f63', '#ffffff'], ['s', 'JAM & KUNCI', 'WATCHES & KEYS', '#e9e4d6', '#243b55'],
].map(Object.freeze));

const byType = new Map();
SIGNS.forEach(([type], i) => { if (!byType.has(type)) byType.set(type, []); byType.get(type).push(i); });
// The number of the sign for a shop of this type: the same h gives the same sign.
export function signFor(type, region, h) {
  const list = byType.get(type) ?? byType.get('s');
  return list[(h >>> 0) % list.length];
}
export const signWords = (i, region) => SIGNS[i][region === 'my' ? 1 : 2];
// The picture the signs are drawn in: 4 columns, 12 rows (room for 48).
export const SIGN_COLUMNS = 4, SIGN_ROWS = 12;
