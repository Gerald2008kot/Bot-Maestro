// Stickers: crear (!sc), con audio nativo (!saudio), convertir en imagen (!sti) o video (!tovideo),
// extraer el audio (!exaudio), ver sus datos (!sinfo) y borrar el sticker con su imagen de origen (!sd).
//  · !sc y !saudio aceptan opciones (centrar por defecto, arriba, abajo, izquierda, derecha, original, redondo, esquinas,
//    rapido, lento, desde N) y también un enlace (TikTok, YouTube, Instagram...). Ver stickeropciones.js.
//  · Al responder a un sticker con !sc o !saudio, se crea uno nuevo con los créditos del bot.

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import * as ws from 'wa-sticker-formatter';
import { createSoundSticker, sendSoundSticker } from 'wa-sound-sticker';

import { ok, aviso, caja, dato, sub } from './estilo.js';
import { num, botEsAdmin, borrarMensaje } from './utiles.js';
import { gifAMp4, imagenAMp4, extraerAudio, infoVideo, recortarImagen, prepararVideo } from './medios.js';
import { ponerCreditos, leerCreditos, leerExif } from './webpmeta.js';
import { leerOpciones } from './stickeropciones.js';
import { bajarVideoParaSticker, ErrorDescarga, enlaceDe } from './descargas.js';

const { Sticker, StickerTypes } = ws.Sticker ? ws : ws.default;

const MAX_SEG = 30;
const MAX_EXTRAER_SEG = 600; // !exaudio: videos de hasta 10 minutos
const MAX_ORIGEN_SEG = 600;  // !sc y !saudio: del video se usa un tramo de MAX_SEG; el original puede durar hasta 10 minutos
const LIMITE_ANIMADO = 700 * 1024; // un sticker animado más grande se vuelve a crear con menos calidad
const ARCHIVO = 'stickers-origen.json';
const MAX_REGISTROS = 500;

let svc = null;
// Datos de marca que salen en los créditos de TODOS los stickers (se cambian en el .env)
let marcaStickers = { titulo: "★彡《 𝐌𝐮𝐜𝐡𝐢𝐤'𝐬 𝐍𝐞𝐭 》彡★", web: 'muchiks.net', credito: 'Muchikic' };
export const init = s => { svc = s; if (s?.marca) marcaStickers = { ...marcaStickers, ...s.marca }; };

const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// Registro de stickers para !sd
let registro = {};
try {
  registro = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
} catch {}

const guardar = () => {
  const claves = Object.keys(registro);

  for (const k of claves.slice(
    0,
    Math.max(0, claves.length - MAX_REGISTROS)
  )) {
    delete registro[k];
  }

  try {
    fs.writeFileSync(ARCHIVO, JSON.stringify(registro));
  } catch {}
};

// Créditos que lleva cada sticker (van en el nombre del pack; el autor queda vacío):
//   ★彡《 𝐌𝐮𝐜𝐡𝐢𝐤'𝐬 𝐍𝐞𝐭 》彡★
//   muchiks.net
//   《  nombre del subbot  》de propietario
//
//   ☆》Usuario: @quien lo creó
//
//   ☆》By  Muchikic
export function armarPack({ bot = 'Bot', dueno = '', usuario = 'usuario' } = {}) {
  const limpio = x =>
    String(x ?? '')
      .replace(/[\r\n\[\]《》|☆✦@]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 30);
  const m = marcaStickers;
  const propietario = limpio(dueno);
  return {
    pack: [
      m.titulo,
      m.web,
      `《  ${limpio(bot) || 'Bot'}  》${propietario ? `de ${propietario}` : ''}`,
      '',
      `☆》Usuario: @${limpio(usuario) || 'usuario'}`,
      '',
      `☆》By  ${m.credito}`,
    ].join('\n'),
    author: '',
  };
}

// Deja en el sticker EXACTAMENTE los créditos del bot (nombre del pack y autor vacío) y borra cualquier otro texto
// que la librería haya agregado (por ejemplo un nombre extra de autor).
function limpiarCreditos(webp, pack) {
  try { return ponerCreditos(webp, { pack: pack.pack, author: '' }); } catch { return webp; }
}

// Crear sticker normal (forma: 'redondo' | 'esquinas' | null). Si un sticker animado queda muy pesado, se vuelve a crear con menos calidad.
export async function crearSticker(
  buffer,
  { video, bot, dueno, usuario, forma } = {}
) {
  const pack = armarPack({ bot, dueno, usuario });
  const tipo = forma === 'redondo' ? (StickerTypes.CIRCLE ?? 'circle')
    : forma === 'esquinas' ? (StickerTypes.ROUNDED ?? 'rounded')
      : StickerTypes.FULL;

  let sticker;
  for (const quality of video ? [40, 30, 20] : [70]) {
    sticker = await new Sticker(buffer, { ...pack, type: tipo, quality }).toBuffer();
    if (sticker.length <= LIMITE_ANIMADO) break;
  }

  return limpiarCreditos(sticker, pack);
}

// Crear el WebP y audio con el formato nativo de WhatsApp
async function crearStickerConAudio(
  videoBuffer,
  audioBuffer,
  { bot, dueno, usuario } = {}
) {
  const dir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), 'muchibot-sound-')
  );

  const videoPath = path.join(dir, 'origen.mp4');
  const audioPath = path.join(dir, 'audio.mp3');

  try {
    await Promise.all([
      fs.promises.writeFile(videoPath, videoBuffer),
      fs.promises.writeFile(audioPath, audioBuffer),
    ]);

    const pack = armarPack({ bot, dueno, usuario });

    const datos = {
      filePath: videoPath,
      audioPath,
      packName: pack.pack,
      emojis: ['🔊'],
      fit: 'contain',
      maxDurationSec: MAX_SEG,
    };

    // Sin nombre de autor: antes se pasaba @muchikic y aparecía como "• muchikic" en la info del sticker
    let sticker;
    try {
      sticker = await createSoundSticker({ ...datos, publisher: '' });
    } catch (e) {
      if (!/publisher/i.test(String(e?.message))) throw e;
      sticker = await createSoundSticker({ ...datos, publisher: ' ' });
    }

    // Los créditos quedan solo con el nombre del pack (sin tocar lo demás que la librería guarde para el sonido)
    try { sticker.webpBuffer = ponerCreditos(sticker.webpBuffer, { pack: pack.pack, author: '', limpio: false }); } catch {}

    return sticker;
  } finally {
    await fs.promises.rm(dir, {
      recursive: true,
      force: true,
    });
  }
}

// Enviar un sticker con sonido en UN SOLO mensaje
async function enviarStickerConAudio(sock, chat, sticker, quoted) {
  const resultado = await sendSoundSticker(sock, chat, {
    webpBuffer: sticker.webpBuffer,
    audioBuffer: sticker.audioBuffer,
    audioSeconds: sticker.audioSeconds,
    audioMimetype: sticker.audioMimetype,
    emojis: sticker.emojis,
    quoted,
  });

  return resultado.fullMsg;
}

// ---- Sticker -> imagen o video ----
export const esAnimado = b =>
  b.length > 30 &&
  b.toString('ascii', 12, 16) === 'VP8X' &&
  (b[20] & 0x02) !== 0;

export async function stickerAMedia(buffer) {
  if (!esAnimado(buffer)) {
    return {
      tipo: 'image',
      buffer: await sharp(buffer).png().toBuffer(),
    };
  }

  const gif = await sharp(buffer, { animated: true }).gif().toBuffer();
  const mp4 = await gifAMp4(gif).catch(() => null);

  if (mp4) return { tipo: 'video', buffer: mp4 };

  return {
    tipo: 'image',
    buffer: await sharp(buffer).png().toBuffer(),
    sinFfmpeg: true,
  };
}

// Sticker -> video MP4
export async function stickerAVideo(buffer, audio = null) {
  if (!esAnimado(buffer)) {
    return {
      buffer: await imagenAMp4(
        await sharp(buffer).png().toBuffer()
      ),
      audio: false,
    };
  }

  const gif = await sharp(buffer, { animated: true }).gif().toBuffer();

  return {
    buffer: await gifAMp4(gif, audio),
    audio: !!audio,
  };
}

// ---- Audio ligado al sticker (se guarda en la plataforma) ----
// Un mismo audio se guarda con varias "llaves" para reconocer el sticker después, aunque WhatsApp
// cambie el archivo al enviarlo o reenviarlo:
//   · "msg:<id>"  el id del mensaje del sticker (sirve al responderle)
//   · el hash del archivo que creó el bot, y el hash (fileSha256) que WhatsApp registró al enviarlo
const aHex = x => {
  if (!x) return null;
  try {
    if (typeof x === 'string') return /^[0-9a-f]{64}$/i.test(x) ? x.toLowerCase() : Buffer.from(x, 'base64').toString('hex');
    if (x.type === 'Buffer' && Array.isArray(x.data)) return Buffer.from(x.data).toString('hex');
    return Buffer.from(x).toString('hex');
  } catch { return null; }
};

// fileSha256 que WhatsApp registró para el sticker que acabamos de enviar
function hashEnviado(env) {
  const buscar = (o, prof = 0) => {
    if (!o || typeof o !== 'object' || ArrayBuffer.isView(o) || prof > 5) return null;
    if (o.stickerMessage?.fileSha256) return aHex(o.stickerMessage.fileSha256);
    for (const v of Object.values(o)) {
      const r = buscar(v, prof + 1);
      if (r) return r;
    }
    return null;
  };
  return buscar(env?.message);
}

const llavesDe = ({ buffer, info, stanzaId }) =>
  [...new Set([stanzaId && `msg:${stanzaId}`, buffer && sha(buffer), aHex(info?.fileSha256)].filter(Boolean))];

async function guardarAudio(llaves, audio, { ids, nombre }) {
  if (!svc?.almacen) throw new Error('El almacenamiento de audios no está configurado.');
  await svc.almacen.guardarAudio(llaves, audio, { ids, nombre });
}

// Busca el audio con cualquiera de las llaves (la primera de la lista tiene prioridad)
async function buscarAudio(llaves, { descargar = true } = {}) {
  if (!svc?.almacen || !llaves.length) return null;
  if (!descargar) {
    const hay = await svc.almacen.tieneAudio(llaves);
    const k = llaves.find(x => hay.includes(x));
    return k ? { audio: null, llave: k } : null;
  }
  return await svc.almacen.bajarAudio(llaves);
}

// ¿Hay un mensaje de audio dentro del mensaje del sticker? (así podría venir el sonido en stickers hechos por otros bots)
function buscarAudioAnidado(obj, prof = 0) {
  if (!obj || typeof obj !== 'object' || ArrayBuffer.isView(obj) || prof > 6) return null;
  if (obj.audioMessage && typeof obj.audioMessage === 'object') return obj.audioMessage;
  if (typeof obj.mimetype === 'string' && /^audio\//i.test(obj.mimetype) && (obj.directPath || obj.url) && obj.mediaKey) return obj;
  for (const v of Object.values(obj)) {
    const r = buscarAudioAnidado(v, prof + 1);
    if (r) return r;
  }
  return null;
}

// Por si el audio viniera dentro del propio archivo del sticker: se buscan las "firmas" de los formatos de audio
// y se comprueba con ffmpeg que de verdad sea audio
async function audioEmbebido(webp) {
  const firmas = [
    ['OggS', i => (webp[i + 4] === 0 && webp[i + 5] <= 7 ? i : -1)],
    ['ID3', i => ((webp[i + 3] === 3 || webp[i + 3] === 4) && webp[i + 4] === 0 ? i : -1)],
    ['fLaC', i => i],
    ['ftyp', i => (i >= 4 ? i - 4 : -1)],
    ['RIFF', i => (i > 0 && webp.toString('ascii', i + 8, i + 12) === 'WAVE' ? i : -1)],
  ];
  let intentos = 0;

  for (const [firma, inicio] of firmas) {
    let i = webp.indexOf(firma);
    while (i !== -1 && intentos < 8) {
      const desde = inicio(i);
      if (desde >= 0) {
        intentos++;
        const audio = await extraerAudio(webp.subarray(desde)).catch(() => null);
        if (audio) return audio;
      }
      i = webp.indexOf(firma, i + 1);
    }
  }
  return null;
}

// Por si el audio viniera como texto (base64) dentro de los metadatos del sticker
async function audioEnExif(webp) {
  const j = leerExif(webp);
  if (!j) return null;
  for (const v of Object.values(j)) {
    if (typeof v !== 'string' || v.length < 800 || !/^[A-Za-z0-9+/=\s]+$/.test(v)) continue;
    const audio = await extraerAudio(Buffer.from(v, 'base64')).catch(() => null);
    if (audio) return audio;
  }
  return null;
}

// Audio de un sticker, aunque NO lo haya creado este bot. Se busca, en orden:
//  1) guardado en la plataforma (stickers hechos con !saudio); 2) como mensaje de audio dentro del mensaje del sticker;
//  3) dentro del archivo del sticker; 4) en sus metadatos. Con descargar:false solo comprueba si existe.
async function obtenerAudio({ buffer, info, stanzaId, fuente, bajar, descargar = true }) {
  const guardado = await buscarAudio(llavesDe({ buffer, info, stanzaId }), { descargar }).catch(() => null);
  if (guardado) return { audio: guardado.audio, origen: guardado.llave.startsWith('msg:') ? 'guardado, por id del mensaje' : 'guardado, por hash del archivo' };

  const anidado = buscarAudioAnidado(fuente?.message);
  if (anidado) {
    if (!descargar) return { audio: null, origen: 'dentro del mensaje' };
    try {
      const bruto = await bajar({ key: fuente.key, message: { audioMessage: anidado } });
      const audio = bruto && await extraerAudio(bruto);
      if (audio) return { audio, origen: 'dentro del mensaje' };
    } catch {}
  }

  const embebido = await audioEmbebido(buffer);
  if (embebido) return { audio: embebido, origen: 'dentro del sticker' };

  const enExif = await audioEnExif(buffer);
  return enExif ? { audio: enExif, origen: 'en los metadatos del sticker' } : null;
}

// Lista las claves de un mensaje (sin sus valores largos) para ver cómo viene armado un sticker
function estructura(obj, prof = 0) {
  if (!obj || typeof obj !== 'object' || ArrayBuffer.isView(obj)) return [];
  return Object.entries(obj).flatMap(([k, v]) => {
    const esObj = v && typeof v === 'object' && !ArrayBuffer.isView(v);
    const detalle = esObj ? '' : ArrayBuffer.isView(v) ? ` (${v.length} bytes)` : typeof v === 'string' && v.length > 24 ? ` (texto de ${v.length})` : `: ${String(v).slice(0, 24)}`;
    return [`${'  '.repeat(prof)}${k}${detalle}`, ...(esObj && prof < 3 ? estructura(v, prof + 1) : [])];
  });
}

// ---- Comandos ----
// ctx: { t, partes, msg, m, sock, chat, esDueno, esGrupo, ids, nombre,
// responder, adjunto, bajar, misIds, botNombre, botDueno }  (partes = palabras con sus mayúsculas, para los enlaces)

export async function manejar(ctx) {
  const {
    t,
    msg,
    m,
    sock,
    chat,
    esDueno,
    esGrupo,
    ids,
    nombre,
    responder,
    adjunto,
    bajar,
    misIds,
    botNombre,
    botDueno,
  } = ctx;
  const partes = ctx.partes || t.split(/\s+/);

  const p = t.split(/\s+/);

  const accion =
    p[1] === 'to' && p[2] === 'image'
      ? 'toimage'
      : p[1] === 'to' && p[2] === 'video'
        ? 'tovideo'
        : p[1];

  if (!['create', 'toimage', 'tovideo', 'exaudio', 'info', 'audio', 'delete'].includes(accion)) {
    await responder(aviso(
      'Sticker: responde a una imagen o video con !sticker create (!sc), o escribe un enlace (TikTok, YouTube...). ' +
      'Sale cuadrado y centrado; con "original" conserva el formato, y también puedes poner arriba, abajo, izquierda, derecha, redondo, esquinas, rapido, lento o desde <segundos>. ' +
      'Con un video con audio usa !stickeraudio (!saudio). ' +
      'A un sticker: !sc o !saudio lo recrean con los créditos del bot, !sti lo convierte en imagen o video, ' +
      '!tovideo lo convierte en video (con su audio si lo tiene), !sinfo muestra sus datos y !sd lo borra junto con su imagen. ' +
      '!exaudio extrae el audio de un video o de un sticker con audio.'
    ));

    return true;
  }

  // --- Borrar sticker y origen ---
  if (accion === 'delete') {
    const c = msg?.extendedTextMessage?.contextInfo;

    if (!c?.stanzaId) {
      await responder(aviso('Responde al sticker que quieres borrar con !sd.'));
      return true;
    }

    const reg = registro[c.stanzaId];

    if (
      !esDueno &&
      !(reg && reg.creador.some(i => ids.includes(i)))
    ) {
      await responder(aviso(
        'Solo el dueño o quien creó el sticker puede borrarlo.'
      ));
      return true;
    }

    const admin = esGrupo
      ? await botEsAdmin(sock, chat, misIds)
      : false;

    const delBot = misIds.includes(num(c.participant));
    const notas = [];

    if (delBot || admin) {
      await borrarMensaje(sock, chat, {
        id: c.stanzaId,
        fromMe: delBot,
        participant: c.participant,
      }).catch(() => notas.push('No pude borrar el sticker.'));
    } else {
      notas.push('No pude borrar el sticker: necesito ser admin del grupo.');
    }

    if (reg?.origen) {
      if (reg.origen.fromMe || admin) {
        await borrarMensaje(sock, chat, reg.origen)
          .catch(() => notas.push('No pude borrar la imagen original.'));
      } else {
        notas.push('No pude borrar la imagen original: necesito ser admin del grupo.');
      }
    } else if (!reg?.recreado) {
      notas.push('No tengo registro de la imagen de la que salió este sticker.');
    }

    if (reg) {
      delete registro[c.stanzaId];
      guardar();
    }

    const cmdBorrado =
      (m.key.fromMe || admin)
        ? await borrarMensaje(sock, chat, m.key)
            .then(() => true)
            .catch(() => false)
        : false;

    if (notas.length) {
      await responder(aviso(notas.join('\n')));
    } else if (!cmdBorrado) {
      await responder(ok('Sticker e imagen borrados.'));
    }

    return true;
  }

  const creando = accion === 'create' || accion === 'audio';
  const { media, fuente } = adjunto(msg, m);

  // Opciones (centrar, arriba, abajo, original, redondo, rapido, desde 10...) y enlace
  const opc = creando ? leerOpciones(partes.slice(2)) : null;
  if (opc?.error) {
    await responder(aviso(opc.error));
    return true;
  }
  // El enlace puede ir en el comando, o estar en el mensaje al que se responde (si no hay imagen, video ni sticker)
  const enlace = creando ? (opc.enlace || (!media ? enlaceDe(partes, msg) : null)) : null;

  if (!media && !enlace) {
    await responder(aviso(creando
      ? 'Responde a una imagen, video corto o sticker con el comando, o escribe un enlace de TikTok, YouTube, Instagram... Ej.: !saudio https://vt.tiktok.com/... '
      : 'Responde a un sticker, imagen o video con el comando.'));
    return true;
  }

  // --- Sticker -> imagen ---
  if (accion === 'toimage') {
    if (media.tipo !== 'stickerMessage') {
      await responder(aviso('Responde a un sticker.'));
      return true;
    }

    const r = await stickerAMedia(await bajar(fuente));

    if (r.tipo === 'video') {
      await sock.sendMessage(
        chat,
        {
          video: r.buffer,
          gifPlayback: true,
          caption: ok('Sticker convertido en video'),
        },
        { quoted: m }
      );
    } else {
      await sock.sendMessage(
        chat,
        {
          image: r.buffer,
          caption: ok('Sticker convertido en imagen'),
        },
        { quoted: m }
      );

      if (r.sinFfmpeg) {
        await responder(aviso(
          'El sticker es animado pero no encontré ffmpeg: instálalo.'
        ));
      }
    }

    return true;
  }

  const c = msg?.extendedTextMessage?.contextInfo;
  const stanzaId = c?.stanzaId || null; // id del mensaje al que se responde

  // --- Sticker -> video (con su audio si lo tiene, aunque no lo haya creado este bot) ---
  if (accion === 'tovideo') {
    if (media.tipo !== 'stickerMessage') {
      await responder(aviso('Responde a un sticker con !tovideo.'));
      return true;
    }

    const original = await bajar(fuente);
    const hallado = await obtenerAudio({ buffer: original, info: media.info, stanzaId, fuente, bajar });
    const r = await stickerAVideo(original, hallado?.audio ?? null);

    await sock.sendMessage(
      chat,
      {
        video: r.buffer,
        mimetype: 'video/mp4',
        gifPlayback: !r.audio,
        caption: ok(
          r.audio
            ? 'Sticker convertido en video, con su audio'
            : 'Sticker convertido en video, sin audio (no encontré un audio en este sticker)'
        ),
      },
      { quoted: m }
    );

    return true;
  }

  // --- Extraer el audio de un video o de un sticker con audio ---
  if (accion === 'exaudio') {
    let mp3 = null;

    if (media.tipo === 'videoMessage') {
      if (Number(media.info.seconds) > MAX_EXTRAER_SEG) {
        await responder(aviso(`El video debe durar ${MAX_EXTRAER_SEG / 60} minutos o menos.`));
        return true;
      }

      mp3 = await extraerAudio(await bajar(fuente));

      if (!mp3) {
        await responder(aviso('Ese video no tiene audio.'));
        return true;
      }
    } else if (media.tipo === 'stickerMessage') {
      const original = await bajar(fuente);
      const hallado = await obtenerAudio({ buffer: original, info: media.info, stanzaId, fuente, bajar });

      if (!hallado) {
        await responder(aviso(
          'No encontré un audio en ese sticker. Los stickers con sonido hechos por este bot siempre lo tienen; si es de otro bot, responde con !sinfo (dueño) para ver cómo viene armado.'
        ));
        return true;
      }

      mp3 = await extraerAudio(hallado.audio); // lo deja en MP3 para que suene en cualquier teléfono
      if (!mp3) {
        await responder(aviso('No pude leer el audio de ese sticker.'));
        return true;
      }
    } else {
      await responder(aviso('Responde a un video o a un sticker con audio con !exaudio.'));
      return true;
    }

    await sock.sendMessage(
      chat,
      { audio: mp3, mimetype: 'audio/mpeg', fileName: 'audio.mp3' },
      { quoted: m }
    );

    return true;
  }

  // --- Datos de un sticker: cualquiera ve lo básico; el dueño, además, cómo está armado (para revisar fallos) ---
  if (accion === 'info') {
    if (media.tipo !== 'stickerMessage') {
      await responder(aviso('Responde a un sticker con !sinfo.'));
      return true;
    }

    const original = await bajar(fuente);
    const cred = leerCreditos(original);
    const hallado = await obtenerAudio({ buffer: original, info: media.info, stanzaId, fuente, bajar, descargar: false });

    const filas = [
      dato('tipo', esAnimado(original) ? 'animado' : 'fijo'),
      dato('peso', `${(original.length / 1024).toFixed(0)} KB`),
      dato('pack', cred ? (cred.pack.split('\n')[0] || '(vacío)') : 'sin créditos'),
      dato('autor', cred ? (cred.author.trim() || 'vacío') : 'sin créditos'),
      dato('audio', hallado ? `sí (${hallado.origen})` : 'no'),
    ];

    if (esDueno) {
      const llaves = llavesDe({ buffer: original, info: media.info, stanzaId });
      const tiene = new Set(svc?.almacen && llaves.length ? await svc.almacen.tieneAudio(llaves).catch(() => []) : []);
      const corta = k => (k.startsWith('msg:') ? `msg:${k.slice(4, 12)}…` : `${k.slice(0, 10)}…`);

      filas.push('', dato('llaves de audio', ''),
        ...llaves.map(k => sub(`${tiene.has(k) ? '✓' : '✗'} ${corta(k)}`)),
        ...(llaves.length ? [] : [sub('no hay llaves para buscar el audio')]),
        '', dato('metadatos', cred ? cred.claves.join(', ') : 'ninguno'),
        '', dato('estructura', ''),
        ...estructura(fuente?.message).slice(0, 30).map(l => sub(l)));
    }

    await responder(caja('Sticker', filas));
    return true;
  }

  // Crea el sticker con sonido nativo (en UN mensaje) y guarda su audio para !tovideo y !exaudio
  const enviarConAudio = async (videoBuf, audioMp3) => {
    const soundSticker = await crearStickerConAudio(videoBuf, audioMp3, {
      bot: botNombre,
      dueno: botDueno,
      usuario: nombre || 'usuario',
    });

    const enviado = await enviarStickerConAudio(sock, chat, soundSticker, m);

    // Llaves: id del mensaje enviado, hash del WebP creado y hash que WhatsApp registró al enviarlo
    const llaves = [...new Set([
      enviado?.key?.id && `msg:${enviado.key.id}`,
      sha(soundSticker.webpBuffer),
      hashEnviado(enviado),
    ].filter(Boolean))];

    await guardarAudio(llaves, audioMp3, { ids, nombre }).catch(e =>
      responder(aviso(`No pude guardar el audio para !tovideo y !exaudio: ${e.message}`))
    );

    return enviado;
  };

  // --- Crear sticker normal o con sonido ---
  const conAudio = accion === 'audio';
  const usuarioPack = nombre || 'usuario';
  const enviarSticker = buf => sock.sendMessage(chat, { sticker: buf }, { quoted: m });
  const pack = armarPack({ bot: botNombre, dueno: botDueno, usuario: usuarioPack });
  const notas = [];

  let env;
  let recreado = false;

  if (!enlace && media.tipo === 'stickerMessage') {
    // Responder a un sticker: sale uno nuevo, creado por el bot, con nuestros créditos
    recreado = true;
    const original = await bajar(fuente);

    if (!conAudio) {
      let nuevo;

      try {
        nuevo = ponerCreditos(original, { pack: pack.pack, author: '' });
      } catch {
        nuevo = await crearSticker(original, { video: esAnimado(original), bot: botNombre, dueno: botDueno, usuario: usuarioPack });
      }

      env = await enviarSticker(nuevo);
    } else {
      const hallado = await obtenerAudio({ buffer: original, info: media.info, stanzaId, fuente, bajar });

      if (!hallado) {
        await responder(aviso(
          'Ese sticker no tiene un audio que pueda usar, así que no puedo hacerlo con sonido. ' +
          'Para ponerle sonido responde al video original con !saudio. Si solo quieres tus créditos usa !sc.'
        ));
        return true;
      }

      if (!esAnimado(original)) {
        await responder(aviso('Un sticker con sonido tiene que ser animado.'));
        return true;
      }

      const mp3 = await extraerAudio(hallado.audio, { maxSeg: MAX_SEG });

      if (!mp3) {
        await responder(aviso('No pude leer el audio de ese sticker.'));
        return true;
      }

      const mudo = await stickerAVideo(original, null);
      env = await enviarConAudio(mudo.buffer, mp3);
    }
  } else {
    // Imagen, video o enlace
    let tipo = media?.tipo;
    let original;

    if (enlace) {
      tipo = 'videoMessage';
      await responder(sub('Descargando el video...'));
      try {
        original = (await bajarVideoParaSticker(enlace, ids)).buffer;
      } catch (e) {
        if (e instanceof ErrorDescarga) {
          await responder(aviso(e.message));
          return true;
        }
        throw e;
      }
    } else {
      if (tipo !== 'imageMessage' && tipo !== 'videoMessage') {
        await responder(aviso('Para crear un sticker responde a una imagen, a un video corto o a un sticker.'));
        return true;
      }

      if (conAudio && tipo !== 'videoMessage') {
        await responder(aviso('!saudio necesita un video con audio (o un enlace). Para una imagen usa !sc.'));
        return true;
      }

      if (tipo === 'videoMessage' && Number(media.info.seconds) > MAX_ORIGEN_SEG) {
        await responder(aviso(`El video debe durar ${MAX_ORIGEN_SEG / 60} minutos o menos. De ese video se usa un tramo de ${MAX_SEG} s: puedes elegir dónde empieza con "desde 30".`));
        return true;
      }

      original = await bajar(fuente);
    }

    if (opc.forma && conAudio) notas.push('Los stickers con sonido no pueden ser redondos ni de esquinas redondeadas.');

    if (tipo === 'videoMessage') {
      const info = await infoVideo(original);

      if (!info.video) {
        await responder(aviso('No encontré imagen de video en ese archivo.'));
        return true;
      }

      if (conAudio && !info.audio) {
        await responder(aviso('Ese video no tiene audio. Para un sticker normal usa !sc.'));
        return true;
      }

      if (opc.desde && info.seg && opc.desde >= info.seg - 0.5) {
        await responder(aviso(`El video dura ${Math.round(info.seg)} s: elige un inicio menor que eso.`));
        return true;
      }

      // Solo se vuelve a codificar si hace falta (recorte, inicio, velocidad, video muy largo o muy grande)
      const procesar = !!opc.modo || opc.desde > 0 || opc.velocidad !== 1 || info.seg > MAX_SEG + 0.5 || Math.max(info.ancho, info.alto) > 512;
      const video = procesar
        ? await prepararVideo(original, { modo: opc.modo, desde: opc.desde, maxSeg: MAX_SEG, velocidad: opc.velocidad })
        : original;

      if ((Math.max(0, info.seg - opc.desde) / opc.velocidad) > MAX_SEG + 0.5) {
        notas.push(`Usé ${MAX_SEG} s del video${opc.desde ? `, desde el segundo ${opc.desde}` : ''}. Para otro tramo escribe "desde 30".`);
      }

      if (conAudio) {
        const audio = await extraerAudio(video); // el audio sale del mismo tramo, recorte y velocidad del sticker

        if (!audio) {
          await responder(aviso('No pude sacar el audio de ese video.'));
          return true;
        }

        env = await enviarConAudio(video, audio);
      } else {
        env = await enviarSticker(await crearSticker(video, {
          video: true, bot: botNombre, dueno: botDueno, usuario: usuarioPack, forma: opc.forma,
        }));
      }
    } else {
      const base = opc.modo ? await recortarImagen(original, opc.modo) : original;

      env = await enviarSticker(await crearSticker(base, {
        video: false, bot: botNombre, dueno: botDueno, usuario: usuarioPack, forma: opc.forma,
      }));
    }
  }

  if (notas.length) await responder(sub(notas.join(' ')));

  // Recordar el origen para !sd (un sticker recreado no tiene imagen de origen propia; con un enlace tampoco)
  const origen = recreado || enlace
    ? null
    : fuente === m
      ? {
          id: m.key.id,
          fromMe: !!m.key.fromMe,
          participant: m.key.participant,
        }
      : c?.stanzaId
        ? {
            id: c.stanzaId,
            fromMe: misIds.includes(num(c.participant)),
            participant: c.participant,
          }
        : null;

  if (env?.key?.id) {
    registro[env.key.id] = {
      origen,
      recreado: recreado || !!enlace,
      creador: ids,
    };

    guardar();
  }

  return true;
}
