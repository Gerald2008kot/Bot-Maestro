// Gestor de subbots: una sesión de WhatsApp por bot. Arranca, reconecta, apaga y revisa el plan cada cierto tiempo.
// Baileys y el manejador de mensajes llegan por parámetro para poder probarlo sin WhatsApp.
import fs from 'fs';
import path from 'path';

const DIA = 86400e3;
const registrada = c => !!(c && (c.registered || c.me?.id));
const restante = ms => {
  const d = ms - Date.now();
  const dias = Math.floor(d / DIA), horas = Math.floor((d % DIA) / 3600e3);
  return dias ? `${dias} día${dias === 1 ? '' : 's'}` : `${Math.max(horas, 1)} h`;
};

export function crearGestor({ baileys, logger, crearHandler, api, estado, dirBase, max = 10, avisar, marca, log = console.log }) {
  const { makeWASocket, useMultiFileAuthState, DisconnectReason } = baileys;
  const sesiones = new Map();
  const dirDe = id => path.join(dirBase, String(id));
  const dirSesion = id => path.join(dirDe(id), 'sesion');
  const yaRegistrada = id => {
    try { return registrada(JSON.parse(fs.readFileSync(path.join(dirSesion(id), 'creds.json'), 'utf8'))); } catch { return false; }
  };
  const borrarSesion = id => fs.rmSync(dirSesion(id), { recursive: true, force: true });
  const avisarA = (id, texto) => avisar(estado.get(id)?.owner, texto);

  async function conectar(s, op) {
    if (s.detenido) return;
    fs.mkdirSync(dirSesion(s.id), { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(dirSesion(s.id));
    if (s.detenido) return;
    const sock = makeWASocket({ auth: state, logger, markOnlineOnConnect: false, syncFullHistory: false });
    s.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    if (!registrada(state.creds)) {
      if (!op?.numero) { sesiones.delete(s.id); s.estado = 'sin vincular'; try { sock.end(undefined); } catch {} return; }
      s.estado = 'esperando código';
      setTimeout(async () => {
        if (s.detenido || s.sock !== sock) return;
        try { op.alCodigo?.(await sock.requestPairingCode(op.numero)); }
        catch (e) { s.error = e.message; op.alCodigo?.(null, e); }
      }, 3000);
    } else s.estado = 'conectando';

    sock.ev.on('messages.upsert', async ({ messages }) => {
      for (const m of messages) {
        try { await s.handler.manejar(sock, m); }
        catch (e) {
          log(`[bot ${s.id}] Error: ${e.message}`);
          sock.sendMessage(m.key.remoteJid, { text: `Error: ${e.message}` }, { quoted: m }).catch(() => {});
        }
      }
    });

    sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
      if (s.sock !== sock || s.detenido) return;
      if (connection === 'open') {
        s.estado = 'conectado'; s.error = null; s.intentos = 0;
        const primera = op?.alAbrir; op = null;
        primera?.();
      }
      if (connection === 'close') {
        const codigo = lastDisconnect?.error?.output?.statusCode;
        if (codigo === DisconnectReason.loggedOut) {
          borrarSesion(s.id); sesiones.delete(s.id); s.estado = 'sin vincular';
          await avisarA(s.id, 'Se cerró la sesión de WhatsApp de tu bot (se quitó el dispositivo vinculado). Para volver a usarlo envía: !vincular');
          return;
        }
        if (!registrada(sock.authState.creds)) { // el código de vinculación venció o nunca se usó
          borrarSesion(s.id); sesiones.delete(s.id); s.estado = 'sin vincular';
          op?.alFallar?.();
          return;
        }
        s.estado = 'reconectando'; s.error = `desconectado (${codigo ?? 'sin código'})`; s.intentos++;
        s.timer = setTimeout(() => conectar(s, null).catch(e => { s.error = e.message; }), Math.min(3000 * s.intentos, 60000));
      }
    });
  }

  async function iniciar(id, op = {}) {
    const e = estado.get(id);
    if (!e?.token) throw new Error('Falta el token del bot.');
    if (sesiones.has(id)) return sesiones.get(id);
    if (sesiones.size >= max) throw new Error(`El servidor está lleno (${max} bots a la vez). Intenta más tarde o escribe a soporte.`);
    const datos = { id, nombre: e.nombre, prefix: e.prefix || '!', owner: e.owner, ownerName: e.ownerName };
    const s = { id, estado: 'conectando', intentos: 0, error: null, detenido: false, sock: null, timer: null, datos, handler: null };
    s.handler = crearHandler({ dir: dirDe(id), datos, marca });
    sesiones.set(id, s);
    await conectar(s, op);
    return s;
  }

  async function detener(id, { logout = false, borrar = false } = {}) {
    const s = sesiones.get(id);
    if (s) {
      s.detenido = true; clearTimeout(s.timer);
      if (logout) { try { await s.sock?.logout(); } catch {} }
      try { s.sock?.ev.removeAllListeners(); s.sock?.end(undefined); } catch {}
      sesiones.delete(id);
    }
    if (borrar) borrarSesion(id);
  }
  const detenerTodo = () => Promise.all([...sesiones.keys()].map(id => detener(id)));

  const actualizar = (id, p) => { const s = sesiones.get(id); if (s) Object.assign(s.datos, p); };
  const estadoDe = id => sesiones.get(id)?.estado || (yaRegistrada(id) ? 'detenido' : 'sin vincular');
  const errorDe = id => sesiones.get(id)?.error || null;
  const datosDe = id => sesiones.get(id)?.datos || null;

  // Revisa el plan y el token de un bot contra la plataforma
  async function revisarUno(id) {
    const e = estado.get(id);
    if (!e?.token || e.activo === false) return;
    let v;
    try { v = await api.validar(e.token); } catch { return; } // sin conexión con la plataforma: no se toca nada

    if (v.invalido) {
      await detener(id);
      estado.patch(id, { activo: false, token: null });
      await avisarA(id, 'Tu token ya no es válido (puede que hayas generado uno nuevo) y tu bot se detuvo. Envía el nuevo con: !token <token>');
      return;
    }
    const nombre = v.name;
    if (v.estado === 'vencido') {
      await detener(id);
      if (!e.avisos?.vencido && await avisarA(id, `Tu bot "${nombre}" venció y se apagó. Para renovarlo envía !renovar, o canjea un vale con !canjear <vale>.`)) {
        estado.patch(id, { avisos: { ...e.avisos, vencido: true } });
      }
      return;
    }

    // Plan vigente: se actualizan los datos y se reinician los avisos si lo renovaron
    let avisos = e.avisos || {};
    if (avisos.base !== v.expires_at) avisos = { base: v.expires_at };
    estado.patch(id, { nombre, prefix: v.prefix, email: v.email, numero: v.numero, owner: v.owner, ownerName: v.owner_name, expires_at: v.expires_at, avisos });
    actualizar(id, { nombre, prefix: v.prefix, owner: v.owner, ownerName: v.owner_name });

    const dias = (v.expires_at - Date.now()) / DIA;
    const marca = dias <= 1 && !avisos.d1 ? { d1: true, d3: true } : dias <= 3 && dias > 1 && !avisos.d3 ? { d3: true } : null;
    if (marca && await avisarA(id, `Tu bot "${nombre}" vence en ${restante(v.expires_at)}. Para no perder el servicio envía !renovar.`)) {
      estado.patch(id, { avisos: { ...avisos, ...marca } });
    }
    if (!sesiones.has(id) && yaRegistrada(id)) { // lo renovaron o el servidor se reinició
      try { await iniciar(id); } catch (err) { log(`[bot ${id}] No se pudo iniciar: ${err.message}`); }
    }
  }
  async function revisarTodo() {
    for (const id of estado.ids()) await revisarUno(id).catch(err => log(`[bot ${id}] Revisión: ${err.message}`));
  }

  return { iniciar, detener, detenerTodo, actualizar, estadoDe, errorDe, datosDe, yaRegistrada, revisarUno, revisarTodo, activos: () => sesiones.size, max };
}
