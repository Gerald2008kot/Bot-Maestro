// Herramientas del dueño: borrar mensajes y hablar como el bot.
// Todo lo de este archivo solo se ejecuta si quien escribe es el dueño (bot.js lo garantiza).
import { aviso } from './estilo.js';
import { num } from './utiles.js';

// ctx: { cmd, raw, msg, m, sock, chat, esGrupo, responder, misIds }
export async function manejar(ctx) {
  const { cmd, raw, msg, m, sock, chat, esGrupo, responder, misIds } = ctx;

  // ---- !del: borrar el mensaje al que respondes (para otros, el bot debe ser admin del grupo) ----
  if (cmd === '!del') {
    const c = msg?.extendedTextMessage?.contextInfo;
    if (!c?.stanzaId) { await responder(aviso('Responde al mensaje que quieres borrar con !del.')); return true; }
    const autor = c.participant || (esGrupo ? null : chat);
    const propio = !!autor && misIds.includes(num(autor));
    if (!propio) {
      if (!esGrupo) { await responder(aviso('En chats privados solo puedo borrar mis propios mensajes.')); return true; }
      const meta = await sock.groupMetadata(chat);
      const yo = meta.participants.find(x => [x.id, x.lid, x.phoneNumber].some(j => j && misIds.includes(num(j))));
      if (!yo?.admin) { await responder(aviso('Necesito ser admin del grupo para borrar mensajes de otras personas.')); return true; }
    }
    await sock.sendMessage(chat, { delete: { remoteJid: chat, fromMe: propio, id: c.stanzaId, participant: propio ? undefined : c.participant } });
    await sock.sendMessage(chat, { delete: m.key }).catch(() => {}); // también borra el comando
    return true;
  }

  // ---- !say <texto>: el bot lo escribe y borra tu comando ----
  if (cmd === '!say') {
    const texto = raw.replace(/^!say\s*/i, '').trim();
    if (!texto) { await responder(aviso('Uso: !say <texto>')); return true; }
    await sock.sendMessage(chat, { text: texto });
    await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
    return true;
  }

  return false;
}
