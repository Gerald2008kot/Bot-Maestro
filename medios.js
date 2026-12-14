// Utilidades de audio y video con ffmpeg (las usan stickers.js y descargas.js).
// Instalación: sudo apt-get install -y ffmpeg   (o npm install ffmpeg-static)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';

export async function ffmpegBin() {
  try { const m = await import('ffmpeg-static'); return m.default || m; } catch { return 'ffmpeg'; }
}

// Pocas tareas de ffmpeg a la vez (FFMPEG_PARALELOS en el .env, 2 por defecto): varias personas
// creando stickers de video al mismo tiempo no deben saturar el servidor
let activos = 0;
const cola = [];
async function turno(fn) {
  while (activos >= Math.max(1, Number(process.env.FFMPEG_PARALELOS) || 2)) await new Promise(r => cola.push(r));
  activos++;
  try { return await fn(); } finally { activos--; cola.shift()?.(); }
}

// Ejecuta un programa sin shell; devuelve { code, stderr }. Se corta si pasa del tiempo límite.
export function ejecutar(bin, args, opciones = {}) { return turno(() => correr(bin, args, opciones)); }

function correr(bin, args, { timeoutMs = 120000 } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', d => { stderr = (stderr + d).slice(-20000); });
    const corte = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', e => { clearTimeout(corte); rej(e.code === 'ENOENT' ? new Error('No encontré ffmpeg: instálalo con sudo apt-get install -y ffmpeg') : e); });
    p.on('close', code => { clearTimeout(corte); res({ code, stderr }); });
  });
}

// Si el bot se cerró a la mitad de un trabajo, pueden quedar carpetas temporales viejas: se borran al arrancar
export function limpiarTemporales(maxEdadMs = 3600e3) {
  try {
    for (const n of fs.readdirSync(os.tmpdir())) {
      if (!/^(bot-[A-Za-z0-9]{6}|muchibot-sound-[A-Za-z0-9]{6})$/.test(n)) continue;
      const p = path.join(os.tmpdir(), n);
      try { if (Date.now() - fs.statSync(p).mtimeMs > maxEdadMs) fs.rmSync(p, { recursive: true, force: true }); } catch {}
    }
  } catch {}
}
limpiarTemporales();

// Carpeta temporal que se borra siempre al terminar
export async function conTemporal(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const SIN_AUDIO = /matches no streams|does not contain any stream|Output file is empty/i;
const falla = r => new Error('ffmpeg: ' + r.stderr.trim().split('\n').slice(-2).join(' ').slice(0, 200));

// Audio de un video en MP3. Devuelve null si el video no tiene audio.
export async function extraerAudio(video, { maxSeg = 0 } = {}) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.bin'), salida = path.join(dir, 'out.mp3');
    fs.writeFileSync(entrada, video);
    const args = ['-y', '-i', entrada, '-map', '0:a:0', '-vn', ...(maxSeg ? ['-t', String(maxSeg)] : []), '-c:a', 'libmp3lame', '-q:a', '4', salida];
    const r = await ejecutar(await ffmpegBin(), args);
    if (r.code !== 0) { if (SIN_AUDIO.test(r.stderr)) return null; throw falla(r); }
    const out = fs.readFileSync(salida);
    return out.length > 1000 ? out : null;
  });
}

// GIF (de un sticker animado) -> MP4; con audio, se une y el video queda del largo del sticker
export async function gifAMp4(gif, audio = null) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.gif'), pista = path.join(dir, 'in.audio'), salida = path.join(dir, 'out.mp4');
    fs.writeFileSync(entrada, gif);
    if (audio) fs.writeFileSync(pista, audio);
    const args = ['-y', '-i', entrada, ...(audio ? ['-i', pista] : []), '-map', '0:v',
      ...(audio ? ['-map', '1:a', '-c:a', 'aac', '-shortest'] : []),
      '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', salida];
    const r = await ejecutar(await ffmpegBin(), args);
    if (r.code !== 0) throw falla(r);
    return fs.readFileSync(salida);
  });
}

// Imagen fija -> MP4 de unos segundos (para convertir un sticker no animado en video)
export async function imagenAMp4(png, segundos = 3) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.png'), salida = path.join(dir, 'out.mp4');
    fs.writeFileSync(entrada, png);
    const args = ['-y', '-loop', '1', '-i', entrada, '-t', String(segundos), '-movflags', 'faststart', '-pix_fmt', 'yuv420p',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', salida];
    const r = await ejecutar(await ffmpegBin(), args);
    if (r.code !== 0) throw falla(r);
    return fs.readFileSync(salida);
  });
}

// ---- Datos de un video (duración, tamaño, si tiene audio) ----
export async function infoVideo(video) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.bin');
    fs.writeFileSync(entrada, video);
    const r = await ejecutar(await ffmpegBin(), ['-hide_banner', '-i', entrada]); // sin salida: ffmpeg termina con error, pero imprime los datos
    const t = r.stderr;
    const d = t.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const v = t.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/);
    return {
      seg: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0,
      ancho: v ? Number(v[1]) : 0,
      alto: v ? Number(v[2]) : 0,
      audio: /Stream #\d+:\d+.*Audio:/.test(t),
      video: /Stream #\d+:\d+.*Video:/.test(t),
    };
  });
}

// ---- Recortes en formato 1:1 ----
const LADO = 'min(iw\\,ih)'; // el lado del cuadrado: el menor de ancho y alto
const POSICION = {
  centrar: `(iw-${LADO})/2:(ih-${LADO})/2`,
  arriba: `(iw-${LADO})/2:0`,
  abajo: `(iw-${LADO})/2:ih-${LADO}`,
  izquierda: `0:(ih-${LADO})/2`,
  derecha: `iw-${LADO}:(ih-${LADO})/2`,
};
export const MODOS_RECORTE = Object.keys(POSICION);
const cuadrado = modo => {
  if (!POSICION[modo]) throw new Error(`Posición desconocida: ${modo}`);
  return `crop=${LADO}:${LADO}:${POSICION[modo]},scale=512:512:flags=lanczos,setsar=1`;
};

// Imagen -> PNG cuadrado (centrar, arriba, abajo, izquierda o derecha). Conserva la transparencia.
export async function recortarImagen(imagen, modo) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.bin'), salida = path.join(dir, 'out.png');
    fs.writeFileSync(entrada, imagen);
    const r = await ejecutar(await ffmpegBin(), ['-y', '-i', entrada, '-vf', cuadrado(modo), '-frames:v', '1', salida]);
    if (r.code !== 0) throw falla(r);
    return fs.readFileSync(salida);
  });
}

// Video -> MP4 listo para sticker: recorta en 1:1 (si se pide), empieza en `desde`, dura como máximo `maxSeg`
// y puede ir al doble o a la mitad de velocidad (el audio acompaña). Conserva el audio si lo tiene.
export async function prepararVideo(video, { modo = null, desde = 0, maxSeg = 20, velocidad = 1 } = {}) {
  return conTemporal(async dir => {
    const entrada = path.join(dir, 'in.bin'), salida = path.join(dir, 'out.mp4');
    fs.writeFileSync(entrada, video);
    const filtros = [modo ? cuadrado(modo) : 'scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2'];
    if (velocidad !== 1) filtros.push(`setpts=PTS/${velocidad}`);
    const args = ['-y', ...(desde ? ['-ss', String(desde)] : []), '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', filtros.join(','), ...(velocidad !== 1 ? ['-af', `atempo=${velocidad}`] : []),
      '-t', String(maxSeg), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', salida];
    const r = await ejecutar(await ffmpegBin(), args);
    if (r.code !== 0) throw falla(r);
    return fs.readFileSync(salida);
  });
}
