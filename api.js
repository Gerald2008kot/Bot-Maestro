// Cliente de la API de la plataforma (Cloudflare Worker).
const base = () => (process.env.PLATAFORMA_URL || '').replace(/\/$/, '');

async function llamar(metodo, ruta, cuerpo, { publica = false } = {}) {
  if (!base()) throw Object.assign(new Error('Falta PLATAFORMA_URL en el archivo .env'), { red: true });
  let r;
  try {
    r = await fetch(`${base()}/api/${ruta}`, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(publica ? {} : { authorization: `Bearer ${process.env.BOT_API_KEY || ''}` }) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Object.assign(new Error('No pude conectar con la plataforma. Intenta en un momento.'), { red: true });
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Error ${r.status}`), { status: r.status });
  return d;
}

export const vincular = (code, whatsapp) => llamar('POST', 'maestro/vincular', { code, whatsapp });
export const ajustes = () => llamar('GET', 'maestro/ajustes');
export const misBots = whatsapp => llamar('GET', `maestro/bots?whatsapp=${encodeURIComponent(whatsapp)}`);
export const configurar = (whatsapp, id, cambios) => llamar('POST', 'maestro/config', { whatsapp, id, ...cambios });
export const canjear = (whatsapp, code, subbot_id) => llamar('POST', 'maestro/canjear', { whatsapp, code, subbot_id });
// Un token que ya no existe da { invalido: true }. Si no hay conexión, lanza error (y nadie se apaga por eso).
export async function validar(token) {
  try { return await llamar('POST', 'bot/validar', { token }, { publica: true }); }
  catch (e) { if (e.status === 401) return { ok: false, invalido: true }; throw e; }
}

// ---- Archivos (stickers y audios) ----
export { llamar };
const cabecera = extra => ({ authorization: `Bearer ${process.env.BOT_API_KEY || ''}`, ...extra });
const red = () => Object.assign(new Error('No pude conectar con la plataforma. Intenta en un momento.'), { red: true });

// Sube un archivo: los datos van en la dirección y el archivo en el cuerpo
export async function subir(ruta, params, bytes) {
  let r;
  try {
    r = await fetch(`${base()}/api/${ruta}?${new URLSearchParams(params)}`, {
      method: 'POST', headers: cabecera({ 'content-type': 'application/octet-stream' }), body: bytes, signal: AbortSignal.timeout(60000),
    });
  } catch { throw red(); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Error ${r.status}`), { status: r.status });
  return d;
}
// Baja un archivo. Devuelve la respuesta tal cual (quien llama revisa el estado)
export async function bajarArchivo(metodo, ruta, cuerpo) {
  try {
    return await fetch(`${base()}/api/${ruta}`, {
      method: metodo, headers: cabecera(cuerpo ? { 'content-type': 'application/json' } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(60000),
    });
  } catch { throw red(); }
}
