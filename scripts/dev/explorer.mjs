// Explorer dans la maquette de l'API Art Frames : un catalogue de quelques milliers d'œuvres inventées à partir de `_explorer`
// (mocks/artframes/api.json), filtré et compté comme le dit docs/api.md d'art-frames. Aperçu et tests seulement.
export const DIMS = ['theme', 'genre', 'museum', 'epoch'];
const SIZE = 9000, PAGE = 24;

export function createCatalogue(seed) {
  const epochOf = (year) => {
    const y = Number(/\d{4}/.exec(year)[0]);
    return seed.epoch.find((e) => { const [a, b] = /^(\d*)-(\d*)$/.exec(e.key).slice(1); return y >= Number(a || 0) && y <= Number(b || 9999); }).key;
  };
  const works = Array.from({ length: SIZE }, (_, i) => {
    const t = seed.works[i % seed.works.length], lap = Math.floor(i / seed.works.length);
    // Musée tiré du rang, sans suivre le retour des titres : les filtres se recoupent vraiment.
    const museum = seed.museum[[0, 0, 0, 1, 0, 2, 3][(i + lap) % 7]];
    return {
      work: `${museum.key}:${1000 + i}`, title: lap ? `${t.title} (${lap + 1})` : t.title, artist: t.artist, year: t.year, museum: museum.name,
      tags: { theme: t.themes, genre: t.genres, museum: [museum.key], epoch: [epochOf(t.year)] }, n: i,
    };
  });
  const pass = (w, f, except) => DIMS.every((d) => d === except || !f[d] || w.tags[d].includes(f[d]));
  const tile = (w) => `/api/v1/explorer/thumbs/${w.work.replace(':', '/')}.webp`;
  const values = (d, list) => seed[d].map((v) => {
    const of = list.filter((w) => w.tags[d].includes(v.key));
    return { ...v, count: of.length, first: of[0] };
  }).filter((v) => v.count);
  return {
    find: (work) => works.find((w) => w.work === work),
    byThumb: (path) => works.find((w) => tile(w) === path),
    tile,
    // Filtres d'une adresse, ou null si une valeur n'existe pas (bad-filter).
    filters(params) {
      const f = {};
      for (const d of DIMS) {
        const v = params.get(d);
        if (!v) continue;
        if (!seed[d].some((x) => x.key === v)) return null;
        f[d] = v;
      }
      return f;
    },
    rows() {
      const row = (d) => { const used = new Set(); return values(d, works).map(({ first, ...v }) => {
        const w = works.find((x) => x.tags[d].includes(v.key) && !used.has(x.n)) ?? first;
        used.add(w.n);
        return { ...v, tile_url: tile(w) };
      }); };
      return { themes: row('theme'), genres: row('genre'), museums: row('museum'), epochs: row('epoch') };
    },
    page(f, cursor) {
      const list = works.filter((w) => pass(w, f)), from = Number(cursor || 0);
      return { total: list.length, works: list.slice(from, from + PAGE), next_cursor: from + PAGE < list.length ? String(from + PAGE) : null };
    },
    choices(f) {
      return Object.fromEntries(DIMS.map((d) => {
        const list = works.filter((w) => pass(w, f, d));
        return [d, { total: list.length, values: values(d, list).map(({ first, ...v }) => v) }];
      }));
    },
  };
}
