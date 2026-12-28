// The official Dutch aerial photo on the ground (PDOK "Luchtfoto Actueel Ortho", Beeldmateriaal). Pure: no network, no DOM.
// The download is site/editor/aerial.js (through mapload.js, the only file that asks a map server); this file decides whether a place is in the
// Netherlands, which tiles cover it, and where each point of the ground lies on the stitched picture. Sources and licence: docs/phase3-map-loading.md (f).
// Only the setting is ever saved (world.aerialPhoto = false when switched off); the pictures are kept in memory only.
import { HOSTS } from './mapplan.mjs';
import { areaBounds } from './elevation.mjs';
import { bboxCentre, bboxSizeMetres, makeProjection } from './geo.mjs';
import { TERRAIN_KIND } from './terrain.mjs';

export const AERIAL_HOST = HOSTS.aerial_pdok;
export const AERIAL_LAYER = 'Actueel_orthoHR';        // the newest nationwide year, 8 cm
export const MAX_AERIAL_TILES = 64;
export const MAX_AERIAL_BYTES = 8 * 1024 * 1024;      // for the whole photo of one place
export const MAX_AERIAL_TILE_BYTES = 256 * 1024;      // measured 22 to 30 KB
export const AERIAL_IN_FLIGHT = 2;
export const MAX_AERIAL_ZOOM = 21;                    // the finest level the HR layer has
export const BLANK_TILE_BYTES = 4096;                 // outside the Netherlands the service answers a small all-white tile
export const BORDER_MARGIN_METRES = 300;              // a tile this close to the outline, or beyond it, may hold white "no photo" pixels
export const AERIAL_CREDIT = 'Aerial photo: Beeldmateriaal.nl, served by PDOK. Licence CC BY 4.0 (creativecommons.org/licenses/by/4.0). Tiles joined and laid over the ground height.';
export const AERIAL_NAME = 'PDOK Luchtfoto Actueel Ortho (Beeldmateriaal) aerial photo';
// for a GLB or Godot file, which carries the credit of the world but not the photo itself
export const AERIAL_EXPORT_CREDIT = `${AERIAL_CREDIT} The photo itself is not inside this file.`;

// The land border of the Netherlands as [longitude, latitude] corners: Kadaster, "bestuurlijke gebieden", landgebied (CC BY 4.0),
// simplified to 572 corners (about 200 m), read 28 Dec 2026. Only the outer ring is kept.
export const NL_OUTLINE = [[[5.9533,51.748],[5.9921,51.7702],[5.9824,51.7737],[5.9902,51.7834],[5.9745,51.7851],[5.9791,51.7977],[5.9466,51.8135],[5.9582,51.8169],[5.945,51.8235],[5.963,51.8369],[5.9867,51.8307],[6.0023,51.8325],[6.0178,51.8416],[6.0292,51.8451],[6.0357,51.8426],[6.0553,51.8524],[6.0514,51.8567],[6.0596,51.8576],[6.0635,51.8655],[6.1011,51.849],[6.1666,51.8407],[6.167,51.8616],[6.1445,51.8697],[6.1371,51.8858],[6.1034,51.8925],[6.1179,51.9017],[6.1257,51.8982],[6.1562,51.9052],[6.1656,51.8986],[6.1698,51.9013],[6.1911,51.8917],[6.1914,51.8874],[6.182,51.8858],[6.1848,51.8816],[6.2151,51.8676],[6.2618,51.8681],[6.2698,51.8741],[6.2799,51.8741],[6.299,51.8678],[6.3062,51.8491],[6.3472,51.8507],[6.3603,51.8458],[6.3633,51.8352],[6.3881,51.8337],[6.4018,51.8273],[6.4075,51.8281],[6.4024,51.8445],[6.409,51.8533],[6.388,51.8619],[6.3906,51.874],[6.4274,51.8659],[6.4324,51.8594],[6.4512,51.8652],[6.4725,51.8538],[6.5003,51.8623],[6.5012,51.8681],[6.5246,51.8737],[6.5442,51.8846],[6.5524,51.8862],[6.5606,51.8822],[6.5858,51.8941],[6.6342,51.901],[6.684,51.9176],[6.6953,51.9159],[6.6977,51.9099],[6.722,51.8961],[6.7325,51.8987],[6.7371,51.9047],[6.77,51.9162],[6.7889,51.9297],[6.7989,51.9587],[6.8285,51.9641],[6.8304,51.9862],[6.8266,51.9935],[6.8078,51.995],[6.8114,51.9981],[6.753,52.0284],[6.7141,52.0401],[6.6879,52.0399],[6.6868,52.0555],[6.6947,52.0698],[6.7355,52.0746],[6.7476,52.0819],[6.7511,52.0855],[6.7445,52.0931],[6.7553,52.0952],[6.7606,52.1188],[6.8555,52.1205],[6.8735,52.1303],[6.8805,52.156],[6.9057,52.1699],[6.9081,52.176],[6.9512,52.1811],[6.9853,52.2253],[7.0035,52.2286],[7.0264,52.2257],[7.0613,52.2347],[7.0658,52.2412],[7.0424,52.2561],[7.0286,52.2736],[7.0265,52.292],[7.0387,52.3124],[7.0474,52.3152],[7.0562,52.338],[7.0723,52.3519],[7.0722,52.3736],[7.0587,52.3994],[7.0361,52.4027],[7.022,52.423],[7.0108,52.4291],[6.9919,52.4673],[6.9876,52.4698],[6.9775,52.4657],[6.9618,52.4436],[6.9417,52.4354],[6.8618,52.4514],[6.8525,52.4499],[6.8543,52.4597],[6.7746,52.4596],[6.7527,52.4641],[6.6975,52.4863],[6.7053,52.521],[6.6809,52.5533],[6.7163,52.5485],[6.726,52.5633],[6.7523,52.559],[6.7667,52.5616],[6.7188,52.5886],[6.7273,52.6149],[6.71,52.6275],[6.7526,52.6481],[6.7679,52.6469],[6.7897,52.6528],[6.8185,52.6477],[6.8377,52.652],[6.8512,52.6486],[6.8731,52.6533],[6.9137,52.6468],[6.9193,52.6398],[6.9536,52.639],[6.976,52.6463],[7.0396,52.6327],[7.0557,52.6434],[7.0716,52.8104],[7.0927,52.8382],[7.0873,52.8499],[7.1815,52.9416],[7.2096,53.0005],[7.2174,53.007],[7.1992,53.0814],[7.2028,53.1134],[7.1829,53.1218],[7.1789,53.1383],[7.1896,53.148],[7.1909,53.1618],[7.2037,53.1766],[7.2275,53.1803],[7.208,53.1885],[7.2176,53.1978],[7.217,53.2148],[7.1876,53.3322],[7.1112,53.3318],[7.0617,53.324],[7.0059,53.3265],[6.9954,53.3318],[6.9937,53.3488],[6.952,53.394],[6.932,53.4385],[6.9159,53.4574],[6.8909,53.4651],[6.8576,53.4687],[6.8201,53.4937],[6.6371,53.5764],[6.6126,53.5643],[6.4286,53.566],[6.3221,53.5265],[6.1861,53.514],[6.126,53.5233],[6.1105,53.4965],[6.0049,53.4926],[5.9596,53.4838],[5.839,53.4753],[5.7034,53.4713],[5.6132,53.4939],[5.5529,53.4716],[5.3571,53.4313],[5.1767,53.4086],[5.1618,53.3861],[5.1018,53.368],[5.0871,53.3231],[5.0271,53.3139],[4.8406,53.2323],[4.8184,53.2143],[4.8188,53.1828],[4.7155,53.0879],[4.6864,53.0473],[4.6871,53.0024],[4.613,52.9795],[4.6133,52.961],[4.6462,52.9411],[4.6295,52.8897],[4.6938,52.8834],[4.6297,52.7449],[4.5768,52.5138],[4.5547,52.4781],[4.5369,52.4766],[4.5175,52.4646],[4.5266,52.4517],[4.5433,52.4491],[4.54,52.4279],[4.4706,52.3224],[4.391,52.2252],[4.31,52.1503],[4.2569,52.1136],[4.2431,52.1106],[4.2387,52.1],[4.1102,52.0044],[4.0328,52.0036],[3.9531,51.9891],[3.9407,51.9216],[3.9726,51.911],[3.9531,51.85],[3.8604,51.8284],[3.6854,51.7336],[3.5709,51.6047],[3.4859,51.5736],[3.4526,51.6164],[3.3873,51.5925],[3.3079,51.4334],[3.3526,51.3786],[3.375,51.3589],[3.3741,51.3485],[3.3835,51.3412],[3.3853,51.3341],[3.3584,51.315],[3.3781,51.3027],[3.366,51.2982],[3.3808,51.287],[3.3757,51.2772],[3.388,51.2732],[3.4074,51.257],[3.4168,51.26],[3.4275,51.2447],[3.4483,51.2415],[3.5276,51.246],[3.5154,51.2872],[3.5291,51.2887],[3.5381,51.2837],[3.5434,51.2912],[3.555,51.2896],[3.5626,51.2959],[3.5818,51.2869],[3.5879,51.293],[3.5811,51.2983],[3.59,51.306],[3.6212,51.2928],[3.6408,51.2881],[3.6581,51.2902],[3.6779,51.2805],[3.6899,51.2806],[3.6937,51.2761],[3.7524,51.2703],[3.7625,51.2618],[3.7693,51.2598],[3.7738,51.264],[3.7955,51.2561],[3.7885,51.2264],[3.7896,51.2159],[3.7993,51.2109],[3.806,51.2134],[3.8251,51.2089],[3.8364,51.2138],[3.8596,51.2108],[3.8885,51.223],[3.8902,51.214],[3.8776,51.208],[3.8863,51.2002],[3.9186,51.2078],[3.916,51.2146],[3.9294,51.2203],[3.936,51.2119],[3.9586,51.2158],[3.9643,51.224],[3.9789,51.2254],[3.9862,51.2342],[4.0148,51.2451],[4.0245,51.2415],[4.0365,51.2457],[4.0406,51.2413],[4.0618,51.2446],[4.1661,51.2929],[4.242,51.354],[4.2267,51.3598],[4.2176,51.3739],[4.3345,51.3776],[4.3414,51.3576],[4.3845,51.3544],[4.4219,51.3652],[4.4314,51.3639],[4.4251,51.3713],[4.4317,51.375],[4.3916,51.4082],[4.3837,51.4211],[4.3952,51.4269],[4.3926,51.4328],[4.3972,51.4316],[4.3988,51.4352],[4.392,51.4464],[4.3793,51.4468],[4.3827,51.4502],[4.4426,51.4687],[4.4647,51.471],[4.4765,51.4783],[4.5382,51.4824],[4.5482,51.4733],[4.5299,51.4495],[4.5354,51.423],[4.5747,51.4328],[4.6413,51.422],[4.6517,51.4269],[4.6697,51.4264],[4.6666,51.4444],[4.6931,51.4517],[4.7032,51.467],[4.7169,51.4689],[4.7292,51.4839],[4.7466,51.4895],[4.7527,51.4998],[4.7738,51.5051],[4.7831,51.4996],[4.8018,51.4983],[4.8166,51.4941],[4.8211,51.4831],[4.8419,51.4807],[4.8361,51.4612],[4.844,51.4591],[4.8385,51.456],[4.8352,51.4587],[4.8234,51.4486],[4.8282,51.4222],[4.8415,51.4224],[4.8365,51.4173],[4.8262,51.4231],[4.7809,51.4324],[4.7666,51.4305],[4.7712,51.4149],[4.7893,51.409],[4.8393,51.4146],[4.8599,51.4133],[4.8674,51.4091],[4.8829,51.4165],[4.8971,51.4117],[4.9,51.4147],[4.9102,51.4023],[4.9243,51.3978],[4.9138,51.3951],[4.921,51.3937],[5.0047,51.444],[5.0108,51.4723],[5.0332,51.4872],[5.0402,51.4865],[5.0379,51.4793],[5.0458,51.4711],[5.0791,51.4715],[5.1046,51.4313],[5.0712,51.3935],[5.1317,51.347],[5.1344,51.3155],[5.1626,51.3103],[5.2003,51.3227],[5.2422,51.3052],[5.226,51.2683],[5.2379,51.2614],[5.2631,51.2668],[5.2962,51.2615],[5.3365,51.2631],[5.3461,51.2758],[5.4174,51.2623],[5.4418,51.2821],[5.4648,51.2846],[5.483,51.3002],[5.5158,51.2952],[5.5287,51.2818],[5.5564,51.2664],[5.5605,51.2223],[5.6527,51.1977],[5.6497,51.1936],[5.658,51.1847],[5.6894,51.1854],[5.7093,51.1804],[5.7197,51.1847],[5.7397,51.1847],[5.7456,51.1895],[5.7672,51.1837],[5.7767,51.1785],[5.773,51.1734],[5.7797,51.1718],[5.7696,51.1691],[5.7702,51.1642],[5.7794,51.1633],[5.7776,51.1513],[5.8049,51.1629],[5.8151,51.1588],[5.8162,51.1634],[5.8273,51.1664],[5.8386,51.1571],[5.8364,51.1537],[5.8558,51.1446],[5.8458,51.1408],[5.8414,51.1315],[5.8249,51.1293],[5.8085,51.1158],[5.8109,51.1089],[5.8289,51.107],[5.8333,51.0991],[5.8241,51.0924],[5.8083,51.0963],[5.796,51.0915],[5.8049,51.0796],[5.7966,51.0718],[5.8003,51.0612],[5.7932,51.0585],[5.7736,51.0624],[5.7708,51.0492],[5.7584,51.035],[5.7764,51.0233],[5.7663,51.0106],[5.7676,50.9997],[5.7198,50.9615],[5.7312,50.9549],[5.7505,50.9607],[5.7588,50.9517],[5.7466,50.9473],[5.7436,50.9384],[5.7281,50.9256],[5.7228,50.9092],[5.6995,50.9108],[5.6957,50.8977],[5.6794,50.8805],[5.6696,50.8818],[5.6442,50.8713],[5.6495,50.8683],[5.6417,50.8642],[5.6392,50.8463],[5.6514,50.832],[5.6489,50.8267],[5.6562,50.8243],[5.654,50.8201],[5.6939,50.8115],[5.6987,50.7796],[5.6822,50.76],[5.6885,50.7557],[5.7156,50.7599],[5.7203,50.7647],[5.7304,50.7574],[5.7392,50.7571],[5.7449,50.7688],[5.7736,50.7832],[5.7845,50.7672],[5.7932,50.7702],[5.8077,50.756],[5.8308,50.7586],[5.845,50.7654],[5.8489,50.7534],[5.8631,50.7634],[5.8865,50.7702],[5.8897,50.7563],[5.9016,50.7514],[5.9131,50.7558],[5.9151,50.7504],[5.9215,50.7514],[5.9311,50.7569],[5.9607,50.7625],[5.9832,50.7528],[6.021,50.7543],[6.0184,50.7634],[6.0276,50.7742],[5.9799,50.7952],[5.9757,50.8024],[5.9855,50.8106],[6.0037,50.8015],[6.025,50.8141],[6.0253,50.8278],[6.0163,50.8339],[6.0189,50.8463],[6.0551,50.8573],[6.0567,50.8511],[6.0742,50.8465],[6.0773,50.8608],[6.0881,50.8724],[6.0752,50.893],[6.0813,50.9091],[6.0941,50.9207],[6.054,50.9222],[6.0509,50.9299],[6.0456,50.9281],[6.0182,50.9347],[6.0169,50.9526],[6.0052,50.9568],[6.0152,50.9624],[6.0265,50.9833],[5.9814,50.9832],[5.9676,50.9794],[5.9552,50.9884],[5.8971,50.9749],[5.8926,50.9803],[5.9037,50.9872],[5.9055,51.0022],[5.8955,51.0045],[5.8957,51.011],[5.8788,51.018],[5.8781,51.0374],[5.8663,51.0511],[5.892,51.0531],[5.9132,51.0669],[5.9381,51.0351],[5.9578,51.0347],[5.9578,51.041],[5.9692,51.0468],[5.97,51.0607],[5.9978,51.0842],[6.0176,51.0946],[6.0367,51.0966],[6.0603,51.1159],[6.0759,51.1192],[6.0809,51.126],[6.087,51.1246],[6.092,51.135],[6.1164,51.1392],[6.1258,51.1451],[6.1633,51.1487],[6.1628,51.1527],[6.1754,51.1585],[6.1388,51.1733],[6.1807,51.1864],[6.1652,51.1944],[6.1224,51.1813],[6.1001,51.1699],[6.0822,51.1716],[6.0731,51.1828],[6.068,51.2206],[6.086,51.2227],[6.0727,51.2426],[6.1245,51.2747],[6.129,51.2857],[6.1538,51.3074],[6.1686,51.333],[6.1942,51.3349],[6.1899,51.3395],[6.2264,51.3603],[6.2144,51.3896],[6.2267,51.4003],[6.2053,51.3995],[6.2236,51.475],[6.2128,51.4913],[6.212,51.5134],[6.1999,51.5274],[6.1769,51.5386],[6.157,51.5666],[6.1306,51.5811],[6.1215,51.5927],[6.0914,51.6058],[6.0939,51.6222],[6.1,51.6241],[6.1181,51.656],[6.0323,51.6741],[6.0261,51.7087],[6.0449,51.7169],[6.0354,51.7178],[6.0295,51.7255],[5.9942,51.7383],[5.9552,51.7381]]];

function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
export const inNetherlands = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && NL_OUTLINE.some((ring) => inRing(ring, lon, lat));
export const isDutchPlace = (place) => !!place && inNetherlands(place.lat, place.lon) && place.sideMetres >= 100 && place.sideMetres <= 1000;
export const photoKey = (place) => `${place.lat},${place.lon},${place.sideMetres}`;
// True when the ground of this world should carry the photo: a Dutch place that was not switched off.
export const photoWanted = (world) => isDutchPlace(world?.place) && world.aerialPhoto !== false;
export const photoCredit = (world) => (photoWanted(world) ? AERIAL_CREDIT : null);

// ---- white "no photo" pixels along the border ----
// The service fills what it has no photo of with pure white. A tile wholly outside is all white; a tile on the edge of the pictures is part
// photo, part white, with a sharp line between. Only tiles near or beyond the border are cleaned, so a white roof inland is never touched.
export function tileNearBorder(z, x, y) {
  const n = 2 ** z, lon = (col) => (col / n) * 360 - 180, lat = (row) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  const north = lat(y), dLat = BORDER_MARGIN_METRES / 111320, dLon = dLat / Math.cos((north * Math.PI) / 180);
  const lats = [north + dLat, lat(y + 0.5), lat(y + 1) - dLat], lons = [lon(x) - dLon, lon(x + 0.5), lon(x + 1) + dLon];
  return lats.some((a) => lons.some((o) => !inNetherlands(a, o)));
}

const WHITE = 250, EXACT_SHARE = 0.8, LEAST_PIXELS = 64, FRINGE = 2, PALE = 225;
// data: the RGBA bytes of one tile, `size` pixels each way. Each patch of white that reaches the tile's edge, is large enough and is mostly
// pure white becomes see-through, with the pale pixels JPEG leaves along its line. Returns how many pixels were made see-through.
export function clearNoData(data, size = 256) {
  const low = (i) => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const seen = new Uint8Array(size * size), around = (i) => [i % size ? i - 1 : -1, i % size < size - 1 ? i + 1 : -1, i - size, i + size < size * size ? i + size : -1];
  let cleared = 0, line = [];
  for (let start = 0; start < size * size; start++) {
    const x = start % size, y = (start - x) / size;
    if ((x && y && x < size - 1 && y < size - 1) || seen[start] || low(start) < WHITE) continue;
    const patch = [start]; seen[start] = 1;
    let exact = 0;
    for (let k = 0; k < patch.length; k++) {
      if (low(patch[k]) === 255) exact++;
      for (const j of around(patch[k])) if (j >= 0 && !seen[j] && low(j) >= WHITE) { seen[j] = 1; patch.push(j); }
    }
    if (patch.length < LEAST_PIXELS || exact < patch.length * EXACT_SHARE) continue;
    for (const i of patch) { data[i * 4 + 3] = 0; line.push(i); }
    cleared += patch.length;
  }
  for (let step = 0; step < FRINGE; step++) {
    const next = [];
    for (const i of line) for (const j of around(i)) if (j >= 0 && data[j * 4 + 3] && low(j) >= PALE) { data[j * 4 + 3] = 0; next.push(j); cleared++; }
    line = next;
  }
  return cleared;
}

// Web Mercator (EPSG:3857) tile coordinates as fractions: x grows east, y grows south.
export function tileAt(lat, lon, z) {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n };
}

// The loaded map ground is a square of `width` metres round the scene origin, placed with the same projection as the buildings and roads.
function frameOf(place) {
  const box = areaBounds({ lat: place.lat, lon: place.lon, sideMetres: place.sideMetres });
  const c = bboxCentre(box);
  return { proj: makeProjection(c.lat, c.lon), half: bboxSizeMetres(box).width / 2 };
}

// The tiles that cover the ground square: the finest zoom that needs at most `maxTiles`. Throws a plain Error for a place outside the
// Netherlands. Returns { key, zoom, x0, y0, cols, rows, tiles: [{ col, row, request }] }; a request is { hostKey, path, maxBytes }.
export function planAerial(place, { maxTiles = MAX_AERIAL_TILES } = {}) {
  if (!isDutchPlace(place)) throw new Error('The aerial photo works only for places in the Netherlands for now.');
  if (!Number.isInteger(maxTiles) || maxTiles < 1 || maxTiles > MAX_AERIAL_TILES) throw new Error(`maxTiles must be an integer 1..${MAX_AERIAL_TILES}`);
  const { proj, half } = frameOf(place);
  const nw = proj.toLatLon(-half, half), se = proj.toLatLon(half, -half);
  for (let zoom = MAX_AERIAL_ZOOM; zoom >= 10; zoom--) {
    const a = tileAt(nw.lat, nw.lon, zoom), b = tileAt(se.lat, se.lon, zoom);
    const x0 = Math.floor(a.x), y0 = Math.floor(a.y), cols = Math.floor(b.x) - x0 + 1, rows = Math.floor(b.y) - y0 + 1;
    if (cols * rows > maxTiles) continue;
    const tiles = [];
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      tiles.push({ col, row, request: Object.freeze({ hostKey: 'aerial_pdok', path: `/hwh/luchtfotorgb/wmts/v1_0/${AERIAL_LAYER}/EPSG:3857/${zoom}/${x0 + col}/${y0 + row}.jpeg`, maxBytes: MAX_AERIAL_TILE_BYTES }) });
    }
    return { key: photoKey(place), zoom, x0, y0, cols, rows, tiles };
  }
  throw new Error('This area is too large for the aerial photo.');
}

// Where each ground point (scene x east, z south, in metres) lies on the stitched picture: [u, v] with v = 1 at the top, as three.js wants it.
export function photoUV(place, plan) {
  const { proj } = frameOf(place);
  return (x, z) => {
    const ll = proj.toLatLon(x, -z), t = tileAt(ll.lat, ll.lon, plan.zoom);
    return [(t.x - plan.x0) / plan.cols, 1 - (t.y - plan.y0) / plan.rows];
  };
}

// The pictures of this visit, by place. At most two are kept (a picture is up to 2048 x 2048 pixels).
const held = new Map();
export function keepPhoto(key, photo) {
  held.delete(key); held.set(key, photo);
  while (held.size > 2) held.delete(held.keys().next().value);
}
export const heldPhoto = (key) => held.get(key) ?? null;
// True when the photo is really in this world now: wanted, downloaded, and there is loaded ground height for it to lie on.
export const photoShown = (world) => photoWanted(world) && !!heldPhoto(photoKey(world.place))
  && !!world.layers?.ground?.items?.some((x) => x.kind === TERRAIN_KIND && (x.label ?? world.layers.ground.label) === 'map_data');
