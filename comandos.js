// Comandos del bot Maestro. Recibe el número de quien escribe y su texto, y devuelve la respuesta (o null).
// No toca WhatsApp: así se puede probar sin conexión.
import { caja, ok, aviso, dato, sub } from './estilo.js';
import { cabecera } from './marca.js';

const DIA = 86400e3;
const fecha = ms => new Date(ms).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short' });
const restante = ms => {
  const d = ms - Date.now();
  if (d <= 0) return 'vencido';
  const dias = Math.floor(d / DIA), horas = Math.floor((d % DIA) / 3600e3);
  return dias ? `${dias} d ${horas} h` : `${horas} h ${Math.floor((d % 3600e3) / 60e3)} min`;
};
const SESION = {
  conectado: 'conectado', conectando: 'conectando…', reconectando: 'reconectando…',
  'esperando código': 'esperando que escribas el código en WhatsApp', 'sin vincular': 'sin vincular', detenido: 'apagado',
};
const CODIGO = /\bBOT-[A-Z0-9]{4}-[A-Z0-9]{4}\b/i;
const TOKEN = /^sb_[a-f0-9]{48}$/;
const TEL = /^\+?\d[\d-]{7,}$/;

export function crearComandos({ api, estado, gestor, avisar, web, marca, precio = 5 }) {
  const pedidosCodigo = new Map(); // id del bot -> momentos en que se pidió un código de vinculación

  async function elegir(numero, args) {
    const { bots } = await api.misBots(numero);
    if (!bots.length) throw new Error('Tu número aún no está ligado a ninguna cuenta. Envía !code BOT-XXXX-XXXX con el código que aparece en tu panel.');
    if (bots.length === 1) return { bot: bots[0], resto: args };
    const n = /^\d{1,2}$/.test(args[0] || '') ? Number(args[0]) : 0;
    if (!n || n > bots.length) throw new Error(`Tienes ${bots.length} bots. Indica cuál con su número, por ejemplo: !nombre 2 Mi bot. Mira la lista con !estado.`);
    return { bot: bots[n - 1], resto: args.slice(1) };
  }
  const sincronizar = bot => {
    if (!estado.get(bot.id)) return;
    estado.patch(bot.id, { nombre: bot.name, prefix: bot.prefix, email: bot.email, numero: bot.whatsapp, ownerName: bot.propietario });
    gestor.actualizar(bot.id, { nombre: bot.name, prefix: bot.prefix, ownerName: bot.propietario });
  };

  // ---- Ligar el número con el código del panel ----
  async function ligar(numero, codigo) {
    const r = await api.vincular(codigo, numero);
    const b = r.bot;
    return caja('Número ligado', [
      ok(`Listo, ${r.owner_name?.split(' ')[0] || 'bienvenido'}. Tu número quedó ligado a tu cuenta.`), '',
      dato('bot', b.name), dato('plan hasta', `${fecha(b.expires_at)} (${restante(b.expires_at)})`), '',
      'Siguientes pasos:',
      b.tiene_token ? '1. Envía tu token: !token <token>' : '1. En tu panel de la web, pulsa «Generar token» y envíalo aquí: !token <token>',
      '2. Escribe !vincular para conectar tu WhatsApp al bot.',
    ], 'Escribe !ayuda para ver todo lo que puedo hacer');
  }

  const comandos = {
    async ping() { return ok('Pong. El bot Maestro está encendido.'); },

    async ayuda() {
      return `${cabecera(marca)}\n\n${caja('Bot Maestro', [
        '✧ !code BOT-XXXX-XXXX', sub('Ligar tu número con el código de tu panel.'),
        '✧ !estado', sub('Tus bots, su plan y su conexión.'),
        '✧ !token <token>', sub('Activar tu bot con el token de tu panel.'),
        '✧ !vincular [número]', sub('Conectar tu WhatsApp al bot (te doy un código para escribir en WhatsApp).'),
        '✧ !nombre <texto>', sub('Cambiar el nombre del bot.'),
        '✧ !propietario <nombre>', sub('Cambiar el nombre del propietario que sale en los stickers.'),
        '✧ !prefijo <símbolo>', sub('Cambiar el símbolo de los comandos (por defecto !).'),
        '✧ !correo <correo>', sub('Guardar un correo de contacto ("!correo quitar" lo borra).'),
        '✧ !diagnostico', sub('Revisar qué falla si tu bot no responde.'),
        '✧ !reiniciar', sub('Reiniciar la conexión del bot.'),
        '✧ !desvincular confirmar', sub('Cerrar la sesión de WhatsApp del bot.'),
        '✧ !renovar', sub('Cómo extender tu suscripción.'),
        '✧ !canjear <vale>', sub('Sumar días a tu bot con un vale.'),
      ], 'Con varios bots, pon el número del bot antes del texto. Ej.: !nombre 2 Mi bot')}`;
    },

    // Solo se responde a comandos (este número también se usa para chatear): el código se envía como !code BOT-XXXX-XXXX
    async code(numero, args) {
      const m = args.join(' ').match(CODIGO);
      if (!m) return aviso('Escribe el código así: !code BOT-XXXX-XXXX');
      return await ligar(numero, m[0].toUpperCase());
    },

    async estado(numero) {
      const { bots, owner_name } = await api.misBots(numero);
      if (!bots.length) return aviso('Tu número aún no está ligado a ninguna cuenta. Envía !code BOT-XXXX-XXXX con el código que aparece en tu panel.');
      const filas = [];
      bots.forEach((b, i) => {
        const e = estado.get(b.id);
        filas.push(`✧ ${i + 1}. ${b.name}`,
          dato('plan', b.estado === 'vencido' ? `vencido el ${fecha(b.expires_at)}` : `hasta ${fecha(b.expires_at)} (${restante(b.expires_at)})`),
          dato('conexión', SESION[gestor.estadoDe(b.id)] || gestor.estadoDe(b.id)),
          dato('token', e?.token && e.activo !== false ? 'activo' : b.tiene_token ? 'falta enviarlo con !token' : 'genéralo en tu panel'),
          dato('propietario', b.propietario), dato('comandos con', b.prefix), ...(b.email ? [dato('correo', b.email)] : []), '');
      });
      return caja(`Bots de ${owner_name?.split(' ')[0] || 'tu cuenta'}`, filas, 'Si algo falla, escribe !diagnostico');
    },

    async token(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      const tk = (resto[0] || '').trim();
      if (!tk) return aviso('Envía tu token así: !token sb_... (lo generas en tu panel de la web).');
      if (!TOKEN.test(tk)) return aviso('Ese token no tiene el formato correcto. Cópialo completo desde tu panel.');
      const v = await api.validar(tk);
      if (v.invalido || v.id !== bot.id || v.owner !== numero) return aviso('Ese token no es válido para este bot.');
      const previo = estado.get(bot.id) || {};
      estado.set(bot.id, {
        ...previo, token: tk, activo: true, owner: v.owner, ownerName: v.owner_name, numero: v.numero,
        nombre: v.name, prefix: v.prefix, email: v.email, expires_at: v.expires_at,
        avisos: previo.avisos?.base === v.expires_at ? previo.avisos : { base: v.expires_at },
      });
      let extra = 'Ahora escribe !vincular para conectar tu WhatsApp.';
      if (gestor.yaRegistrada(bot.id)) {
        if (v.ok) { await gestor.iniciar(bot.id).catch(() => {}); extra = 'Tu bot está arrancando. Mira !estado en unos segundos.'; }
        else extra = 'Tu plan está vencido: renueva con !renovar.';
      }
      return `${ok('Token guardado y verificado.')}\n${extra}\n\nPor seguridad, borra el mensaje con tu token de este chat.`;
    },

    async vincular(numero, args) {
      const tel = args.find(a => TEL.test(a));
      const { bot } = await elegir(numero, args.filter(a => a !== tel));
      const e = estado.get(bot.id);
      if (!e?.token || e.activo === false) return aviso('Primero envía tu token con !token <token>. Lo generas en tu panel de la web.');
      if (bot.estado === 'vencido') return aviso('Tu plan está vencido. Renueva con !renovar.');
      const estadoActual = gestor.estadoDe(bot.id);
      if (estadoActual === 'conectado') return ok('Tu bot ya está conectado. Mira !estado.');
      if (estadoActual === 'esperando código') return aviso('Ya te di un código hace un momento. Escríbelo en WhatsApp o espera unos minutos y vuelve a pedirlo.');
      if (gestor.yaRegistrada(bot.id)) {
        await gestor.iniciar(bot.id);
        return ok('Tu bot ya estaba vinculado: lo estoy conectando. Mira !estado en unos segundos.');
      }
      const destino = (tel || bot.whatsapp || numero).replace(/\D/g, '');
      const ahora = Date.now();
      const pedidos = (pedidosCodigo.get(bot.id) || []).filter(t => ahora - t < 3600e3);
      if (pedidos.length >= 3) return aviso('Pediste varios códigos seguidos. Espera una hora e intenta de nuevo.');
      pedidosCodigo.set(bot.id, [...pedidos, ahora]);
      if (destino !== bot.whatsapp) await api.configurar(numero, bot.id, { numero: destino });

      await gestor.iniciar(bot.id, {
        numero: destino,
        alCodigo: (codigo, err) => {
          if (!codigo) return avisar(numero, aviso(`No pude generar el código: ${err?.message || 'error desconocido'}. Intenta de nuevo con !vincular.`));
          avisar(numero, caja('Código de vinculación', [
            `✧ ${codigo.slice(0, 4)}-${codigo.slice(4)}`, '',
            `En el celular del número ${destino}:`,
            '1. Abre WhatsApp > Ajustes > Dispositivos vinculados.',
            '2. Toca «Vincular un dispositivo» y luego «Vincular con el número de teléfono».',
            '3. Escribe el código.',
          ], 'El código dura pocos minutos'));
        },
        alAbrir: () => avisar(numero, ok('¡Tu bot ya está conectado! Entra a un grupo y escribe !open para activarlo ahí, luego prueba con !info.')),
        alFallar: () => avisar(numero, aviso('El código venció sin usarse. Vuelve a escribir !vincular.')),
      });
      return `${ok(`Generando tu código para el número ${destino}…`)}\nLlega en unos segundos.`;
    },

    async nombre(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      const n = resto.join(' ').trim();
      if (!n) return aviso('Escribe el nombre: !nombre Mi bot de stickers');
      const r = await api.configurar(numero, bot.id, { name: n });
      sincronizar(r.bot);
      return ok(`Nombre actualizado: ${r.bot.name}`);
    },
    async propietario(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      const t = resto.join(' ').trim();
      if (!t) return aviso(`Ahora figura «${bot.propietario}». Para cambiarlo: !propietario <nombre> (o "!propietario quitar" para usar el nombre de tu cuenta).`);
      const quitar = ['quitar', 'borrar', 'reset'].includes(t.toLowerCase());
      const r = await api.configurar(numero, bot.id, { owner: quitar ? null : t });
      sincronizar(r.bot);
      return ok(`Propietario: ${r.bot.propietario}. Saldrá en los créditos de los stickers que se creen desde ahora.`);
    },
    async prefijo(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      if (!resto[0]) return aviso('Escribe el símbolo: !prefijo . (por ejemplo ! . # $ / ,)');
      const r = await api.configurar(numero, bot.id, { prefix: resto[0] });
      sincronizar(r.bot);
      return ok(`Listo. Ahora tu bot usa «${r.bot.prefix}» (ejemplo: ${r.bot.prefix}info). Este Maestro sigue usando «!».`);
    },
    async correo(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      if (!resto[0]) return aviso('Escribe el correo: !correo tu@correo.com (o "!correo quitar")');
      const quitar = ['quitar', 'borrar', 'ninguno'].includes(resto[0].toLowerCase());
      const r = await api.configurar(numero, bot.id, { email: quitar ? null : resto[0] });
      sincronizar(r.bot);
      return ok(quitar ? 'Correo borrado.' : `Correo guardado: ${r.bot.email}`);
    },

    async reiniciar(numero, args) {
      const { bot } = await elegir(numero, args);
      if (!estado.get(bot.id)?.token) return aviso('Primero envía tu token con !token <token>.');
      if (!gestor.yaRegistrada(bot.id)) return aviso('Tu bot aún no está vinculado a WhatsApp. Usa !vincular.');
      if (bot.estado === 'vencido') return aviso('Tu plan está vencido. Renueva con !renovar.');
      await gestor.detener(bot.id);
      await gestor.iniciar(bot.id);
      return ok('Reiniciando tu bot. Mira !estado en unos segundos.');
    },

    async desvincular(numero, args) {
      const confirmar = args.some(a => a.toLowerCase() === 'confirmar');
      const { bot } = await elegir(numero, args.filter(a => a.toLowerCase() !== 'confirmar'));
      if (!confirmar) return aviso(`Esto cierra la sesión de WhatsApp de "${bot.name}" y lo desconecta. Para seguir escribe: !desvincular confirmar`);
      await gestor.detener(bot.id, { logout: true, borrar: true });
      return ok('Sesión cerrada. Cuando quieras volver a conectarlo escribe !vincular.');
    },

    async diagnostico(numero, args) {
      const { bot } = await elegir(numero, args);
      const e = estado.get(bot.id);
      const conexion = gestor.estadoDe(bot.id), fallo = gestor.errorDe(bot.id);
      const vencido = bot.estado === 'vencido';
      const conToken = !!e?.token && e.activo !== false;
      const filas = [
        ok('Cuenta ligada a tu número'),
        vencido ? aviso(`Plan vencido el ${fecha(bot.expires_at)}`) : ok(`Plan vigente hasta ${fecha(bot.expires_at)} (${restante(bot.expires_at)})`),
        conToken ? ok('Token activo') : aviso('Falta enviar el token'),
        conexion === 'conectado' ? ok('WhatsApp conectado') : aviso(`WhatsApp: ${SESION[conexion] || conexion}${fallo ? ` (${fallo})` : ''}`),
        '',
      ];
      let paso;
      if (vencido) paso = 'Renueva tu plan con !renovar o canjea un vale con !canjear <vale>.';
      else if (!conToken) paso = `Genera tu token en el panel y envíalo: !token <token>${bot.tiene_token ? ' (si lo perdiste, genera uno nuevo)' : ''}.`;
      else if (conexion === 'sin vincular') paso = 'Escribe !vincular para conectar tu WhatsApp.';
      else if (conexion === 'detenido') paso = 'Escribe !reiniciar para encenderlo.';
      else if (conexion === 'reconectando') paso = 'Está reconectando. Espera un minuto; si sigue igual escribe !reiniciar. Si ya no aparece en Dispositivos vinculados, usa !desvincular confirmar y luego !vincular.';
      else if (conexion === 'esperando código') paso = 'Escribe en WhatsApp el código que te envié (Ajustes > Dispositivos vinculados).';
      else paso = `Todo está bien. Si no responde en un grupo: entra al grupo y escribe ${bot.prefix}open (solo tú, el dueño) y luego ${bot.prefix}ping.`;
      filas.push(`Siguiente paso: ${paso}`);
      return caja('Diagnóstico', filas);
    },

    async renovar() {
      const vigente = await api.ajustes().then(r => r.precio, () => precio); // el precio se cambia en el panel admin
      return caja('Renovar tu bot', [
        dato('precio', `S/ ${Number(vigente).toFixed(2).replace(/\.00$/, '')} por bot al mes`), '',
        `1. Entra a ${web} y pulsa «Pagar» (Yape, Plin o tarjeta). Los meses se suman a tu bot.`,
        '2. O, si tienes un vale, escribe aquí: !canjear <vale>.',
      ], 'Los días se suman a lo que te queda');
    },

    async canjear(numero, args) {
      const { bot, resto } = await elegir(numero, args);
      if (!resto[0]) return aviso('Escribe el vale así: !canjear VALE-XXXX-XXXX');
      const r = await api.canjear(numero, resto[0], bot.id);
      gestor.revisarUno(bot.id).catch(() => {});
      return ok(`Se sumaron ${r.dias} días a "${r.bot.name}". Ahora dura hasta ${fecha(r.bot.expires_at)}.`);
    },
  };

  const ALIAS = { menu: 'ayuda', help: 'ayuda', info: 'ayuda', codigo: 'code', 'código': 'code', 'diagnóstico': 'diagnostico', estatus: 'estado', status: 'estado' };

  // Devuelve el texto de respuesta, o null si no hay nada que contestar.
  // Solo se atienden mensajes que empiezan con "!": este número también se usa para chatear con normalidad.
  return async function procesar(numero, texto) {
    const limpio = texto.trim();
    if (!limpio.startsWith('!')) return null;
    try {
      const [cmd, ...args] = limpio.slice(1).split(/\s+/);
      const nombre = ALIAS[cmd.toLowerCase()] || cmd.toLowerCase();
      if (!Object.hasOwn(comandos, nombre)) return null; // comando que no existe: silencio, no es para el bot
      return await comandos[nombre](numero, args);
    } catch (e) {
      return aviso(e.message);
    }
  };
}
