// Un subbot: recibe los mensajes de su WhatsApp y ejecuta stickers, descargas y moderación.
// Cada subbot tiene su propio prefijo, su dueño y su configuración de grupos (carpeta data/subbots/<id>/config.json).
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import * as stickers from './stickers.js';
import * as stickerpacks from './stickerpacks.js';
import * as descargas from './descargas.js';
import * as moderacion from './moderacion.js';
import * as herramientas from './herramientas.js';
import { info } from './info.js';
import { ok, aviso, caja, dato } from './estilo.js';
import { aComando, conPrefijo } from './prefijo.js';

const logger = pino({ level: 'silent' });
const num = j => (j || '').split('@')[0].split(':')[0];

const idsDe = (m, esGrupo) => [...new Set([
  esGrupo ? m.key.participant : m.key.remoteJid,
  esGrupo ? m.key.participantAlt : m.key.remoteJidAlt,
].filter(Boolean).map(num))];
const desenvolver = msg => {
  while (msg && (msg.ephemeralMessage || msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.documentWithCaptionMessage)) {
    msg = (msg.ephemeralMessage || msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.documentWithCaptionMessage).message;
  }
  return msg;
};
const textoDe = msg =>
  msg?.conversation || msg?.extendedTextMessage?.text || msg?.imageMessage?.caption ||
  msg?.videoMessage?.caption || msg?.documentMessage?.caption || '';
const TIPOS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];
const mediaDe = msg => {
  const tipo = TIPOS.find(x => msg?.[x]);
  return tipo ? { tipo, info: msg[tipo] } : null;
};
// Archivo adjunto en el mensaje o en el mensaje al que se responde
const adjunto = (msg, m) => {
  const directo = mediaDe(msg);
  if (directo) return { media: directo, fuente: m };
  const q = desenvolver(msg?.extendedTextMessage?.contextInfo?.quotedMessage);
  const media = mediaDe(q);
  return media ? { media, fuente: { key: m.key, message: q } } : { media: null };
};

// Comandos del bot principal que un subbot no debe ejecutar: tocan archivos compartidos del servidor
const NO_DISPONIBLES = new Set(['!dlcheck', '!ytcookies']);
const OPCIONES_INFO = { sinPerfil: true }; // el perfil del bot principal no aplica a los subbots

// datos: { nombre, prefix, owner, ownerName } (el gestor lo actualiza en caliente)
export function crearSubbot({ dir, datos, marca }) {
  const archivo = path.join(dir, 'config.json');
  let cfg = { grupos: {}, privado: false };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(archivo, 'utf8')) }; } catch {}
  const guardar = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(cfg)); } catch {} };
  const inicio = Date.now();
  const ultimoUso = new Map();
  const grupoDe = jid => (cfg.grupos[jid] ||= { open: false, nombre: '' });

  async function manejar(sock, m) {
    const chat = m.key.remoteJid;
    if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;
    // El chat con el bot Maestro es solo del Maestro: el subbot no lo atiende (evita doble respuesta y spam)
    if (marca?.maestro && [chat, m.key.remoteJidAlt].filter(Boolean).some(j => num(j) === marca.maestro)) return;
    const ts = Number(m.messageTimestamp) * 1000;
    if (ts && ts < inicio - 5000) return; // ignora mensajes viejos

    const msg = desenvolver(m.message);
    const original = textoDe(msg).trim();
    const esGrupo = chat.endsWith('@g.us');

    // Moderación: borra mensajes de silenciados (!mute) y enlaces de otros grupos (!antilink)
    const gMod = esGrupo ? cfg.grupos[chat] : null;
    if (gMod && (gMod.mutes || gMod.antilink) && await moderacion.filtrar({ sock, m, chat, g: gMod, ids: idsDe(m, true), texto: original, guardar })) return;

    const pref = datos.prefix || '!';
    const raw = aComando(original, pref);
    if (!raw) return;
    const t = raw.toLowerCase();
    const cmd = t.split(/\s+/)[0];
    const partes = raw.split(/\s+/);

    const misIds = [...new Set([datos.owner, num(sock.user?.id), num(sock.user?.lid)].filter(Boolean))];
    const idsMensaje = idsDe(m, esGrupo);
    const esDueno = !!m.key.fromMe || idsMensaje.some(id => id === datos.owner);
    const ids = esDueno ? misIds : idsMensaje;
    const g = esGrupo ? grupoDe(chat) : null;

    if (!esDueno) {
      if (esGrupo && !g.open) return;           // el dueño decide en qué grupos responde (!open)
      if (!esGrupo && !cfg.privado) return;     // y si atiende chats privados (!privado on)
      const k = `${chat}|${ids[0] || ''}`;      // anti-spam
      if (Date.now() - (ultimoUso.get(k) || 0) < 3000) return;
      ultimoUso.set(k, Date.now());
    }

    const responder = (txt, menciones = []) =>
      sock.sendMessage(chat, { text: conPrefijo(txt, pref), ...(menciones.length ? { mentions: menciones } : {}) }, { quoted: m });
    const bajar = fuente => downloadMediaMessage(fuente, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });

    if (NO_DISPONIBLES.has(cmd)) return responder(aviso('Ese comando no está disponible en tu bot.'));

    // --- Solo el dueño de este bot ---
    if (esDueno) {
      if (cmd === '!open' || cmd === '!close') {
        if (!esGrupo) return responder(aviso('Ese comando se usa dentro de un grupo.'));
        g.open = cmd === '!open';
        if (g.open) g.nombre = await sock.groupMetadata(chat).then(x => x.subject).catch(() => g.nombre);
        guardar();
        return responder(ok(g.open ? 'Grupo abierto: ya respondo aquí.' : 'Grupo cerrado: dejo de responder aquí.'));
      }
      if (cmd === '!ginfo') {
        if (!esGrupo) return responder(aviso('Úsalo dentro de un grupo.'));
        return responder(caja('Este grupo', [dato('comandos', g.open ? 'abierto' : 'cerrado')]));
      }
      if (cmd === '!privado') {
        const a = (partes[1] || '').toLowerCase();
        if (a === 'on' || a === 'off') { cfg.privado = a === 'on'; guardar(); return responder(ok(`Chats privados: ${cfg.privado ? 'activados' : 'desactivados'}.`)); }
        return responder(aviso(`Chats privados: ${cfg.privado ? 'activados' : 'desactivados'}. Cambia con !privado on o !privado off`));
      }
      if (await herramientas.manejar({ cmd, raw, partes, msg, m, sock, chat, esGrupo, responder, misIds })) return;
    }

    // --- Para todos ---
    const mi = t.match(/^!info(?:\s+(\S+))?$/);
    const menu = parte => info({ esDueno: false, parte, creador: marca?.nombre || datos.nombre, contacto: marca?.contacto || '—', opciones: OPCIONES_INFO, marca });
    if (mi) return responder(menu(mi[1] || ''));
    if (t === '!time session') return responder(ok(`Tiempo encendido: ${Math.floor((Date.now() - inicio) / 60000)} min`));
    if (t === '!ping') return responder(ok(`Pong · ${ts ? Math.max(0, Date.now() - ts) : 0} ms`));

    if (cmd === '!sticker') {
      const nombre = m.pushName || datos.ownerName || 'Usuario';
      if (await stickers.manejar({ t, partes, msg, m, sock, chat, esDueno, esGrupo, ids, nombre, responder, adjunto, bajar, misIds,
        botNombre: datos.nombre || 'Bot', botDueno: datos.ownerName || datos.nombre || 'Bot' })) return;
    }
    if (stickerpacks.COMANDOS.has(cmd)) {
      if (await stickerpacks.manejar({ cmd, partes, msg, m, sock, chat, ids, nombre: m.pushName || datos.ownerName || 'Usuario', esDueno, responder, adjunto, bajar,
        menu: () => menu('stickers'), botNombre: datos.nombre || 'Bot', botDueno: datos.ownerName || datos.nombre || 'Bot' })) return;
    }
    if (descargas.COMANDOS.has(cmd)) {
      // esDueno en false: así los comandos de mantenimiento del servidor quedan cerrados
      if (await descargas.manejar({ cmd, partes, raw, msg, m, sock, chat, ids, esDueno: false, responder, adjunto, bajar })) return;
    }
    if (moderacion.COMANDOS.has(cmd)) {
      if (await moderacion.manejar({ cmd, partes, raw, msg, m, sock, chat, esGrupo, ids, esDueno, responder, misIds, g, guardar })) return;
    }
  }

  return { manejar, inicio };
}
