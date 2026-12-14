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

const NUMERO = (process.env.MAESTRO_NUMBER || '').replace(/\D/g, '');
if (!NUMERO || !process.env.PLATAFORMA_URL || !process.env.BOT_API_KEY) {
  console.log('Falta configurar el archivo .env (MAESTRO_NUMBER, PLATAFORMA_URL y BOT_API_KEY). Mira .env.example');
  process.exit(1);
}
const MARCA = { nombre: process.env.MARCA_NOMBRE || '@Muchikic', contacto: process.env.MARCA_CONTACTO || '' };
const DATOS = path.resolve('data');
const logger = pino({ level: 'silent' });

// Packs y audios de stickers: viven en la plataforma (Cloudflare). La página pública es /stickers.html
stickers.init({ almacen });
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
const procesar = crearComandos({ api, estado, gestor, avisar, web: process.env.PLATAFORMA_URL, precio: Number(process.env.PRECIO_MES) || 5 });

const inicio = Date.now();
const ultimo = new Map(); // anti-spam por número
const pistas = new Map(); // para no repetir la pista a quien escribe sin comando
const numeroDe = m => {
  const pn = [m.key.remoteJid, m.key.remoteJidAlt].find(j => j?.endsWith('@s.whatsapp.net'));
  return pn ? pn.split('@')[0].split(':')[0] : null;
};
const textoDe = msg => msg?.conversation || msg?.extendedTextMessage?.text || msg?.imageMessage?.caption || '';

async function manejar(sock, m) {
  const chat = m.key.remoteJid;
  if (!chat || m.key.fromMe || chat.endsWith('@g.us') || chat.endsWith('@broadcast') || chat.endsWith('@newsletter')) return; // solo chats privados
  const ts = Number(m.messageTimestamp) * 1000;
  if (ts && ts < inicio - 5000) return;
  const msg = m.message?.ephemeralMessage?.message || m.message;
  const texto = textoDe(msg).trim();
  if (!texto) return;

  const numero = numeroDe(m);
  if (!numero) return sock.sendMessage(chat, { text: 'No pude identificar tu número de teléfono. Actualiza WhatsApp e intenta de nuevo.' }, { quoted: m });
  if (Date.now() - (ultimo.get(numero) || 0) < 1500) return;
  ultimo.set(numero, Date.now());

  const r = await procesar(numero, texto);
  if (r) return sock.sendMessage(chat, { text: r }, { quoted: m });
  if (Date.now() - (pistas.get(numero) || 0) > 30 * 60e3) {
    pistas.set(numero, Date.now());
    await sock.sendMessage(chat, { text: 'Hola. Soy el bot Maestro. Envíame tu código BOT-XXXX-XXXX (lo ves en tu panel de la web) o escribe !ayuda.' }, { quoted: m });
  }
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
