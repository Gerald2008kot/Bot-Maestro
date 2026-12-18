// Utilidades para leer mensajes de WhatsApp (las usan el Maestro y los subbots)
export const num = j => (j || '').split('@')[0].split(':')[0];

export const desenvolver = msg => {
  while (msg && (msg.ephemeralMessage || msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.documentWithCaptionMessage)) {
    msg = (msg.ephemeralMessage || msg.viewOnceMessage || msg.viewOnceMessageV2 || msg.documentWithCaptionMessage).message;
  }
  return msg;
};
export const textoDe = msg =>
  msg?.conversation || msg?.extendedTextMessage?.text || msg?.imageMessage?.caption ||
  msg?.videoMessage?.caption || msg?.documentMessage?.caption || '';

const TIPOS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];
export const mediaDe = msg => {
  const tipo = TIPOS.find(x => msg?.[x]);
  return tipo ? { tipo, info: msg[tipo] } : null;
};
// Archivo adjunto en el mensaje o en el mensaje al que se responde
export const adjunto = (msg, m) => {
  const directo = mediaDe(msg);
  if (directo) return { media: directo, fuente: m };
  const q = desenvolver(msg?.extendedTextMessage?.contextInfo?.quotedMessage);
  const media = mediaDe(q);
  return media ? { media, fuente: { key: m.key, message: q } } : { media: null };
};
