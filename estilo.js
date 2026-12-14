// Estilos de letra Unicode (negrita, cursiva, script, monoespaciada, versalitas) y cajas de texto
const mapear = (texto, mayus, minus, digitos) =>
  [...String(texto).normalize('NFD')].map(ch => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(mayus + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(minus + c - 97);
    if (digitos && c >= 48 && c <= 57) return String.fromCodePoint(digitos + c - 48);
    return ch;
  }).join('');

export const negrita = t => mapear(t, 0x1D5D4, 0x1D5EE, 0x1D7EC);
export const cursiva = t => mapear(t, 0x1D608, 0x1D622);
export const script = t => mapear(t, 0x1D4D0, 0x1D4EA);
export const mono = t => mapear(t, 0x1D670, 0x1D68A, 0x1D7F6);

const VERS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ',
  n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};
export const versalitas = t => [...String(t).normalize('NFD')].map(ch => VERS[ch.toLowerCase()] ?? ch).join('');

export const ok = t => `✦ ${t}`;
export const aviso = t => `✧ ${t}`;
export const sub = t => `  └ ${t}`;
export const dato = (k, v) => `✧ ${versalitas(k)}: ${v}`;

// Barra de progreso: ▰▰▰▱▱▱▱▱▱▱
export const barra = (actual, total, largo = 10) => {
  const f = total > 0 ? Math.max(0, Math.min(largo, Math.floor((actual / total) * largo))) : largo;
  return '▰'.repeat(f) + '▱'.repeat(largo - f);
};

const BASE = '━━━━━━━━━━━━━━━━━━━━';
export const caja = (titulo, filas = [], pie = '') => [
  `╭━━〔 ✦ ${negrita(titulo.toUpperCase())} ✦ 〕`,
  '┃',
  ...filas.map(f => (f ? `┃ ${f}` : '┃')),
  ...(pie ? ['┃', `┃ ✦ ${pie}`] : []),
  '┃',
  `╰${BASE}`,
].join('\n');

export const portada = (titulo, lineas) => [
  `╭━━━〔 ✦ ${negrita(titulo)} ✦ 〕━━━╮`,
  '┃',
  ...lineas.map(l => `┃  ${cursiva(l)}`),
  '┃',
  `╰${BASE}━━━━━━━━╯`,
].join('\n');
