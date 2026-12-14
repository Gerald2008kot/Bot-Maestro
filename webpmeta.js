// Créditos de un sticker (lo que WhatsApp muestra al abrir el sticker: nombre del pack y autor).
// Se guardan en un trozo "EXIF" del archivo WebP. Aquí se leen y se reescriben SIN recodificar la imagen,
// así un sticker (fijo o animado) conserva su calidad y su animación. Sin paquetes externos.
import crypto from 'crypto';

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

// Divide el archivo WebP en sus trozos (chunks)
function trozos(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('El archivo no es un WebP');
  }
  const lista = [];
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const fin = pos + 8 + size;
    if (fin > buf.length) throw new Error('WebP dañado');
    lista.push({ id, datos: buf.subarray(pos + 8, fin) });
    pos = fin + (size % 2);
  }
  return lista;
}

const trozo = (id, datos) => Buffer.concat([Buffer.from(id, 'ascii'), u32(datos.length), datos, datos.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);

// Tamaño del lienzo de un WebP sin cabecera VP8X (solo imagen fija)
function medidas(trozosLista) {
  const vp8 = trozosLista.find(t => t.id === 'VP8 ');
  if (vp8 && vp8.datos.length >= 10 && vp8.datos[3] === 0x9d && vp8.datos[4] === 0x01 && vp8.datos[5] === 0x2a) {
    return { ancho: vp8.datos.readUInt16LE(6) & 0x3fff, alto: vp8.datos.readUInt16LE(8) & 0x3fff, alfa: trozosLista.some(t => t.id === 'ALPH') };
  }
  const vp8l = trozosLista.find(t => t.id === 'VP8L');
  if (vp8l && vp8l.datos.length >= 5 && vp8l.datos[0] === 0x2f) {
    const b = vp8l.datos.readUInt32LE(1);
    return { ancho: (b & 0x3fff) + 1, alto: ((b >>> 14) & 0x3fff) + 1, alfa: ((b >>> 28) & 1) === 1 };
  }
  throw new Error('No pude leer el tamaño del WebP');
}

const CABECERA_EXIF = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);

// Todo el JSON de metadatos de un sticker (o null): nombre del pack, autor, emojis y lo demás que traiga
export function leerExif(webp) {
  try {
    const ex = trozos(webp).find(t => t.id === 'EXIF');
    if (!ex) return null;
    const txt = ex.datos.subarray(CABECERA_EXIF.length).toString('utf8');
    const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
    return j && typeof j === 'object' ? j : null;
  } catch { return null; }
}

// Lee los créditos de un sticker: { pack, author, emojis, id, claves } o null si no tiene
export function leerCreditos(webp) {
  const j = leerExif(webp);
  if (!j) return null;
  return {
    pack: j['sticker-pack-name'] ?? '', author: j['sticker-pack-publisher'] ?? '',
    emojis: Array.isArray(j.emojis) ? j.emojis : [], id: j['sticker-pack-id'] ?? '', claves: Object.keys(j),
  };
}

// Devuelve el mismo sticker con otro nombre de pack y autor, sin tocar la imagen.
//  · limpio (por defecto): los metadatos quedan SOLO con nombre, autor y emojis (se borra cualquier otro texto, como un
//    nombre extra que haya puesto la librería).
//  · limpio: false: conserva las demás claves que ya traiga el sticker (para los stickers con sonido).
export function ponerCreditos(webp, { pack = '', author = '', emojis, limpio = true } = {}) {
  const lista = trozos(webp);
  const previo = leerExif(webp);
  const json = Buffer.from(JSON.stringify({
    ...(limpio ? {} : previo),
    'sticker-pack-id': (!limpio && previo?.['sticker-pack-id']) || crypto.randomBytes(16).toString('hex'),
    'sticker-pack-name': String(pack),
    'sticker-pack-publisher': String(author),
    emojis: emojis ?? (Array.isArray(previo?.emojis) ? previo.emojis : []),
  }), 'utf8');
  const cab = Buffer.from(CABECERA_EXIF);
  cab.writeUInt32LE(json.length, 14);
  const exif = Buffer.concat([cab, json]);

  let resto = lista.filter(t => t.id !== 'EXIF');
  let vp8x = resto.find(t => t.id === 'VP8X');
  if (vp8x) {
    const datos = Buffer.from(vp8x.datos);
    datos[0] |= 0x08; // marca "tiene EXIF"
    resto = resto.map(t => (t === vp8x ? { id: 'VP8X', datos } : t));
  } else {
    const { ancho, alto, alfa } = medidas(resto);
    const datos = Buffer.alloc(10);
    datos[0] = 0x08 | (alfa ? 0x10 : 0);
    datos.writeUIntLE(ancho - 1, 4, 3);
    datos.writeUIntLE(alto - 1, 7, 3);
    resto = [{ id: 'VP8X', datos }, ...resto];
  }
  const cuerpo = Buffer.concat([...resto, { id: 'EXIF', datos: exif }].map(t => trozo(t.id, t.datos)));
  return Buffer.concat([Buffer.from('RIFF'), u32(4 + cuerpo.length), Buffer.from('WEBP'), cuerpo]);
}
