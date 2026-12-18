// Decide qué mensajes atiende el Maestro y desde qué número escribe cada persona.
const num = j => (j || '').split('@')[0].split(':')[0];

// propios: números de la cuenta del Maestro (el primero es el configurado en .env).
// Devuelve null si el mensaje se ignora, o { numero, autochat }. numero puede ser null si WhatsApp no dio el teléfono.
export function quienEscribe(m, texto, propios) {
  const chat = m.key.remoteJid;
  if (!chat || chat.endsWith('@g.us') || chat.endsWith('@broadcast') || chat.endsWith('@newsletter')) return null; // solo chats privados
  const jids = [chat, m.key.remoteJidAlt].filter(Boolean);
  const chatPropio = jids.some(j => propios.includes(num(j)));
  if (m.key.fromMe) {
    // Lo que tú escribes en el chat contigo mismo sirve para probar el bot, pero solo si es un comando.
    // Así el bot nunca se responde a sí mismo (sus respuestas no empiezan con "!") ni atiende tus chats con clientes.
    return chatPropio && texto.startsWith('!') ? { numero: propios[0], autochat: true } : null;
  }
  const telefono = jids.find(j => j.endsWith('@s.whatsapp.net'));
  return { numero: telefono ? num(telefono) : null, autochat: false };
}

// Comandos de mantenimiento del servidor: solo funcionan escritos desde la cuenta del Maestro (tu autochat).
// Los subbots y los clientes no pueden ejecutarlos porque tocan archivos compartidos (por ejemplo las cookies de YouTube).
export const OPERADOR = new Set(['!dlcheck', '!ytcookies']);
export const comandoDe = texto => String(texto).trim().split(/\s+/)[0].toLowerCase();
