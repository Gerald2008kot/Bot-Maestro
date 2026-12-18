// Servidor de bots: el bot Maestro (tu número) y todos los subbots de tus clientes.
// Arranque: node --env-file=.env maestro.js
import makeWASocket, * as baileys from '@whiskeysockets/baileys';
import pino from 'pino';
import path from 'path';
import * as api from './api.js';
import * as stickers from './stickers.js';
import * as stickerpacks from './stickerpacks.js';
import { almacen } from './almacen.js';
import { crearEstado } from './estado.js';
import { crearGestor } from './gestor.js';
import { crearComandos } from './comandos.js';
import { crearSubbot } from './subbot.js';
import { quienEscribe, OPERADOR, comandoDe } from './entrada.js';
import * as descargas from './descargas.js';
import { textoDe, desenvolver, adjunto } from './mensajes.js';
import { leerMarca } from './marca.js';

const NUMERO = (process.env.MAESTRO_NUMBER || '').replace(/\D/g, '');
if (!NUMERO || !process.env.PLATAFORMA_URL || !process.env.BOT_API_KEY) {
  console.log('Falta configurar el archivo .env (MAESTRO_NUMBER, PLATAFORMA_URL y BOT_API_KEY). Mira .env.example');
  process.exit(1);
}
const MARCA = leerMarca();
const DATOS = path.resolve('data');
const logger = pino({ level: 'silent' });

// Packs y audios de stickers: viven en la plataforma (Cloudflare). La página pública es /stickers.html
stickers.init({ almacen, marca: { titulo: MARCA.titulo, web: MARCA.web, credito: MARCA.credito } });
stickerpacks.init({ almacen });
process.env.STICKERS_WEB_URL ||= `${process.env.PLATAFORMA_URL.replace(/\/$/, '')}/stickers.html`;

// ---- Mensajes del Maestro ----
let sockMaestro = null;
const avisar = async (numero, texto) => {
  if (!sockMaestro || !numero) return false;
  try { await sockMaestro.sendMessage(`${numero}@s.whatsapp.net`, { text: texto }); return true; } catch { return false; }
};
const estado = crearEstado(path.join(DATOS, 'estado.json'));
const gestor = crearGestor({
  baileys: { makeWASocket, useMultiFileAuthState: baileys.useMultiFileAuthState, DisconnectReason: baileys.DisconnectReason },
  logger, crearHandler: crearSubbot, api, estado, dirBase: path.join(DATOS, 'subbots'),
  max: Number(process.env.MAX_SUBBOTS) || 10, avisar, marca: MARCA,
});
const procesar = crearComandos({ api, estado, gestor, avisar, web: process.env.PLATAFORMA_URL, marca: MARCA });

const inicio = Date.now();
const ultimo = new Map(); // anti-spam por número

async function manejar(sock, m) {
  const ts = Number(m.messageTimestamp) * 1000;
  if (ts && ts < inicio - 5000) return;
  const msg = desenvolver(m.message);
  const texto = textoDe(msg).trim();
  if (!texto.startsWith('!')) return; // este número también se usa para chatear: solo se atienden comandos

  const propios = [...new Set([NUMERO, (sock.user?.id || '').split('@')[0].split(':')[0], (sock.user?.lid || '').split('@')[0].split(':')[0]].filter(Boolean))];
  const quien = quienEscribe(m, texto, propios);
  if (!quien) return;
  const chat = m.key.remoteJid;
  const { numero, autochat } = quien;
  if (!numero) return sock.sendMessage(chat, { text: 'No pude identificar tu número de teléfono. Actualiza WhatsApp e intenta de nuevo.' }, { quoted: m });
  if (Date.now() - (ultimo.get(numero) || 0) < 1500) return;
  ultimo.set(numero, Date.now());

  // Mantenimiento de las descargas (solo tú, desde tu autochat): !dlcheck revisa yt-dlp y YouTube, !ytcookies guarda las cookies
  if (autochat && OPERADOR.has(comandoDe(texto))) {
    const bajar = fuente => baileys.downloadMediaMessage(fuente, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
    const responder = t => sock.sendMessage(chat, { text: t }, { quoted: m });
    const partes = texto.split(/\s+/);
    await descargas.manejar({ cmd: partes[0].toLowerCase(), partes, raw: texto, msg, m, sock, chat, ids: [numero], esDueno: true, responder, adjunto, bajar });
    return;
  }

  const r = await procesar(numero, texto);
  if (r) return sock.sendMessage(chat, { text: r }, { quoted: m });
}

// ---- Conexión del Maestro ----
async function conectar() {
  const { state, saveCreds } = await baileys.useMultiFileAuthState(path.join(DATOS, 'maestro-sesion'));
  const sock = makeWASocket({ auth: state, logger });
  sock.ev.on('creds.update', saveCreds);
  if (!sock.authState.creds.registered) {
    setTimeout(async () => console.log('CÓDIGO PARA VINCULAR EL MAESTRO:', await sock.requestPairingCode(NUMERO)), 3000);
  }
  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const m of messages) {
      try { await manejar(sock, m); } catch (e) { console.log('Error:', e.message); }
    }
  });
  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log('Maestro conectado');
      sockMaestro = sock;
      setTimeout(() => gestor.revisarTodo().catch(e => console.log('Revisión:', e.message)), 5000);
    }
    if (connection === 'close') {
      if (sockMaestro === sock) sockMaestro = null;
      if (lastDisconnect?.error?.output?.statusCode !== baileys.DisconnectReason.loggedOut) conectar();
      else console.log('Sesión del Maestro cerrada desde WhatsApp. Borra data/maestro-sesion y vuelve a vincular.');
    }
  });
}

// Revisa el plan y el token de todos los subbots cada 10 minutos
setInterval(() => gestor.revisarTodo().catch(e => console.log('Revisión:', e.message)), 10 * 60e3).unref();

// Un error en un subbot nunca debe tumbar al servidor entero
process.on('unhandledRejection', e => console.log('Error no controlado:', e?.message || e));
process.on('uncaughtException', e => console.log('Excepción:', e?.message || e));
const salir = async () => { await gestor.detenerTodo(); process.exit(0); };
process.on('SIGINT', salir);
process.on('SIGTERM', salir);

conectar();
