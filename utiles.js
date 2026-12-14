// Utilidades compartidas: números de WhatsApp, permisos de admin y borrado de mensajes.

export const num = j => (j || '').split('@')[0].split(':')[0];

// ¿La cuenta del bot es admin del grupo? (misIds: los números/IDs de la cuenta del bot)
export async function botEsAdmin(sock, chat, misIds) {
  try {
    const meta = await sock.groupMetadata(chat);
    const yo = meta.participants.find(x => [x.id, x.lid, x.phoneNumber].some(j => j && misIds.includes(num(j))));
    return !!yo?.admin;
  } catch { return false; }
}

// Borra un mensaje para todos. key: { id, fromMe, participant }
export const borrarMensaje = (sock, chat, key) =>
  sock.sendMessage(chat, { delete: { remoteJid: chat, fromMe: !!key.fromMe, id: key.id, participant: key.fromMe ? undefined : key.participant } });
