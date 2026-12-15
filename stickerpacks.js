// Packs de stickers: los datos y los archivos viven en la plataforma (Cloudflare) y se buscan en la página /stickers.html.
// Todo entra por un único comando: !spack <subcomando> (atajos: !cspack, !addspack, !downspack, !spacks, !mispacks...).
import crypto from 'crypto';
import sharp from 'sharp';
import { caja, ok, aviso, sub, dato, mono } from './estilo.js';
import { crearSticker, esAnimado, armarPack } from './stickers.js';
import { leerCreditos, ponerCreditos } from './webpmeta.js';

export const COMANDOS = new Set(['!spack']);
export const config = { pausaMs: 700 };   // pausa entre stickers cuando el pack se envía por separado
const MAX_STICKERS = 30;                  // límite de WhatsApp por pack
const MAX_PACKS = 5;                      // packs por persona (el dueño del bot no tiene límite)
const MAX_SEG = 6;                        // duración máxima de un video para sticker
const POR_PAGINA = 10;
const ESPERA_DESCARGA_MS = 30e3;

let svc = null; // { almacen } lo inyecta maestro.js
export const init = s => { svc = s; };
const al = () => {
  if (!svc?.almacen) throw new Error('El almacenamiento de stickers no está configurado.');
  return svc.almacen;
};

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const pausa = ms => new Promise(r => setTimeout(r, ms));
const limpiarNombre = s => String(s || '').replace(/\s+/g, ' ').trim();
const NOMBRE_OK = /^[\p{L}\p{N}][\p{L}\p{N} _.\-]{1,28}[\p{L}\p{N}]$/u; // de 3 a 30 caracteres
const webUrl = () => (process.env.STICKERS_WEB_URL || '').trim();

const SUB = {
  create: 'create', crear: 'create', add: 'add', agregar: 'add', download: 'download', descargar: 'download', down: 'download',
  list: 'list', lista: 'list', mine: 'mine', mios: 'mine', info: 'info', search: 'bsearch', buscar: 'bsearch', bsearch: 'bsearch',
  bdownload: 'bdownload', check: 'check',
  remove: 'remove', rm: 'remove', quitar: 'remove', delete: 'delete', del: 'delete', eliminar: 'delete',
  rename: 'rename', renombrar: 'rename', public: 'public', publico: 'public', help: 'help', ayuda: 'help',
};

// "texto p2" -> { q: 'texto', p: 2 } · "2" o "p2" -> { q: '', p: 2 }
function textoYPagina(txt) {
  const t = String(txt || '').trim();
  const solo = t.match(/^p?(\d+)$/i);
  if (solo) return { q: '', p: Number(solo[1]) };
  const m = t.match(/^(.*\S)\s+p(\d+)$/i);
  return m ? { q: m[1], p: Number(m[2]) } : { q: t, p: 1 };
}

// ---- Envío como PACK de WhatsApp (con el botón para agregarlo completo a tus stickers) ----
// Depende de la versión de Baileys: si no lo soporta (o falla), los stickers se envían por separado.
let soportePack = null;
export const _reiniciarSoporte = () => { soportePack = null; };
export async function baileysSoportaPack() {
  if (process.env.PACK_NATIVO === '0') return false;
  if (process.env.PACK_NATIVO === '1') return true; // forzar el intento
  if (soportePack !== null) return soportePack;
  try {
    const b = await import('@whiskeysockets/baileys');
    const gen = b.generateWAMessageContent ?? b.default?.generateWAMessageContent;
    const nombres = Object.keys(b).concat(Object.keys(b.default || {}));
    soportePack = (typeof gen === 'function' && /stickerPack/.test(Function.prototype.toString.call(gen))) || nombres.some(n => /stickerPack/i.test(n));
  } catch { soportePack = false; }
  return soportePack;
}

const emojisDe = buf => {
  const e = (leerCreditos(buf)?.emojis || []).filter(x => typeof x === 'string' && x).slice(0, 3);
  return e.length ? e : ['🙂'];
};
// Imagen de la carátula del pack: el primer sticker en PNG (los animados se quedan en su primer cuadro)
async function caratula(buf) {
  try { return await sharp(buf).resize(252, 252, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(); }
  catch { return buf; }
}

// Devuelve 'pack' si se envió como pack de WhatsApp, o 'separados' si hubo que mandar los stickers uno por uno
async function enviarPack(sock, chat, m, p, items) {
  if (await baileysSoportaPack()) {
    try {
      const stickers = [];
      for (const it of items) { const buf = await al().bajarSticker(it.id); stickers.push({ buf, emojis: emojisDe(buf) }); }
      const base = {
        name: p.nombre, publisher: p.dueno_nombre || 'Stickers', description: `Pack de ${items.length} sticker${items.length === 1 ? '' : 's'}`,
        cover: await caratula(stickers[0].buf),
      };
      // Se prueban las formas con que las versiones de Baileys nombran el contenido de cada sticker
      for (const forma of [x => ({ data: x.buf, emojis: x.emojis }), x => ({ sticker: x.buf, emojis: x.emojis })]) {
        try { await sock.sendMessage(chat, { stickerPack: { ...base, stickers: stickers.map(forma) } }, { quoted: m }); return 'pack'; }
        catch (e) { console.warn('[packs] no se pudo enviar como pack:', e?.message); }
      }
    } catch (e) { console.warn('[packs] no se pudo preparar el pack:', e?.message); }
  }
  for (const it of items) {
    await sock.sendMessage(chat, { sticker: await al().bajarSticker(it.id) });
    await pausa(config.pausaMs);
  }
  return 'separados';
}

// ---- Listas numeradas de !bspack: !dlbspack <número> descarga el de ESA lista (no el número del bot entero) ----
const listas = new Map(); // clave -> { ids: [ids de packs en el orden mostrado], t }
const LISTA_MS = 60 * 60e3;
function guardarLista(claves, ids) {
  const t = Date.now();
  for (const k of claves.filter(Boolean)) listas.set(k, { ids, t });
  for (const [k, v] of listas) { if (t - v.t > LISTA_MS || listas.size > 400) listas.delete(k); else break; }
}
function buscarLista(claves) {
  for (const k of claves.filter(Boolean)) { const v = listas.get(k); if (v && Date.now() - v.t < LISTA_MS) return v; }
  return null;
}

const enEspera = new Map(); // quién descargó un pack hace poco
function esperar(clave, ms) {
  const falta = ms - (Date.now() - (enEspera.get(clave) || 0));
  if (falta > 0) return Math.ceil(falta / 1000);
  enEspera.set(clave, Date.now());
  return 0;
}

// Última palabra si es on/off, un número o "confirm"; devuelve el nombre sin ella
function sacarFinal(texto, regex) {
  const m = String(texto || '').trim().match(new RegExp(`^(.*?)\\s+(${regex})$`, 'i'));
  return m ? { nombre: m[1].trim(), final: m[2].toLowerCase() } : { nombre: String(texto || '').trim(), final: null };
}

const filaPack = p => [`✧ ${p.nombre}${p.bloqueado ? ' (bloqueado)' : p.publico ? '' : ' (privado)'}`, sub(`${p.cantidad} sticker(s) · por ${p.dueno_nombre || 'alguien'} · ${p.descargas} descarga(s)`)];
const pie = extra => [extra, webUrl() && `Búscalos en ${webUrl()}`].filter(Boolean).join(' · ');

// Los errores de la plataforma que son del usuario ("ya existe ese nombre", "máximo 5 packs"...) se muestran tal cual
const esAviso = e => (e?.status >= 400 && e.status < 500 && e.status !== 401) || e?.red;

// ctx: { cmd, partes, msg, m, sock, chat, ids, nombre, esDueno, responder, adjunto, bajar, menu, botNombre, botDueno }
export async function manejar(ctx) {
  try { return await comando(ctx); }
  catch (e) {
    if (esAviso(e)) { await ctx.responder(aviso(e.message)); return true; }
    throw e;
  }
}

async function comando(ctx) {
  const { partes, msg, m, sock, chat, ids, nombre, esDueno, responder, adjunto, bajar, menu, botNombre, botDueno } = ctx;
  if (!COMANDOS.has(ctx.cmd)) return false;

  const s = SUB[norm(partes[1])];
  const resto = partes.slice(2).join(' ');
  if (!partes[1] || s === 'help' || !s) { await responder(menu()); return true; }

  const stanza = msg?.extendedTextMessage?.contextInfo?.stanzaId || null; // mensaje al que se responde
  const puedeGestionar = p => !!p.es_creador; // solo quien creó el pack (los admins lo moderan desde la web)

  // Busca un pack por nombre (exacto o, si hay una sola coincidencia, parcial)
  async function elegirPack(texto) {
    if (!norm(texto)) return { error: aviso('Escribe el nombre del pack. Mira !spacks o !mispacks.') };
    const r = await al().elegir(texto, ids);
    if (r.pack) return { p: r.pack };
    if (r.privado) return { error: aviso('Ese pack es privado.') };
    const lista = r.parecidos || [];
    if (!lista.length) return { error: aviso('No encontré ese pack. Mira !spacks o búscalo con !bspack <palabras>.') };
    if (lista.length > 1) return { error: caja('Varios packs coinciden', lista.slice(0, 6).flatMap(filaPack), 'Escribe el nombre completo') };
    return { p: lista[0] };
  }
  const listado = async (titulo, modo, p, vacio) => {
    const pag = Math.max(1, p);
    const { packs, total, por_pagina } = await al().listar(modo, ids, pag);
    if (!total) return aviso(vacio);
    if (!packs.length) return aviso('Esa página no existe.');
    return caja(titulo, packs.flatMap(filaPack), pie(`Página ${pag} de ${Math.ceil(total / por_pagina)} · ${total} pack(s)`));
  };

  // Entrega un pack: como pack de WhatsApp si se puede, o los stickers por separado
  const entregarPack = async p => {
    if (!p.cantidad) { await responder(aviso('Ese pack todavía no tiene stickers.')); return; }
    const falta = esperar(`pack|${ids[0] || chat}`, ESPERA_DESCARGA_MS);
    if (falta) { await responder(aviso(`Espera ${falta} s para descargar otro pack.`)); return; }
    const { items } = await al().items(p.id, ids);
    await responder(caja(`Pack: ${p.nombre}`, [dato('stickers', items.length), dato('creado por', p.dueno_nombre || 'alguien'), '', sub('Enviando el pack...')]));
    const como = await enviarPack(sock, chat, m, p, items);
    if (como === 'separados') await responder(sub('No pude enviarlo como pack de WhatsApp, así que te mandé los stickers por separado.'));
    al().descarga(p.id).catch(() => {});
  };

  // ---- !cspack <nombre> ----
  if (s === 'create') {
    const nom = limpiarNombre(resto);
    if (!NOMBRE_OK.test(nom)) { await responder(aviso('Uso: !cspack <nombre>\nEl nombre lleva de 3 a 30 letras, números, espacios, guion o punto.')); return true; }
    const { pack } = await al().crear(nom, ids, nombre);
    await responder(caja('Pack creado', [
      `✧ ${pack.nombre}`, sub('Empieza privado. Para que salga en la página de stickers usa !pubspack <nombre> on'), '',
      '✧ Agrega stickers: responde a un sticker, imagen o video con', sub(`!addspack ${pack.nombre}`),
    ], pie(`Máximo ${MAX_STICKERS} stickers`)));
    return true;
  }

  // ---- !addspack <nombre> (respondiendo a un sticker, imagen o video corto) ----
  if (s === 'add') {
    const r = await elegirPack(resto);
    if (r.error) { await responder(r.error); return true; }
    const p = r.p;
    if (!puedeGestionar(p)) { await responder(aviso('Solo quien creó el pack puede agregarle stickers.')); return true; }
    if (p.cantidad >= MAX_STICKERS) { await responder(aviso(`Ese pack ya tiene ${MAX_STICKERS} stickers, el máximo de WhatsApp.`)); return true; }
    const { media, fuente } = adjunto(msg, m);
    if (!media || !['stickerMessage', 'imageMessage', 'videoMessage'].includes(media.tipo)) {
      await responder(aviso(`Responde a un sticker, imagen o video corto con !addspack ${p.nombre}`)); return true;
    }
    let buf;
    if (media.tipo === 'stickerMessage') {
      buf = await bajar(fuente);
      // Sin excepciones: también un sticker que ya existía sale con los créditos del bot
      try { buf = ponerCreditos(buf, { pack: armarPack({ bot: botNombre, dueno: botDueno, usuario: nombre }).pack, author: '' }); } catch {}
    }
    else {
      const esVideo = media.tipo === 'videoMessage';
      if (esVideo && Number(media.info.seconds) > MAX_SEG) { await responder(aviso(`El video debe durar ${MAX_SEG} s o menos.`)); return true; }
      buf = await crearSticker(await bajar(fuente), { video: esVideo, bot: botNombre, dueno: botDueno, usuario: nombre || 'usuario' });
    }
    const { cantidad } = await al().agregar(p.id, buf, { ids, animado: esAnimado(buf) });
    await responder(ok(`Sticker agregado a «${p.nombre}» (${cantidad}/${MAX_STICKERS})`));
    return true;
  }

  // ---- !downspack <nombre> ----
  if (s === 'download') {
    const r = await elegirPack(resto);
    if (r.error) { await responder(r.error); return true; }
    await entregarPack(r.p);
    return true;
  }

  // ---- !dlbspack <número>: descarga el pack con ese número en la lista de la última búsqueda (!bspack) ----
  if (s === 'bdownload') {
    const n = Number((resto.match(/\d+/) || [])[0]);
    const lista = buscarLista([stanza && `m:${chat}:${stanza}`, `u:${ids[0] || chat}`]);
    if (!lista) { await responder(aviso('No tengo una búsqueda reciente. Escribe primero !bspack <palabras>.')); return true; }
    if (!n || n < 1 || n > lista.ids.length) { await responder(aviso(`Elige un número del 1 al ${lista.ids.length}. Ej.: !dlbspack 1`)); return true; }
    const r = await al().porId(lista.ids[n - 1], ids).catch(e => (e.status === 404 ? { gone: true } : Promise.reject(e)));
    if (r.gone) { await responder(aviso('Ese pack ya no existe. Haz otra búsqueda con !bspack.')); return true; }
    if (r.privado) { await responder(aviso('Ese pack ahora es privado.')); return true; }
    await entregarPack(r.pack);
    return true;
  }

  // ---- !spack check (dueño): ¿puede este bot enviar packs de WhatsApp? ----
  if (s === 'check') {
    if (!esDueno) { await responder(aviso('Este comando es solo para el dueño.')); return true; }
    const si = await baileysSoportaPack();
    await responder(caja('Envío de packs', [
      dato('baileys', si ? '✓ puede enviar packs de WhatsApp' : '✗ no lo soporta: los packs se mandan como stickers sueltos'),
      ...(process.env.PACK_NATIVO === '0' ? [dato('PACK_NATIVO', '0 (desactivado a propósito)')] : []),
      ...(si ? [] : ['', sub('Necesitas un Baileys más reciente (mira INSTALAR.md, sección de packs).')]),
    ]));
    return true;
  }

  // ---- !spacks [p2]: packs públicos ----
  if (s === 'list') {
    const { p } = textoYPagina(resto);
    await responder(await listado('Packs de stickers', 'publicos', p, 'Todavía no hay packs públicos. Crea el primero con !cspack <nombre>'));
    return true;
  }

  // ---- !mispacks ----
  if (s === 'mine') {
    const { p } = textoYPagina(resto);
    await responder(await listado('Tus packs', 'mios', p, 'No tienes packs. Crea uno con !cspack <nombre>'));
    return true;
  }

  // ---- !bspack <palabras> [p2] (también !spbuscar): lista numerada; se descarga con !dlbspack <número> ----
  if (s === 'bsearch') {
    const { q, p } = textoYPagina(resto);
    if (!norm(q)) { await responder(aviso('Uso: !bspack <palabras del nombre>\nDespués descarga uno con !dlbspack <número>')); return true; }
    const { packs: data } = await al().buscar(q, ids);
    if (!data.length) { await responder(aviso('No encontré packs con esas palabras.')); return true; }
    const paginas = Math.ceil(data.length / POR_PAGINA);
    const pag = Math.min(Math.max(1, p), paginas);
    const inicio = (pag - 1) * POR_PAGINA;
    const texto = caja(`Packs: ${q}`,
      data.slice(inicio, inicio + POR_PAGINA).flatMap((x, i) => [`✧ ${mono(inicio + i + 1)} ┊ ${x.nombre}`, sub(`${x.cantidad} sticker(s) · por ${x.dueno_nombre || 'alguien'} · ${x.descargas} descarga(s)`)]),
      pie(`Página ${pag} de ${paginas} · Descarga uno con !dlbspack <número>`));
    const env = await sock.sendMessage(chat, { text: texto }, { quoted: m });
    guardarLista([`u:${ids[0] || chat}`, env?.key?.id && `m:${chat}:${env.key.id}`], data.map(x => x.id));
    return true;
  }

  // ---- !spack info <nombre> ----
  if (s === 'info') {
    const r = await elegirPack(resto);
    if (r.error) { await responder(r.error); return true; }
    const p = r.p;
    await responder(caja(p.nombre, [
      dato('stickers', `${p.cantidad}/${MAX_STICKERS}`), dato('creado por', p.dueno_nombre || 'alguien'),
      dato('descargas', p.descargas), dato('visibilidad', p.bloqueado ? 'bloqueado por un administrador' : p.publico ? 'público' : 'privado'), '',
      '✧ Descárgalo con:', sub(`!downspack ${p.nombre}`),
    ], pie()));
    return true;
  }

  // ---- !rmspack <nombre> <número>: quita un sticker (el número es su posición en el pack) ----
  if (s === 'remove') {
    const { nombre: nom, final } = sacarFinal(resto, '\\d+');
    if (!final) { await responder(aviso('Uso: !rmspack <nombre del pack> <número del sticker>\nEj.: !rmspack Gatos 3')); return true; }
    const r = await elegirPack(nom);
    if (r.error) { await responder(r.error); return true; }
    if (!puedeGestionar(r.p)) { await responder(aviso('Solo quien creó el pack puede quitarle stickers.')); return true; }
    const { cantidad } = await al().quitar(r.p.id, Number(final), ids);
    await responder(ok(`Sticker ${final} quitado de «${r.p.nombre}» (quedan ${cantidad})`));
    return true;
  }

  // ---- !delspack <nombre> confirm ----
  if (s === 'delete') {
    const { nombre: nom, final } = sacarFinal(resto, 'confirm');
    const r = await elegirPack(nom);
    if (r.error) { await responder(r.error); return true; }
    if (!puedeGestionar(r.p)) { await responder(aviso('Solo quien creó el pack puede borrarlo.')); return true; }
    if (!final) { await responder(aviso(`Esto borra «${r.p.nombre}» y sus ${r.p.cantidad} sticker(s). Confirma con: !delspack ${r.p.nombre} confirm`)); return true; }
    await al().borrar(r.p.id, ids);
    await responder(ok(`Pack eliminado: ${r.p.nombre}`));
    return true;
  }

  // ---- !renspack <nombre> | <nuevo nombre> ----
  if (s === 'rename') {
    const [viejo, nuevo] = resto.split('|').map(limpiarNombre);
    if (!viejo || !nuevo) { await responder(aviso('Uso: !renspack <nombre actual> | <nombre nuevo>')); return true; }
    if (!NOMBRE_OK.test(nuevo)) { await responder(aviso('El nombre nuevo lleva de 3 a 30 letras, números, espacios, guion o punto.')); return true; }
    const r = await elegirPack(viejo);
    if (r.error) { await responder(r.error); return true; }
    if (!puedeGestionar(r.p)) { await responder(aviso('Solo quien creó el pack puede renombrarlo.')); return true; }
    await al().renombrar(r.p.id, nuevo, ids);
    await responder(ok(`Pack renombrado: ${r.p.nombre} → ${nuevo}`));
    return true;
  }

  // ---- !pubspack <nombre> on|off ----
  if (s === 'public') {
    const { nombre: nom, final } = sacarFinal(resto, 'on|off');
    if (!final) { await responder(aviso('Uso: !pubspack <nombre> on|off\non = público (sale en la página de stickers), off = privado.')); return true; }
    const r = await elegirPack(nom);
    if (r.error) { await responder(r.error); return true; }
    if (!puedeGestionar(r.p)) { await responder(aviso('Solo quien creó el pack puede cambiar esto.')); return true; }
    await al().publicar(r.p.id, final === 'on', ids);
    await responder(ok(`«${r.p.nombre}» ahora es ${final === 'on' ? 'público' : 'privado'}`));
    return true;
  }

  return false;
}
