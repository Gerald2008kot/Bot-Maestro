// Descargas de audio y video: YouTube, TikTok, Facebook, Instagram, X/Twitter y otros sitios conocidos.
// Usa yt-dlp (programa aparte) y ffmpeg; no necesita paquetes de npm nuevos. Ver INSTALAR.md.
//   !ytaudio <enlace>   !ytvideo <enlace>   !ytbuscar <texto>   !ytlist <texto>
//   !tt <enlace>   !ttaudio <enlace>   !fb <enlace>   !ig <enlace>   !tw <enlace>   !dlvideo <enlace>   !dlaudio <enlace>
//   !dlcheck (solo el dueño): revisa yt-dlp, ffmpeg, cookies y si YouTube responde. Si YouTube no deja descargar: GUIA-YOUTUBE.md
//   !ytcookies (solo el dueño): guarda el archivo de cookies de YouTube que le envíes por WhatsApp (sin tocar el servidor)
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { caja, ok, aviso, sub, dato } from './estilo.js';
import { conTemporal, ejecutar, ffmpegBin } from './medios.js';
import { borrarMensaje } from './utiles.js';

// Se leen al usarse, así se pueden cambiar en el .env sin tocar el código
const entero = (v, def) => (Number(v) > 0 ? Number(v) : def);
// Si no pones YTDLP_COOKIES en el .env, se usa cookies-youtube.txt en la carpeta del bot (lo crea !ytcookies)
const RUTA_COOKIES_DEFECTO = () => path.join(process.cwd(), 'cookies-youtube.txt');
const rutaCookies = () => (process.env.YTDLP_COOKIES || '').trim() || RUTA_COOKIES_DEFECTO();
const ajustes = () => ({
  bin: (process.env.YTDLP_PATH || 'yt-dlp').trim(),
  cookies: (process.env.YTDLP_COOKIES || '').trim() || (fs.existsSync(RUTA_COOKIES_DEFECTO()) ? RUTA_COOKIES_DEFECTO() : ''),
  respaldoSoundcloud: process.env.YT_RESPALDO_SOUNDCLOUD !== '0',
  proxy: (process.env.YTDLP_PROXY || '').trim(),
  jsRuntime: (process.env.YTDLP_JS_RUNTIME ?? 'node').trim(),
  maxMB: entero(process.env.DL_MAX_MB, 50),
  minAudio: entero(process.env.DL_MAX_MIN_AUDIO, 20),
  minVideo: entero(process.env.DL_MAX_MIN_VIDEO, 10),
  paralelos: entero(process.env.DL_PARALELOS, 2),
  esperaSeg: entero(process.env.DL_ESPERA_SEG, 20),
});

// Solo se descargan enlaces de estos sitios (evita que alguien use el bot para pedir direcciones internas del servidor)
const YT = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];
const TT = ['tiktok.com'];
const FB = ['facebook.com', 'fb.watch', 'fb.com'];
const IG = ['instagram.com'];
const TW = ['twitter.com', 'x.com'];
const OTROS = ['reddit.com', 'redd.it', 'vimeo.com', 'soundcloud.com', 'dailymotion.com', 'twitch.tv', 'streamable.com', 'pinterest.com', 'pin.it'];
const TODOS = [...YT, ...TT, ...FB, ...IG, ...TW, ...OTROS];
export const SITIOS_TODOS = TODOS;

const CMD = {
  '!ytaudio': { modo: 'audio', sitios: YT, nombre: 'YouTube' }, '!ytvideo': { modo: 'video', sitios: YT, nombre: 'YouTube' },
  '!tt': { modo: 'video', sitios: TT, nombre: 'TikTok' }, '!ttaudio': { modo: 'audio', sitios: TT, nombre: 'TikTok' },
  '!fb': { modo: 'video', sitios: FB, nombre: 'Facebook' }, '!ig': { modo: 'video', sitios: IG, nombre: 'Instagram' },
  '!tw': { modo: 'video', sitios: TW, nombre: 'X (Twitter)' },
  '!dlvideo': { modo: 'video', sitios: TODOS, nombre: 'ese sitio' }, '!dlaudio': { modo: 'audio', sitios: TODOS, nombre: 'ese sitio' },
};
export const COMANDOS = new Set([...Object.keys(CMD), '!ytbuscar', '!ytlist', '!dlcheck', '!ytcookies']);

class ErrorDl extends Error {
  constructor(mensaje, { bloqueo = false } = {}) { super(mensaje); this.bloqueo = bloqueo; } // bloqueo: YouTube no deja (cookies, JavaScript...)
}
export { ErrorDl as ErrorDescarga };

export function hostPermitido(texto, sitios) {
  let u;
  try { u = new URL(texto); } catch { return false; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  return sitios.some(d => h === d || h.endsWith('.' + d));
}

// El enlace puede ir en el comando o en el mensaje al que se responde
export function enlaceDe(partes, msg) {
  const q = msg?.extendedTextMessage?.contextInfo?.quotedMessage;
  const citado = q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption || '';
  const re = /https?:\/\/[^\s<>"']+/i;
  const hallado = (partes.slice(1).join(' ').match(re) || citado.match(re) || [])[0];
  return hallado ? hallado.replace(/[).,;!?]+$/, '') : null;
}

// ---- Cola: pocas descargas a la vez para no saturar el servidor ----
let activos = 0;   // descargas ejecutándose
let enCurso = 0;   // descargas aceptadas (ejecutándose o esperando turno)
const cola = [];
async function turno(fn) {
  while (activos >= ajustes().paralelos) await new Promise(r => cola.push(r));
  activos++;
  try { return await fn(); } finally { activos--; cola.shift()?.(); }
}
const enEspera = new Map();
function esperar(clave, seg) {
  const falta = seg * 1000 - (Date.now() - (enEspera.get(clave) || 0));
  if (falta > 0) return Math.ceil(falta / 1000);
  enEspera.set(clave, Date.now());
  return 0;
}

// Dónde está el programa (en la ruta indicada o en el PATH), aunque no tenga permiso de ejecución
export function buscarBinario(bin) {
  if (bin.includes('/')) return fs.existsSync(bin) ? bin : null;
  for (const d of (process.env.PATH || '').split(':').filter(Boolean)) {
    const ruta = path.join(d, bin);
    try { if (fs.statSync(ruta).isFile()) return ruta; } catch {}
  }
  return null;
}
const esScriptPython = ruta => {
  try {
    const fd = fs.openSync(ruta, 'r'); const b = Buffer.alloc(120); fs.readSync(fd, b, 0, 120, 0); fs.closeSync(fd);
    return /^#!.*python/.test(b.toString('latin1'));
  } catch { return false; }
};
const mensajePermiso = ruta => ruta
  ? `yt-dlp existe (${ruta}) pero el bot no tiene permiso para ejecutarlo. El dueño debe ejecutar en el servidor: sudo chmod a+rx ${ruta}`
  : 'El bot no puede ejecutar yt-dlp (permiso denegado). Ejecuta en el servidor: sudo chmod a+rx $(which yt-dlp)';

function correr(args, opciones = {}) { return lanzar(ajustes().bin, args, opciones, true); }

function lanzar(bin, args, opciones = {}, permitirPython = true) {
  const { timeoutMs = 240000, maxSalida = 20000 } = opciones;
  return new Promise((res, rej) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { out = (out + d).slice(-maxSalida); });
    p.stderr.on('data', d => { err = (err + d).slice(-20000); });
    const corte = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    let fallo = false; // si no se pudo ni arrancar, Node igual emite "close" con un código negativo: se ignora
    p.on('error', e => {
      clearTimeout(corte);
      fallo = true;
      if (e.code === 'ENOENT') return rej(new ErrorDl('yt-dlp no está instalado en el servidor (mira INSTALAR.md).'));
      if (e.code === 'EACCES' || e.code === 'ENOEXEC') {
        const ruta = buscarBinario(bin);
        // yt-dlp en su versión de Python sin permiso de ejecución: se puede correr con python3
        if (permitirPython && ruta && esScriptPython(ruta)) return lanzar('python3', [ruta, ...args], opciones, false).then(res, rej);
        return rej(new ErrorDl(mensajePermiso(ruta)));
      }
      rej(e);
    });
    p.on('close', code => { clearTimeout(corte); if (!fallo) res({ code, out, err }); });
  });
}

// YouTube exige que yt-dlp resuelva un desafío con un entorno de JavaScript (Node, que ya tienes). Las versiones
// nuevas de yt-dlp lo piden con --js-runtimes; se comprueba una vez si tu versión lo entiende.
let soporteJs = { bin: null, valor: false };
async function soportaJsRuntimes() {
  const bin = ajustes().bin;
  if (soporteJs.bin === bin) return soporteJs.valor;
  let valor = false;
  try { valor = /--js-runtimes/.test((await correr(['--help'], { timeoutMs: 20000, maxSalida: 600000 })).out); } catch {}
  soporteJs = { bin, valor };
  return valor;
}

// Qué hay en un archivo de cookies (formato Netscape). Las HttpOnly empiezan con "#HttpOnly_" y también cuentan.
export function analizarCookies(texto) {
  const filas = String(texto).split('\n').map(l => l.replace(/\r$/, ''))
    .filter(l => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')) && l.split('\t').length >= 7);
  const yt = filas.filter(l => /(youtube|google)\.com/.test(l.split('\t')[0]));
  const nombres = new Set(yt.map(l => l.split('\t')[5]));
  return { total: filas.length, yt: yt.length, sesion: ['SID', '__Secure-1PSID', '__Secure-3PSID', 'LOGIN_INFO'].some(n => nombres.has(n)) };
}

// yt-dlp renueva las cookies mientras las usa y guarda el resultado en el archivo. Para que dos descargas a la vez no se
// pisen, cada una trabaja con una COPIA y al terminar se actualiza el archivo original (solo si la copia sigue válida).
function sincronizarCookies(copia, original) {
  try {
    const nuevo = fs.readFileSync(copia, 'utf8');
    const viejo = fs.readFileSync(original, 'utf8');
    if (nuevo === viejo) return;
    const n = analizarCookies(nuevo), v = analizarCookies(viejo);
    if (!n.sesion || n.yt < Math.ceil(v.yt / 2)) return; // nunca se reemplaza por algo vacío o sin sesión
    const tmp = `${original}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, nuevo, { mode: 0o600 });
    fs.renameSync(tmp, original);
  } catch {}
}

function prepararCookies(dir) {
  const a = ajustes();
  if (!a.cookies) return { args: [], terminar() {} };
  const copia = path.join(dir, 'cookies.txt');
  try { fs.copyFileSync(a.cookies, copia); } catch { return { args: ['--cookies', a.cookies], terminar() {} }; }
  return { args: ['--cookies', copia], terminar: () => sincronizarCookies(copia, a.cookies) };
}

// Opciones comunes de yt-dlp: cookies (copia), proxy y entorno de JavaScript. terminar() guarda las cookies renovadas.
async function argsComunes(dir) {
  const a = ajustes();
  const jsOff = !a.jsRuntime || /^(none|no|off)$/i.test(a.jsRuntime);
  const runtime = a.jsRuntime === 'node' ? `node:${process.execPath}` : a.jsRuntime;
  const cookies = prepararCookies(dir);
  return {
    args: [
      ...cookies.args,
      ...(a.proxy ? ['--proxy', a.proxy] : []),
      ...(!jsOff && await soportaJsRuntimes() ? ['--js-runtimes', runtime] : []),
    ],
    terminar: cookies.terminar,
  };
}

async function baseArgs(dir) {
  const a = ajustes();
  const comunes = await argsComunes(dir);
  return {
    args: ['--ignore-config', '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--retries', '2',
      '--max-filesize', `${a.maxMB}M`, ...comunes.args],
    terminar: comunes.terminar,
  };
}

function errorDe(r, modo, minutosMax) {
  const t = `${r.err}\n${r.out}`;
  const a = ajustes();
  if (/does not pass filter/i.test(t)) return new ErrorDl(`Solo descargo ${modo === 'audio' ? 'audios' : 'videos'} de hasta ${minutosMax ?? (modo === 'audio' ? a.minAudio : a.minVideo)} minutos (y que no sean en vivo).`);
  if (/larger than max-filesize|File is larger/i.test(t)) return new ErrorDl(`El archivo supera el máximo de ${a.maxMB} MB.`);
  if (/JavaScript runtime|n challenge|nsig|Signature solving|challenge solving/i.test(t)) return new ErrorDl('yt-dlp no pudo resolver el desafío de YouTube. El dueño debe actualizarlo (sudo yt-dlp -U) y revisar con !dlcheck.', { bloqueo: true });
  if (/Sign in to confirm|not a bot|--cookies|cookies are no longer valid/i.test(t)) return new ErrorDl('YouTube no deja descargar desde este servidor (pide verificación). El dueño debe configurar las cookies: mira GUIA-YOUTUBE.md y usa !dlcheck.', { bloqueo: true });
  if (/Requested format is not available|No video formats/i.test(t) && /youtube/i.test(t)) return new ErrorDl('YouTube no entregó un formato descargable. Suele pasar cuando falta actualizar yt-dlp o poner cookies (GUIA-YOUTUBE.md).', { bloqueo: true });
  if (/Private video|Video unavailable|has been removed|is not available|unavailable/i.test(t)) return new ErrorDl('El video no está disponible o es privado.');
  if (/Unsupported URL/i.test(t)) return new ErrorDl('Ese enlace no es compatible.');
  if (/HTTP Error 429|Too Many Requests/i.test(t)) return new ErrorDl('Ese sitio está recibiendo demasiadas solicitudes ahora. Prueba más tarde.');
  if (/login required|rate-limit reached|requiring login|empty media response/i.test(t)) return new ErrorDl('Ese sitio pide iniciar sesión para ver el contenido (puede ser privado).');
  if (/No video formats found|There is no video in this post/i.test(t)) return new ErrorDl('Ese enlace no tiene un video para descargar.');
  if (/not available in your country|geo.?restrict/i.test(t)) return new ErrorDl('Ese contenido está bloqueado en la región del servidor.');
  return new ErrorDl('No pude descargarlo. Revisa el enlace o inténtalo más tarde.');
}

// Si YouTube bloquea, se prueban otros "clientes" de YouTube que suelen funcionar SIN iniciar sesión (YT_CLIENTES en el .env;
// "none" lo desactiva). Así muchas veces no hacen falta cookies.
export const clientesAlternativos = () => {
  const v = (process.env.YT_CLIENTES ?? 'android_vr,tv,mweb').trim();
  if (!v || /^(none|no|off)$/i.test(v)) return [];
  return v.split(',').map(x => x.trim()).filter(x => /^[a-z0-9_]+$/i.test(x));
};
const esYoutube = entrada => /^ytsearch/.test(entrada) || hostPermitido(entrada, YT);
const conCliente = c => ['--extractor-args', `youtube:player_client=${c}`];

const minutos = s => (Number.isFinite(Number(s)) && Number(s) > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

// entrada: un enlace, o "ytsearch5:texto" para buscar (baja el primer resultado que cumpla los límites)
async function descargar(entrada, modo, buscando = false, { minMax, alturaMax } = {}) {
  const a = ajustes();
  const minutosMax = minMax ?? (modo === 'audio' ? a.minAudio : a.minVideo);
  const altura = alturaMax ?? 720;
  return conTemporal(async dir => {
    const construir = async extra => {
      const base = await baseArgs(dir);
      return { base, args: [...base.args, ...extra,
      '--match-filter', `!is_live & duration<=?${minutosMax * 60}`,
      '--no-simulate', '--print', 'before_dl:%(title)s\t%(duration)s\t%(uploader)s',
      '-o', path.join(dir, '%(id)s.%(ext)s'),
      ...(modo === 'audio'
        ? ['-x', '--audio-format', 'mp3', '--audio-quality', '5']
        : ['-f', `bv*[height<=${altura}]+ba/b[height<=${altura}]/b`, '-S', 'vcodec:h264,res,acodec:m4a', '--merge-output-format', 'mp4']),
      ...(buscando ? ['--max-downloads', '1'] : []),
      '--', entrada] };
    };
    const ext = modo === 'audio' ? '.mp3' : '.mp4';
    const intentar = async extra => {
      const { base, args } = await construir(extra);
      let r;
      try { r = await correr(args); } finally { base.terminar(); }
      const f = fs.readdirSync(dir).filter(x => !/\.(part|ytdl|temp)$/i.test(x)).find(x => x.toLowerCase().endsWith(ext));
      return { r, f };
    };
    let { r, f } = await intentar([]);
    if (!f && esYoutube(entrada) && errorDe(r, modo, minutosMax).bloqueo) {
      for (const c of clientesAlternativos()) { // YouTube no deja con el cliente normal: se prueban los demás
        ({ r, f } = await intentar(conCliente(c)));
        if (f) break;
      }
    }
    if (!f) throw errorDe(r, modo, minutosMax);
    const ruta = path.join(dir, f);
    const bytes = fs.statSync(ruta).size;
    if (bytes > a.maxMB * 1048576) throw new ErrorDl(`El archivo pesa ${(bytes / 1048576).toFixed(0)} MB y el máximo es ${a.maxMB} MB.`);
    const linea = r.out.split('\n').map(x => x.trim()).filter(x => x.includes('\t')).pop() || '';
    const [titulo, duracion, autor] = linea.split('\t');
    return { buffer: fs.readFileSync(ruta), titulo: (titulo && titulo !== 'NA' ? titulo : 'Sin título').slice(0, 120), duracion: Number(duracion), autor: autor && autor !== 'NA' ? autor : '' };
  });
}

// ---- Respaldo de SoundCloud: solo se acepta un resultado que de verdad se parezca a lo pedido ----
const VACIAS = new Set(['de', 'la', 'el', 'los', 'las', 'y', 'the', 'a', 'an', 'of', 'and', 'feat', 'ft', 'official', 'oficial', 'video', 'audio', 'lyrics', 'letra', 'mp3', 'music', 'musica', 'con', 'en', 'por', 'para', 'un', 'una']);
const normalizarTexto = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); // NFKD también convierte letras decorativas (𝐌, Ａ) en normales
const palabrasDe = s => normalizarTexto(s).split(/[^\p{L}\p{N}]+/u).filter(w => w && (w.length > 1 || /[\u3040-\u30ff\u4e00-\u9fff]/.test(w)) && !VACIAS.has(w));
const segundosDe = d => { const m = String(d || '').match(/^(?:(\d+):)?(\d+):(\d+)$/); return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null; };

// filas: [titulo, duración "m:ss", canal, enlace]. Devuelve la mejor o null si ninguna es fiable.
export function mejorCoincidencia(texto, filas) {
  const q = [...new Set(palabrasDe(texto))];
  if (!q.length) return null;
  const necesarias = q.length <= 2 ? q.length : Math.ceil(q.length * 0.6); // con pocas palabras deben estar todas
  const pideLargo = /\b(mix|hora|horas|hour|live|en vivo|completo|full|album|álbum)\b/i.test(texto);
  let mejor = null;
  for (const [titulo, dur, canal, url] of filas) {
    const t = palabrasDe(`${titulo} ${canal}`);
    const aciertos = q.filter(w => t.includes(w) || (w.length >= 4 && t.some(x => x.includes(w)))).length;
    if (aciertos < necesarias) continue;
    const s = segundosDe(dur);
    if (s !== null && !pideLargo && (s > 480 || s < 45)) continue; // más de 8 min o menos de 45 s: casi seguro no es la canción
    const puntaje = aciertos / q.length + (s === null ? 0 : -Math.abs(s - 210) / 600); // entre iguales, la más cercana a 3:30
    if (!mejor || puntaje > mejor.puntaje) mejor = { titulo, dur, canal, url, puntaje };
  }
  return mejor;
}

async function descargarDeSoundcloud(texto) {
  const filas = await buscarLista(texto, 'scsearch10');
  const mejor = mejorCoincidencia(texto, filas);
  if (!mejor) throw new ErrorDl('YouTube no está disponible desde este servidor y en SoundCloud no encontré una coincidencia fiable. Prueba con un enlace de SoundCloud (!dlaudio <enlace>) o inténtalo más tarde.');
  return await descargar(mejor.url, 'audio');
}

async function buscarLista(texto, prefijo = 'ytsearch5') {
  return conTemporal(async dir => {
    const comunes = await argsComunes(dir);
    let r;
    try {
      r = await correr(['--ignore-config', '--no-warnings', '--flat-playlist', '--socket-timeout', '20', ...comunes.args,
        '--print', '%(title)s\t%(duration_string)s\t%(uploader)s\t%(webpage_url,url)s', '--', `${prefijo}:${texto}`], { timeoutMs: 60000 });
    } finally { comunes.terminar(); }
    const filas = r.out.split('\n').map(x => x.trim().split('\t')).filter(x => x.length >= 4 && /^https?:\/\//.test(x[3]));
    if (!filas.length) throw errorDe(r, 'video');
    return filas;
  });
}

// Para crear un sticker a partir de un enlace (!sc <enlace>, !saudio <enlace>): baja el video (hasta 3 minutos, 480p)
export async function bajarVideoParaSticker(url, ids = []) {
  const a = ajustes();
  if (!hostPermitido(url, TODOS)) throw new ErrorDl('Ese sitio no está en la lista que puedo descargar (YouTube, TikTok, Facebook, Instagram, X, Reddit, Vimeo, Twitch, Dailymotion, Streamable, Pinterest).');
  const clave = `dl|${ids[0] || 'sticker'}`;
  const falta = esperar(clave, a.esperaSeg);
  if (falta) throw new ErrorDl(`Espera ${falta} s para pedir otra descarga.`);
  enCurso++;
  try { return await turno(() => descargar(url, 'video', false, { minMax: 3, alturaMax: 480 })); }
  catch (e) { enEspera.delete(clave); throw e; }
  finally { enCurso--; }
}

const ficha = (d, tipo) => [`✧ ${d.titulo}`, sub([minutos(d.duracion), d.autor, tipo].filter(Boolean).join(' · '))];

const hace = ms => { const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5); return d >= 1 ? `${d} día(s)` : `${h} hora(s)`; };
const VIDEO_PRUEBA = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'; // un video corto y estable de YouTube

// Prueba YouTube de verdad (resuelve un video, no solo la búsqueda). Devuelve { ok, cliente, error }
async function probarYoutube() {
  const intento = extra => conTemporal(async dir => {
    const comunes = await argsComunes(dir);
    try {
      return await correr(['--ignore-config', '--no-warnings', '--socket-timeout', '20', ...comunes.args, ...extra,
        '--print', '%(title)s', '--', VIDEO_PRUEBA], { timeoutMs: 60000 });
    } finally { comunes.terminar(); }
  });
  let r = await intento([]);
  if (r.out.trim()) return { ok: true, cliente: null };
  const error = errorDe(r, 'video');
  if (error.bloqueo) {
    for (const c of clientesAlternativos()) {
      r = await intento(conCliente(c));
      if (r.out.trim()) return { ok: true, cliente: c };
    }
  }
  return { ok: false, error: error.message };
}

// !dlcheck: revisa todo lo que hace falta para descargar y prueba YouTube de verdad
export async function diagnostico() {
  const a = ajustes();
  const f = [];
  const bien = (k, v) => f.push(dato(k, `✓ ${v}`));
  const mal = (k, v) => f.push(dato(k, `✗ ${v}`));

  const ruta = buscarBinario(a.bin);
  if (ruta) {
    try { fs.accessSync(ruta, fs.constants.X_OK); } catch {
      if (esScriptPython(ruta)) f.push(dato('permiso', `sin permiso de ejecución, pero el bot lo corre con python3. Mejor: sudo chmod a+rx ${ruta}`));
      else mal('permiso', `${ruta} no es ejecutable: sudo chmod a+rx ${ruta}`);
    }
  }
  try {
    const v = await correr(['--version'], { timeoutMs: 15000 });
    v.code === 0 ? bien('yt-dlp', v.out.trim().split('\n')[0]) : mal('yt-dlp', 'no responde bien');
  } catch (e) { mal('yt-dlp', e instanceof ErrorDl ? e.message.replace(/^yt-dlp /, '') : e.message); }

  try { (await ejecutar(await ffmpegBin(), ['-version'])).code === 0 ? bien('ffmpeg', 'instalado') : mal('ffmpeg', 'no responde bien'); }
  catch { mal('ffmpeg', 'no está instalado (sudo apt-get install -y ffmpeg)'); }

  if (!a.jsRuntime || /^(none|no|off)$/i.test(a.jsRuntime)) f.push(dato('javascript', 'desactivado (YTDLP_JS_RUNTIME)'));
  else if (await soportaJsRuntimes()) bien('javascript', `yt-dlp usará ${a.jsRuntime === 'node' ? `Node ${process.version}` : a.jsRuntime}`);
  else mal('javascript', 'tu yt-dlp es viejo y no lo entiende: actualízalo con sudo yt-dlp -U');

  if (!a.cookies) f.push(dato('cookies', 'no hay (YouTube a veces las pide: !ytcookies)'));
  else {
    try {
      const st = fs.statSync(a.cookies);
      const an = analizarCookies(fs.readFileSync(a.cookies, 'utf8'));
      let escribible = true;
      try { fs.accessSync(a.cookies, fs.constants.W_OK); } catch { escribible = false; }
      if (!an.yt) mal('cookies', 'el archivo no tiene cookies de YouTube/Google');
      else if (!an.sesion) mal('cookies', `${an.yt} cookies, pero ninguna de sesión iniciada: exporta con la cuenta conectada`);
      else bien('cookies', `${an.yt} cookies de YouTube, archivo de hace ${hace(Date.now() - st.mtimeMs)}`);
      if (an.sesion) escribible ? bien('renovación', 'automática (el bot actualiza el archivo con el uso)') : mal('renovación', 'el archivo no se puede escribir: no se renovará solo (chmod 600 y que sea del usuario del bot)');
    } catch { mal('cookies', 'no puedo leer el archivo de cookies (revisa la ruta y los permisos)'); }
  }

  if (a.proxy) { try { bien('proxy', new URL(a.proxy).host); } catch { mal('proxy', 'YTDLP_PROXY no es una dirección válida'); } }

  try {
    const y = await probarYoutube();
    if (y.ok) bien('youtube', y.cliente ? `responde con el cliente "${y.cliente}" (el bot lo usa solo, sin cookies)` : 'responde y deja descargar');
    else mal('youtube', y.error);
  } catch (e) { mal('youtube', e instanceof ErrorDl ? e.message : 'la prueba falló'); }

  return caja('Diagnóstico de descargas', f, 'Si algo falla en YouTube: GUIA-YOUTUBE.md');
}

// !ytcookies: guarda el archivo de cookies que el dueño envía por WhatsApp (se borra del chat, porque equivale a una sesión)
async function guardarCookies({ msg, m, sock, chat, responder, adjunto, bajar }) {
  const { media, fuente } = adjunto ? adjunto(msg, m) : {};
  if (!media || media.tipo !== 'documentMessage') {
    await responder(aviso('Envía el archivo de cookies (cookies.txt) con el texto !ytcookies, o responde a ese archivo con !ytcookies. Cómo conseguirlo: GUIA-YOUTUBE.md'));
    return;
  }
  if (Number(media.info.fileLength) > 1048576) { await responder(aviso('Ese archivo es demasiado grande para ser un cookies.txt.')); return; }
  const texto = (await bajar(fuente)).toString('utf8');
  if (/^\s*[\[{]/.test(texto)) { await responder(aviso('Ese archivo está en formato JSON. Expórtalo en formato Netscape (cookies.txt).')); return; }
  const an = analizarCookies(texto);
  if (!an.yt) { await responder(aviso('Ese archivo no tiene cookies de YouTube/Google. Exporta las cookies de youtube.com (GUIA-YOUTUBE.md).')); return; }
  if (!an.sesion) { await responder(aviso('Tiene cookies de YouTube, pero ninguna de sesión iniciada. Exporta con la cuenta conectada (GUIA-YOUTUBE.md).')); return; }

  const ruta = rutaCookies();
  try {
    if (fs.existsSync(ruta)) fs.copyFileSync(ruta, `${ruta}.bak`);
    const tmp = `${ruta}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, texto, { mode: 0o600 });
    fs.renameSync(tmp, ruta);
  } catch (e) { await responder(aviso(`No pude guardar las cookies en ${ruta} (${e.code || e.message}). Revisa los permisos de esa carpeta.`)); return; }

  await responder(ok(`Cookies guardadas (${an.yt} de YouTube). Pruébalas con !dlcheck.`)
    + `\n${sub('El bot las renueva solo con el uso: no tendrás que volver a enviarlas salvo que YouTube las invalide.')}`
    + `\n${sub('Voy a borrar el archivo del chat para que no quede ahí.')}`);
  await borrarMensaje(sock, chat, m.key).catch(() => {});
  const c = msg?.extendedTextMessage?.contextInfo;
  if (c?.stanzaId) await borrarMensaje(sock, chat, { id: c.stanzaId, fromMe: true }).catch(() => {});
}

// ctx: { cmd, partes, raw, msg, m, sock, chat, ids, esDueno, responder, adjunto, bajar }
export async function manejar(ctx) {
  const { cmd, partes, msg, m, sock, chat, ids, esDueno, responder } = ctx;
  if (!COMANDOS.has(cmd)) return false;
  const a = ajustes();

  if (cmd === '!dlcheck') {
    await responder(esDueno ? await diagnostico() : aviso('Este comando es solo para el dueño.'));
    return true;
  }
  if (cmd === '!ytcookies') {
    if (!esDueno) await responder(aviso('Este comando es solo para el dueño.'));
    else await guardarCookies(ctx);
    return true;
  }

  const texto = partes.slice(1).join(' ').replace(/\s+/g, ' ').trim();
  const esBusqueda = cmd === '!ytbuscar' || cmd === '!ytlist';
  const def = CMD[cmd];

  // --- Validar lo que escribió ---
  let entrada;
  if (esBusqueda) {
    if (texto.length < 2 || texto.length > 100) {
      await responder(aviso(cmd === '!ytbuscar'
        ? 'Uso: !ytbuscar <texto>\nEj.: !ytbuscar op dandadan (te envío el audio del primer resultado)'
        : 'Uso: !ytlist <texto>\nEj.: !ytlist op dandadan (te muestro 5 resultados)'));
      return true;
    }
    entrada = `ytsearch5:${texto}`;
  } else {
    entrada = enlaceDe(partes, msg);
    if (!entrada) {
      await responder(aviso(`Uso: ${cmd} <enlace>\nTambién puedes responder a un mensaje que tenga el enlace con ${cmd}.`));
      return true;
    }
    if (!hostPermitido(entrada, def.sitios)) {
      await responder(aviso(def.sitios === TODOS
        ? 'Ese sitio no está en la lista que puedo descargar (YouTube, TikTok, Facebook, Instagram, X, Reddit, Vimeo, SoundCloud, Dailymotion, Twitch, Streamable, Pinterest).'
        : `Ese enlace no es de ${def.nombre}.`));
      return true;
    }
  }

  const falta = esperar(`dl|${ids[0] || chat}`, a.esperaSeg);
  if (falta) { await responder(aviso(`Espera ${falta} s para pedir otra descarga.`)); return true; }
  const liberar = () => enEspera.delete(`dl|${ids[0] || chat}`); // un fallo no cuenta para la espera

  // --- !ytlist: solo muestra resultados (si YouTube no deja, los busca en SoundCloud) ---
  if (cmd === '!ytlist') {
    let filas, origen = 'YouTube';
    try {
      try { filas = await turno(() => buscarLista(texto)); }
      catch (e) {
        if (!(e instanceof ErrorDl && e.bloqueo && a.respaldoSoundcloud)) throw e;
        filas = await turno(() => buscarLista(texto, 'scsearch5'));
        origen = 'SoundCloud';
      }
    } catch (e) {
      liberar();
      if (e instanceof ErrorDl) { await responder(aviso(e.message)); return true; }
      throw e;
    }
    await responder(caja(`${origen}: ${texto}`, [
      ...(origen === 'SoundCloud' ? [sub('YouTube no está disponible desde este servidor: busqué en SoundCloud.')] : []),
      ...filas.flatMap(([t, dur, canal, url], i) => [
        `✧ ${i + 1}. ${t}`, sub([dur !== 'NA' ? dur : '', canal !== 'NA' ? canal : ''].filter(Boolean).join(' · ')), sub(url),
      ])], origen === 'SoundCloud' ? 'Descarga con !dlaudio <enlace>' : 'Descarga con !ytaudio <enlace> o !ytvideo <enlace>'));
    return true;
  }

  // --- Descargas ---
  const modo = esBusqueda ? 'audio' : def.modo;
  const delante = enCurso++; // se cuenta de inmediato para avisar bien a quien queda en cola
  let d;
  try {
    await responder(sub(delante >= a.paralelos ? `Descargando... hay ${delante} descarga(s) por delante, espera un momento.` : 'Descargando, espera un momento...'));
    try { d = await turno(() => descargar(entrada, modo, esBusqueda)); }
    catch (e) {
      // YouTube no deja y era una búsqueda: se busca el audio en SoundCloud
      if (!(cmd === '!ytbuscar' && e instanceof ErrorDl && e.bloqueo && a.respaldoSoundcloud)) throw e;
      try { d = await turno(() => descargarDeSoundcloud(texto)); d.respaldo = 'SoundCloud'; }
      catch (e2) { throw e2 instanceof ErrorDl && /coincidencia fiable/.test(e2.message) ? e2 : e; } // si tampoco, se informa el problema
    }
  } catch (e) {
    liberar();
    if (e instanceof ErrorDl) { await responder(aviso(e.message)); return true; }
    throw e;
  } finally { enCurso--; }
  if (modo === 'audio') {
    await responder(caja('Audio', [...ficha(d, 'MP3'), ...(d.respaldo ? [sub(`YouTube no está disponible desde este servidor: lo busqué en ${d.respaldo} (puede no ser la versión exacta).`)] : [])]));
    await sock.sendMessage(chat, { audio: d.buffer, mimetype: 'audio/mpeg', fileName: `${d.titulo}.mp3` }, { quoted: m });
  } else {
    await sock.sendMessage(chat, { video: d.buffer, mimetype: 'video/mp4', caption: ok(d.titulo) + (d.autor ? `\n${sub(d.autor)}` : '') }, { quoted: m });
  }
  return true;
}
