// Moderación de grupos: !mute, !unmute, !mutes, !expulsar, !warn, !unwarn, !warns, !warnlimit, !antilink,
// !tagall, !hidetag, !lock, !unlock, !promote, !demote.
// Los usan los admins del grupo y el dueño del bot. Para actuar (borrar mensajes, expulsar, cerrar el grupo...)
// la cuenta del bot debe ser admin del grupo.
import { caja, ok, aviso, sub, dato } from './estilo.js';
import { num, borrarMensaje } from './utiles.js';

export const COMANDOS = new Set(['!mute', '!unmute', '!mutes', '!expulsar', '!warn', '!unwarn', '!warns', '!warnlimit',
  '!antilink', '!tagall', '!hidetag', '!lock', '!unlock', '!promote', '!demote']);

const LINK_GRUPO = /chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i;
const MAX_MIN = 30 * 1440;       // un silencio dura como máximo 30 días
const LIMITE_DEFECTO = 3;        // advertencias antes de expulsar
const POR_MENSAJE = 100;         // menciones por mensaje en !tagall
const MAX_MIEMBROS = 500;

const idsDe = p => [...new Set([p.id, p.lid, p.phoneNumber].filter(Boolean).map(num))];
const esDe = (p, lista) => idsDe(p).some(i => lista.includes(i));
const tiempo = min => {
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), mm = Math.round(min % 60);
  return [d && `${d} d`, h && `${h} h`, (mm || (!d && !h)) && `${mm} min`].filter(Boolean).join(' ');
};

// ---- Se ejecuta con CADA mensaje de un grupo (antes de mirar si es un comando) ----
// Borra los mensajes de quien está silenciado y, si está activo !antilink, los enlaces de otros grupos.
// Devuelve true si el mensaje se debe ignorar.
const metaCache = new Map();
export async function filtrar({ sock, m, chat, g, ids, texto, guardar }) {
  if (!g || m.key.fromMe) return false;
  const borrar = () => borrarMensaje(sock, chat, { id: m.key.id, fromMe: false, participant: m.key.participant }).catch(() => {});

  if (g.mutes) {
    let cambio = false;
    for (const [k, v] of Object.entries(g.mutes)) if (v.hasta && v.hasta <= Date.now()) { delete g.mutes[k]; cambio = true; }
    if (cambio) guardar?.();
    if (Object.values(g.mutes).some(v => v.ids.some(i => ids.includes(i)))) { await borrar(); return true; }
  }

  if (g.antilink && texto && LINK_GRUPO.test(texto)) {
    let meta = metaCache.get(chat);
    if (!meta || Date.now() - meta.t > 60e3) {
      try { meta = { t: Date.now(), datos: await sock.groupMetadata(chat) }; metaCache.set(chat, meta); } catch { return false; }
    }
    const emisor = meta.datos.participants.find(p => esDe(p, ids));
    if (!emisor || emisor.admin) return false;
    await borrar();
    const tgt = { jid: emisor.id, ids: idsDe(emisor) };
    if (g.antilink === 'warn') {
      const r = await sumarAdvertencia({ sock, chat, g, tgt, motivo: 'enlace de otro grupo', guardar });
      await sock.sendMessage(chat, { text: aviso(`Los enlaces de otros grupos no están permitidos.\n${r.texto}`), mentions: [tgt.jid] }).catch(() => {});
    } else {
      await sock.sendMessage(chat, { text: aviso(`@${num(tgt.jid)}, los enlaces de otros grupos no están permitidos aquí.`), mentions: [tgt.jid] }).catch(() => {});
    }
    return true;
  }
  return false;
}

// Cambia el rol o expulsa. WhatsApp no da error si el bot no es admin: devuelve un estado (200 = hecho)
async function cambiarParticipante(sock, chat, jid, accion) {
  const r = await sock.groupParticipantsUpdate(chat, [jid], accion);
  const estado = Array.isArray(r) && r[0]?.status != null ? String(r[0].status) : '200';
  return estado === '200';
}

// Suma una advertencia; al llegar al límite expulsa (si el bot es admin)
async function sumarAdvertencia({ sock, chat, g, tgt, motivo, guardar }) {
  g.warns ||= {};
  const w = (g.warns[tgt.ids[0]] ||= { ids: tgt.ids, n: 0 });
  w.ids = tgt.ids; w.n++;
  const limite = g.warnlimit || LIMITE_DEFECTO;
  let texto = `@${num(tgt.jid)}: advertencia ${w.n}/${limite}${motivo ? ` (${motivo})` : ''}.`;
  let expulsado = false;
  if (w.n >= limite) {
    const hecho = await cambiarParticipante(sock, chat, tgt.jid, 'remove').catch(() => false);
    if (hecho) { delete g.warns[tgt.ids[0]]; expulsado = true; texto += ' Llegó al límite y fue expulsado.'; }
    else texto += ' Llegó al límite, pero no pude expulsarlo: necesito ser admin del grupo.';
  }
  guardar?.();
  return { texto, expulsado };
}

// ctx: { cmd, partes, raw, msg, m, sock, chat, esGrupo, ids, esDueno, responder, misIds, g, guardar }
export async function manejar(ctx) {
  const { cmd, partes, msg, m, sock, chat, esGrupo, ids, esDueno, responder, misIds, g, guardar } = ctx;
  if (!COMANDOS.has(cmd)) return false;
  if (!esGrupo) { await responder(aviso('Este comando se usa dentro de un grupo.')); return true; }

  const meta = await sock.groupMetadata(chat);
  const yoAdmin = !!meta.participants.find(p => esDe(p, misIds))?.admin;
  const emisorAdmin = esDueno || !!meta.participants.find(p => esDe(p, ids))?.admin;
  if (!emisorAdmin) { await responder(aviso('Solo los admins del grupo pueden usar este comando.')); return true; }
  const necesitoAdmin = accion => responder(aviso(`Necesito ser admin del grupo para ${accion}.`));

  // Persona a la que va dirigido: mención o mensaje al que se responde
  const objetivo = () => {
    const c = msg?.extendedTextMessage?.contextInfo;
    const jid = c?.mentionedJid?.[0] || (c?.quotedMessage ? c.participant : null);
    if (!jid) return null;
    const n = num(jid);
    const p = meta.participants.find(x => idsDe(x).includes(n));
    return p
      ? { jid: p.id, ids: idsDe(p), admin: !!p.admin, esBot: esDe(p, misIds) }
      : { jid, ids: [n], admin: false, esBot: misIds.includes(n) };
  };
  const pedirObjetivo = async uso => {
    const t = objetivo();
    if (!t) await responder(aviso(`Menciona a la persona o responde a su mensaje.\nUso: ${uso}`));
    return t;
  };
  // Protege a los admins y al bot de las sanciones
  const protegido = async (t, verbo) => {
    if (t.esBot) { await responder(aviso(`No puedo ${verbo} a la cuenta del bot.`)); return true; }
    if (t.admin) { await responder(aviso(`No puedo ${verbo} a un admin del grupo.`)); return true; }
    return false;
  };
  const arg = partes.slice(1).filter(x => !x.startsWith('@')).join(' ').trim();

  // ---- !mute [@usuario o respondiendo] [minutos|2h|1d] ----
  if (cmd === '!mute') {
    const t = await pedirObjetivo('!mute @usuario 30  (sin tiempo = hasta !unmute)');
    if (!t || await protegido(t, 'silenciar')) return true;
    const x = partes.slice(1).find(w => /^\d+[mhd]?$/i.test(w));
    let min = 0;
    if (x) { const n = parseInt(x, 10), u = x.slice(-1).toLowerCase(); min = u === 'h' ? n * 60 : u === 'd' ? n * 1440 : n; }
    if (x && (min < 1 || min > MAX_MIN)) { await responder(aviso('El tiempo va de 1 minuto a 30 días. Ej.: 30, 2h, 1d.')); return true; }
    g.mutes ||= {};
    g.mutes[t.ids[0]] = { ids: t.ids, hasta: min ? Date.now() + min * 60e3 : 0, por: ids[0] || '' };
    guardar?.();
    await responder(ok(`Silenciado: @${num(t.jid)} ${min ? `por ${tiempo(min)}` : 'hasta que lo quites con !unmute'}`)
      + (yoAdmin ? '' : `\n${sub('Para borrar sus mensajes necesito ser admin del grupo.')}`), [t.jid]);
    return true;
  }

  // ---- !unmute [@usuario o respondiendo] | !unmute all ----
  if (cmd === '!unmute') {
    if (/^(all|todos)$/i.test(arg)) {
      const n = Object.keys(g.mutes || {}).length;
      g.mutes = {}; guardar?.();
      await responder(n ? ok(`Se quitó el silencio a ${n} persona(s).`) : aviso('Nadie está silenciado.'));
      return true;
    }
    const t = await pedirObjetivo('!unmute @usuario   o   !unmute all');
    if (!t) return true;
    const k = Object.keys(g.mutes || {}).find(c => g.mutes[c].ids.some(i => t.ids.includes(i)));
    if (!k) { await responder(aviso('Esa persona no está silenciada.')); return true; }
    delete g.mutes[k]; guardar?.();
    await responder(ok(`Ya puede escribir: @${num(t.jid)}`), [t.jid]);
    return true;
  }

  // ---- !mutes ----
  if (cmd === '!mutes') {
    const lista = Object.values(g.mutes || {}).filter(v => !v.hasta || v.hasta > Date.now());
    if (!lista.length) { await responder(aviso('Nadie está silenciado en este grupo.')); return true; }
    const nombres = lista.map(v => meta.participants.find(p => idsDe(p).some(i => v.ids.includes(i)))?.id || `${v.ids[0]}@s.whatsapp.net`);
    await responder(caja('Silenciados', lista.flatMap((v, i) => [`✧ @${num(nombres[i])}`, sub(v.hasta ? `quedan ${tiempo(Math.ceil((v.hasta - Date.now()) / 60e3))}` : 'hasta que se use !unmute')]),
      `${lista.length} persona(s)`), nombres);
    return true;
  }

  // ---- !expulsar [@usuario o respondiendo] ----
  if (cmd === '!expulsar') {
    const t = await pedirObjetivo('!expulsar @usuario');
    if (!t || await protegido(t, 'expulsar')) return true;
    if (!yoAdmin) { await necesitoAdmin('expulsar a alguien'); return true; }
    if (!await cambiarParticipante(sock, chat, t.jid, 'remove')) { await responder(aviso('No pude expulsar a esa persona.')); return true; }
    await responder(ok(`Expulsado: @${num(t.jid)}`), [t.jid]);
    return true;
  }

  // ---- !warn [@usuario o respondiendo] [motivo] ----
  if (cmd === '!warn') {
    const t = await pedirObjetivo('!warn @usuario motivo');
    if (!t || await protegido(t, 'advertir')) return true;
    const r = await sumarAdvertencia({ sock, chat, g, tgt: t, motivo: arg.slice(0, 80), guardar });
    await responder(r.expulsado ? ok(r.texto) : aviso(r.texto), [t.jid]);
    return true;
  }

  // ---- !unwarn [@usuario o respondiendo] ----
  if (cmd === '!unwarn') {
    const t = await pedirObjetivo('!unwarn @usuario');
    if (!t) return true;
    const k = Object.keys(g.warns || {}).find(c => g.warns[c].ids.some(i => t.ids.includes(i)));
    if (!k) { await responder(aviso('Esa persona no tiene advertencias.')); return true; }
    g.warns[k].n--;
    const quedan = g.warns[k].n;
    if (quedan <= 0) delete g.warns[k];
    guardar?.();
    await responder(ok(`@${num(t.jid)} ahora tiene ${Math.max(0, quedan)}/${g.warnlimit || LIMITE_DEFECTO} advertencia(s).`), [t.jid]);
    return true;
  }

  // ---- !warns [@usuario]: sin mencionar, las de todo el grupo ----
  if (cmd === '!warns') {
    const limite = g.warnlimit || LIMITE_DEFECTO;
    const t = objetivo();
    if (t) {
      const w = Object.values(g.warns || {}).find(x => x.ids.some(i => t.ids.includes(i)));
      await responder(caja('Advertencias', [dato('persona', `@${num(t.jid)}`), dato('advertencias', `${w?.n || 0}/${limite}`)]), [t.jid]);
      return true;
    }
    const lista = Object.values(g.warns || {}).filter(x => x.n > 0);
    if (!lista.length) { await responder(aviso('Nadie tiene advertencias en este grupo.')); return true; }
    const jids = lista.map(w => meta.participants.find(p => idsDe(p).some(i => w.ids.includes(i)))?.id || `${w.ids[0]}@s.whatsapp.net`);
    await responder(caja('Advertencias', lista.flatMap((w, i) => [`✧ @${num(jids[i])}`, sub(`${w.n}/${limite}`)]), `Límite: ${limite} · !warnlimit <número> lo cambia`), jids);
    return true;
  }

  // ---- !warnlimit <1-10> ----
  if (cmd === '!warnlimit') {
    const n = Number(arg);
    if (!arg) { await responder(caja('Límite de advertencias', [dato('actual', g.warnlimit || LIMITE_DEFECTO)], 'Cambia con !warnlimit <1-10>')); return true; }
    if (!Number.isInteger(n) || n < 1 || n > 10) { await responder(aviso('Escribe un número del 1 al 10.')); return true; }
    g.warnlimit = n; guardar?.();
    await responder(ok(`Se expulsa al llegar a ${n} advertencia(s).`));
    return true;
  }

  // ---- !antilink on|off|warn ----
  if (cmd === '!antilink') {
    const v = arg.toLowerCase();
    if (!['on', 'off', 'warn'].includes(v)) {
      await responder(caja('Antilink', [dato('estado', g.antilink === 'warn' ? 'borra y advierte' : g.antilink ? 'borra' : 'apagado'), '',
        sub('on: borra los enlaces de otros grupos'), sub('warn: los borra y suma una advertencia'), sub('off: apagado')], 'Uso: !antilink on|off|warn'));
      return true;
    }
    g.antilink = v === 'off' ? false : v === 'warn' ? 'warn' : true;
    guardar?.();
    await responder(ok(`Antilink: ${v === 'off' ? 'apagado' : v === 'warn' ? 'borra el enlace y suma una advertencia' : 'borra los enlaces de otros grupos'}`)
      + (v !== 'off' && !yoAdmin ? `\n${sub('Para borrar mensajes necesito ser admin del grupo.')}` : ''));
    return true;
  }

  // ---- !tagall [mensaje] / !hidetag <texto> ----
  if (cmd === '!tagall' || cmd === '!hidetag') {
    const todos = meta.participants.slice(0, MAX_MIEMBROS).map(p => p.id);
    if (cmd === '!hidetag') {
      if (!arg) { await responder(aviso('Uso: !hidetag <texto>  (menciona a todos sin mostrar la lista)')); return true; }
      await sock.sendMessage(chat, { text: arg, mentions: todos });
      await borrarMensaje(sock, chat, m.key).catch(() => {});
      return true;
    }
    for (let i = 0; i < todos.length; i += POR_MENSAJE) {
      const grupo = todos.slice(i, i + POR_MENSAJE);
      const cabecera = i === 0 ? `${arg || 'Atención'}\n\n` : '';
      await sock.sendMessage(chat, { text: cabecera + grupo.map(j => `✧ @${num(j)}`).join('\n'), mentions: grupo });
    }
    return true;
  }

  // ---- !lock / !unlock: solo admins pueden escribir ----
  if (cmd === '!lock' || cmd === '!unlock') {
    if (!yoAdmin) { await necesitoAdmin('cerrar o abrir el grupo'); return true; }
    await sock.groupSettingUpdate(chat, cmd === '!lock' ? 'announcement' : 'not_announcement');
    await responder(ok(cmd === '!lock' ? 'Grupo cerrado: solo los admins pueden escribir.' : 'Grupo abierto: todos pueden escribir.'));
    return true;
  }

  // ---- !promote / !demote [@usuario o respondiendo] ----
  if (cmd === '!promote' || cmd === '!demote') {
    const t = await pedirObjetivo(`${cmd} @usuario`);
    if (!t) return true;
    if (!yoAdmin) { await necesitoAdmin('cambiar los admins'); return true; }
    if (cmd === '!promote') {
      if (t.admin) { await responder(aviso('Esa persona ya es admin.')); return true; }
      if (!await cambiarParticipante(sock, chat, t.jid, 'promote')) { await responder(aviso('No pude hacerla admin.')); return true; }
      await responder(ok(`Ahora es admin: @${num(t.jid)}`), [t.jid]);
    } else {
      if (t.esBot) { await responder(aviso('No puedo quitar el admin a la cuenta del bot.')); return true; }
      if (!t.admin) { await responder(aviso('Esa persona no es admin.')); return true; }
      if (!await cambiarParticipante(sock, chat, t.jid, 'demote')) { await responder(aviso('No pude quitarle el admin.')); return true; }
      await responder(ok(`Ya no es admin: @${num(t.jid)}`), [t.jid]);
    }
    return true;
  }

  return false;
}
