// Packs de stickers y audios: todo pasa por la API de la plataforma (Cloudflare D1 + KV/R2).
import { llamar, subir, bajarArchivo } from './api.js';

const P = 'stickers/';
const post = (ruta, cuerpo) => llamar('POST', P + ruta, cuerpo);
const falla = async (r, que) => {
  const d = await r.json().catch(() => ({}));
  return Object.assign(new Error(d.error || `${que} (${r.status})`), { status: r.status });
};

export const almacen = {
  elegir: (q, ids) => post('packs/elegir', { q, ids }),
  porId: (id, ids) => post('packs/elegir', { id, ids }),
  listar: (modo, ids, page) => post('packs/listar', { modo, ids, page }),
  buscar: (q, ids) => post('packs/buscar', { q, ids }),
  crear: (nombre, ids, dueno_nombre) => post('packs/crear', { nombre, ids, dueno_nombre }),
  items: (pack_id, ids) => post('packs/items', { pack_id, ids }),
  quitar: (pack_id, pos, ids) => post('packs/quitar', { pack_id, pos, ids }),
  borrar: (pack_id, ids) => post('packs/borrar', { pack_id, ids }),
  renombrar: (pack_id, nombre, ids) => post('packs/renombrar', { pack_id, nombre, ids }),
  publicar: (pack_id, publico, ids) => post('packs/publicar', { pack_id, publico, ids }),
  descarga: pack_id => post('packs/descarga', { pack_id }),
  agregar: (pack, bytes, { ids, animado }) => subir('stickers/agregar', { pack, ids: ids.join(','), animado: animado ? 1 : 0 }, bytes),

  async bajarSticker(id) {
    const r = await bajarArchivo('GET', `stickers/item/${id}`);
    if (!r.ok) throw await falla(r, 'No pude bajar un sticker del pack');
    return Buffer.from(await r.arrayBuffer());
  },

  guardarAudio: (llaves, bytes, { ids, nombre }) =>
    subir('stickers/audio', { keys: llaves.join(','), nombre: nombre || '', ids: (ids || []).join(',') }, bytes),
  tieneAudio: async llaves => (await post('audio/tiene', { keys: llaves })).keys,
  async bajarAudio(llaves) {
    const r = await bajarArchivo('POST', P + 'audio/bajar', { keys: llaves });
    if (r.status === 404) return null;
    if (!r.ok) throw await falla(r, 'No pude bajar el audio');
    return { audio: Buffer.from(await r.arrayBuffer()), llave: r.headers.get('x-llave') };
  },
};
