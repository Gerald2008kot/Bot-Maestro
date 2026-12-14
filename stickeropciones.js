// Opciones que se pueden escribir después de !sc y !saudio:
//   centrar | arriba | abajo | izquierda | derecha   -> recorta la imagen o el video en formato 1:1 (cuadrado)
//   original                                         -> sin recortar: conserva el formato original
//   redondo | esquinas                               -> forma del sticker (círculo o esquinas redondeadas) [solo !sc]
//   rapido | lento                                   -> velocidad del video (el doble o la mitad)
//   desde <segundos>                                 -> desde qué segundo del video (ej.: desde 10, desde 1:05)
//   <enlace>                                         -> en vez de un video del chat, uno de TikTok, YouTube, Instagram...
// Sin ninguna opción de posición, el sticker sale 1:1 y centrado.

const sinTildes = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const MODOS = {
  centrar: ['centrar', 'centro', 'center', 'c'],
  arriba: ['arriba', 'top', 'up'],
  abajo: ['abajo', 'bottom', 'down'],
  izquierda: ['izquierda', 'left'],
  derecha: ['derecha', 'right'],
};
const ORIGINAL = ['original', 'normal', 'completo', 'full'];
const FORMAS = { redondo: ['redondo', 'circulo', 'circle'], esquinas: ['esquinas', 'redondeado', 'rounded'] };
const VELOCIDADES = { 2: ['rapido', 'x2', 'fast'], 0.5: ['lento', 'slow', 'x0.5'] };

export const AYUDA_OPCIONES =
  'Opciones: centrar (por defecto), arriba, abajo, izquierda o derecha (formato 1:1); original (sin recortar); ' +
  'redondo o esquinas; rapido o lento; desde <segundos>; o un enlace.';

const buscar = (tabla, clave) => Object.keys(tabla).find(k => tabla[k].includes(clave));

// "1:05" -> 65, "10" -> 10, "10s" -> 10
function segundos(txt) {
  const t = String(txt).trim().toLowerCase().replace(/s$/, '');
  const m = t.match(/^(?:(\d{1,3}):)?(\d{1,4})(?:\.\d+)?$/);
  if (!m) return null;
  const n = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  return n <= 3600 ? n : null;
}

// tokens: las palabras escritas después del comando (con sus mayúsculas, por si hay un enlace)
export function leerOpciones(tokens = []) {
  const r = { modo: 'centrar', forma: null, velocidad: 1, desde: 0, enlace: null, error: null };
  let eligioPosicion = false; // si escribió una posición (o "original")
  const lista = tokens.map(x => String(x).trim()).filter(Boolean);

  for (let i = 0; i < lista.length; i++) {
    const original = lista[i];

    if (/^https?:\/\//i.test(original)) {
      if (r.enlace) { r.error = 'Solo puedes poner un enlace.'; return r; }
      r.enlace = original.replace(/[).,;!?]+$/, '');
      continue;
    }

    const t = sinTildes(original);

    // desde 10 | desde=10 | desde:10
    const conSigno = t.match(/^desde[=:](.+)$/);
    if (t === 'desde' || conSigno) {
      const valor = conSigno ? conSigno[1] : lista[++i];
      const s = valor == null ? null : segundos(valor);
      if (s == null) { r.error = 'Después de "desde" escribe los segundos, por ejemplo: desde 10 o desde 1:05.'; return r; }
      r.desde = s;
      continue;
    }

    const modo = ORIGINAL.includes(t) ? 'original' : buscar(MODOS, t);
    if (modo) {
      if (eligioPosicion && r.modo !== (modo === 'original' ? null : modo)) { r.error = 'Elige una sola posición: centrar, arriba, abajo, izquierda, derecha u original.'; return r; }
      eligioPosicion = true;
      r.modo = modo === 'original' ? null : modo; // null = sin recorte
      continue;
    }

    const forma = buscar(FORMAS, t);
    if (forma) {
      if (r.forma && r.forma !== forma) { r.error = 'Elige una sola forma: redondo o esquinas.'; return r; }
      r.forma = forma;
      continue;
    }

    const vel = buscar(VELOCIDADES, t);
    if (vel) { r.velocidad = Number(vel); continue; }

    r.error = `No entendí "${original.slice(0, 30)}". ${AYUDA_OPCIONES}`;
    return r;
  }
  return r;
}
