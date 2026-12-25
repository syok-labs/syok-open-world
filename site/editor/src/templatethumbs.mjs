// Which catalogue templates have a picture in site/editor/template-thumbs/<id>.webp. Written by scripts/make-template-thumbs.mjs, never by hand:
// the page only asks for a picture it knows is there, so no missing file is ever requested.
export const THUMB_IDS = Object.freeze(['airfield_strip', 'castle_ground', 'city_block', 'city_park', 'concert_stage', 'construction_site', 'empty_field', 'farm', 'festival_grounds', 'forest_camp', 'harbour_dock', 'market_street', 'outdoor_market', 'seaside_town', 'street_scene', 'village', 'village_square', 'warehouse_yard']);
