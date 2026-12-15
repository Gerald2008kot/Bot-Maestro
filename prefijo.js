// Prefijo de comandos de cada subbot y atajos. Los módulos de comandos trabajan siempre con "!";
// aquí se traduce el prefijo del usuario a "!" al entrar y "!" al prefijo del usuario al responder.
export const ALIAS = {
  '!i': '!info', '!ayuda': '!info', '!menu': '!info', '!help': '!info', '!p': '!ping', '!ts': '!time session',
  '!sc': '!sticker create', '!sd': '!sticker delete', '!stiker': '!sticker', '!sti': '!sticker to image',
  '!saudio': '!sticker audio', '!stickeraudio': '!sticker audio', '!tovideo': '!sticker tovideo',
  '!exaudio': '!sticker exaudio', '!exa': '!sticker exaudio', '!tomp3': '!sticker exaudio', '!sinfo': '!sticker info',
  '!yta': '!ytaudio', '!ytv': '!ytvideo', '!yts': '!ytbuscar', '!ytl': '!ytlist', '!tta': '!ttaudio', '!dla': '!dlaudio', '!dlv': '!dlvideo',
  '!silenciar': '!mute', '!desilenciar': '!unmute', '!advertir': '!warn', '!todos': '!tagall',
};

export function expandir(raw) {
  const [h, ...r] = raw.split(/\s+/);
  const a = ALIAS[h.toLowerCase()];
  return a ? [a, ...r].join(' ') : raw;
}

// "<prefijo>sc arriba" -> "!sticker create arriba". Devuelve null si no es un comando de este bot.
export function aComando(texto, pref = '!') {
  if (!texto.startsWith(pref)) return null;
  const resto = texto.slice(pref.length);
  if (!/^[a-zA-Z]/.test(resto)) return null; // "...", "!!" o "! hola" no son comandos
  return expandir('!' + resto);
}

// En lo que responde el bot, "!sc" pasa a "<prefijo>sc"
export function conPrefijo(texto, pref = '!') {
  if (pref === '!') return texto;
  return String(texto).replace(/(?<![\p{L}\p{N}])!(?=[a-zA-Z])/gu, () => pref);
}
