import { negrita, caja, portada, aviso } from './estilo.js';
import { cabecera } from './marca.js';

// grupos: [[nombre | null, [[comando, descripción], ...]], ...]
const seccion = (titulo, grupos, notas = []) => {
  const filas = [];
  for (const [nombre, cmds] of grupos) {
    if (nombre) filas.push(`✧ ${negrita(nombre.toUpperCase())}`, '');
    for (const [forma, desc] of cmds) {
      filas.push(nombre ? forma : `✧ ${forma}`);
      if (desc) filas.push(`  └ ${desc}`);
      filas.push('');
    }
  }
  notas.forEach(n => filas.push(n));
  while (filas.length && filas[filas.length - 1] === '') filas.pop();
  return caja(titulo, filas);
};

const SECCIONES = {
  stickers: (o = {}) => seccion('Stickers', [
    ['Crear y convertir', [
      ['!sticker create [opciones] | !sc', 'Responde a una imagen o video (o escribe un enlace de TikTok, YouTube, Instagram...) para crear un sticker. Sale cuadrado 1:1 y centrado. Si respondes a un sticker, sale uno nuevo creado por el bot con sus créditos.'],
      ...(o.sinAudio ? [] : [['!stickeraudio [opciones] | !saudio', 'Igual, pero con un video con audio (hasta 20 s): crea un sticker con sonido. Ej.: !saudio https://vt.tiktok.com/... arriba. Si respondes a un sticker con sonido, sale uno nuevo con los créditos del bot.']]),
      ['Opciones de !sc y !saudio', 'centrar (por defecto), arriba, abajo, izquierda, derecha: formato 1:1 · original: sin recortar · redondo, esquinas: forma (solo !sc) · rapido, lento: velocidad · desde 10: el video empieza en el segundo 10. Un video largo se recorta a 20 s.'],
      ['!sticker to image | !sti', 'Responde a un sticker: si es normal lo convierte en imagen, si es animado en video.'],
      ['!tovideo', 'Responde a un sticker para convertirlo en video; si tiene sonido (aunque no lo haya creado el bot), el video lleva su audio.'],
      ['!exaudio | !exa | !tomp3', 'Responde a un video o a un sticker con sonido (aunque no lo haya creado el bot) para recibir su audio en MP3.'],
      ['!sinfo', 'Responde a un sticker: tipo, peso, nombre del pack, autor y si tiene audio.'],
      ['!sticker delete | !sd', 'Responde a un sticker para borrarlo junto con la imagen de la que salió (el bot debe ser admin del grupo; solo el dueño o quien lo creó).'],
    ]],
    ...(o.sinPacks ? [] : [['Packs de stickers', [
      ['!create sticker pack <nombre> | !cspack <nombre>', 'Crear un pack tuyo (hasta 5 por persona, 30 stickers cada uno). Empieza privado: con !pubspack <nombre> on sale en la página de stickers.'],
      ['!addstickerpack <nombre> | !addspack <nombre>', 'Responde a un sticker, imagen o video corto para agregarlo a tu pack.'],
      ['!downstickerpack <nombre> | !downspack <nombre>', 'Recibir el pack completo: te llega como un pack de WhatsApp para agregarlo a tus stickers con un toque.'],
      ['!bspack <palabras> | !buscarstickerpack', 'Buscar packs por palabras: te muestra una lista numerada (de 10 en 10; para más: !bspack gatos p2).'],
      ['!dlbspack <número> | !downloadbuscarstickerpack', 'Descargar el pack con ese número de la lista que te mostró !bspack (también puedes responder a esa lista). Ej.: !dlbspack 1'],
      ['!spacks [página]', 'Packs públicos, los más descargados primero.'],
      ['!mispacks', 'Tus packs, públicos y privados.'],
      ['!spack info <nombre>', 'Datos de un pack.'],
      ['!rmspack <nombre> <número>', 'Quitar un sticker de tu pack (el número es su posición).'],
      ['!renspack <nombre> | <nuevo>', 'Cambiar el nombre de tu pack.'],
      ['!pubspack <nombre> on|off', 'Hacer tu pack público (aparece en la página) o privado.'],
      ['!delspack <nombre> confirm', 'Borrar tu pack y sus stickers.'],
    ]]]),
  ], o.sinPacks ? [] : ['Los packs también se buscan en la página de stickers: copia el comando y envíalo al bot.']),

  descargas: () => seccion('Descargas de audio y video', [
    ['YouTube', [
      ['!ytaudio <enlace> | !yta', 'Descargar el audio de un video (MP3).'],
      ['!ytvideo <enlace> | !ytv', 'Descargar el video.'],
      ['!ytbuscar <texto> | !yts', 'Busca por título y te envía el audio del primer resultado. Ej.: !ytbuscar op dandadan'],
      ['!ytlist <texto> | !ytl', 'Muestra 5 resultados con su enlace.'],
    ]],
    ['Redes sociales', [
      ['!tt <enlace>', 'Video de TikTok.'],
      ['!ttaudio <enlace> | !tta', 'Audio de un video de TikTok.'],
      ['!fb <enlace>', 'Video de Facebook.'],
      ['!ig <enlace>', 'Video de Instagram.'],
      ['!tw <enlace>', 'Video de X (Twitter).'],
      ['!dlvideo <enlace> | !dlv', 'Video de otros sitios (Reddit, Vimeo, Twitch, Dailymotion...).'],
      ['!dlaudio <enlace> | !dla', 'Audio de otros sitios (SoundCloud, Vimeo...).'],
    ]],
  ], ['También puedes responder a un mensaje que tenga el enlace. Hay un tiempo de espera entre descargas y un límite de duración y de peso.']),

  moderacion: () => seccion('Moderación del grupo', [
    ['Silencio y sanciones', [
      ['!mute @usuario [minutos] | !silenciar', 'Borra los mensajes de esa persona. Responde a su mensaje o menciónala. Tiempo: 30, 2h o 1d; sin tiempo, hasta !unmute.'],
      ['!unmute @usuario | !desilenciar', 'Quitar el silencio. Con "!unmute all" se quita a todos.'],
      ['!mutes', 'Quiénes están silenciados y cuánto les queda.'],
      ['!warn @usuario [motivo] | !advertir', 'Dar una advertencia; al llegar al límite se expulsa.'],
      ['!unwarn @usuario', 'Quitar una advertencia.'],
      ['!warns [@usuario]', 'Ver advertencias.'],
      ['!warnlimit <1-10>', 'Cambiar cuántas advertencias llevan a la expulsión (3 por defecto).'],
      ['!expulsar @usuario', 'Sacar a alguien del grupo.'],
    ]],
    ['Control del grupo', [
      ['!antilink on|off|warn', 'on: borra los enlaces de otros grupos. warn: además suma una advertencia.'],
      ['!lock | !unlock', 'Cerrar el grupo (solo admins escriben) o abrirlo.'],
      ['!promote @usuario | !demote @usuario', 'Dar o quitar el admin.'],
      ['!tagall [mensaje] | !todos', 'Mencionar a todos los miembros.'],
      ['!hidetag <texto>', 'Mencionar a todos sin mostrar la lista.'],
    ]],
  ], ['Solo los admins del grupo y el dueño del bot. Para borrar, expulsar o cerrar, la cuenta del bot debe ser admin del grupo. No funciona contra admins.']),

  util: (o = {}) => seccion('Utilidades', [[null, [
    ['!ping | !p', 'Comprobar la respuesta del bot.'],
    ['!time session | !ts', 'Consultar el tiempo encendido.'],
    ...(o.sinPerfil ? [] : [['!botperfil | !bpf', 'Ver el perfil del bot: dueño y estadísticas de packs.']]),
    ['!info | !i', 'Mostrar este menú.'],
  ]]]),
};

const ADMIN = () => [
  seccion('Bloqueos', [[null, [
    ['!ban / !unban', 'Bloquear o desbloquear (responde, menciona o escribe el número).'],
    ['!banlist | !bl', 'Ver bloqueados.'],
  ]]]),
  seccion('Automatización', [[null, [
    ['!auto group', 'Grupo de destino (dentro del grupo).'],
    ['!auto group <nombre>', 'Grupo de destino (desde tu chat).'],
    ['!auto add <segundos> <mensaje>', 'Agregar un mensaje.'],
    ['!auto set <n o mensaje> <segundos>', 'Cambiar el intervalo.'],
    ['!auto remove <n o mensaje>', 'Quitar un mensaje.'],
    ['!auto start | !auto stop', 'Encender o pausar.'],
    ['!auto list', 'Ver la configuración.'],
  ]]]),
  seccion('Control de grupos', [[null, [
    ['!open / !close', 'Abrir o cerrar el grupo.'],
    ['!command off !ytaudio | !command off !mute', 'Apagar en un chat cualquiera de los comandos (descargas, moderación, packs con !spack).'],
    ['!spcheck', 'Revisar si este bot puede enviar packs de stickers completos de WhatsApp (depende de la versión de Baileys).'],
    ['!dlcheck', 'Revisar yt-dlp, ffmpeg, cookies y si YouTube deja descargar (solo en tu chat personal).'],
    ['!ytcookies', 'Envía el archivo cookies.txt con este texto (o responde a él) para que el bot lo use; se renueva solo y el mensaje se borra (solo en tu chat personal).'],
    ['!sinfo (dueño)', 'Además de lo básico, muestra las llaves del audio, los metadatos y cómo viene armado el sticker, para revisar fallos de !tovideo y !exaudio.'],
    ['!ginfo', 'Ver la configuración de este grupo.'],
    ['!status grupos | !sg', 'Lista de grupos abiertos.'],
    ['!broadcast <texto> | !bc', 'Enviar un aviso a todos los grupos abiertos.'],
  ]]]),
  seccion('Comandos por chat', [[null, [
    ['!command on <comando> | !cmd', 'Activar un comando en este grupo (o en los chats personales si lo escribes en tu chat).'],
    ['!command off <comando>', 'Desactivarlo. Puedes poner varios: !cmd off !yta !ytv !mute'],
    ['!command off all', 'Desactivar todos, para ir activando solo los que quieras.'],
    ['!command on all', 'Activar todos otra vez.'],
    ['!command list', 'Ver qué está activado o desactivado aquí.'],
  ]]], ['Los comandos de administrador no se pueden apagar.']),
  seccion('Menú por chat', [[null, [
    ['!setinfo list | !sif list', 'Ver los grupos con su número y qué secciones muestra su !info.'],
    ['!setinfo <grupo> <secciones>', 'Elegir las secciones de !info de un grupo. <grupo>: su número, "here" (este grupo), "default" (grupos sin ajuste) o "private" (chats personales).'],
    ['!setinfo <grupo> all', 'Mostrar todas las secciones.'],
    ['Secciones', 'stickers, descargas, moderacion, utilidades'],
  ]]], ['Ej.: !setinfo 2 stickers descargas']),
  seccion('Perfil del bot', [[null, [
    ['!setbotimage | !sbi', 'Foto del bot (con una imagen o respondiendo a una). "!sbi off" la quita.'],
    ['!setbotname <texto> | !sbn', 'Nombre del bot.'],
    ['!setbotdesc <texto> | !sbd', 'Descripción.'],
    ['!setbotowner <nombre> | !sbo', 'Dueño que se muestra.'],
    ['!setbotslogan <texto> | !sbl', 'Lema o frase del bot.'],
    ['!setbotlink <enlace> | !sbk', 'Enlace (página, canal, grupo).'],
    ['!setbotcontact <texto> | !sbc', 'Contacto que se muestra.'],
    ['!resetbotperfil confirm', 'Borrar todo el perfil.'],
  ]]], ['Sin texto, cada comando muestra su valor actual. Con "off" se quita y vuelve al valor por defecto.']),
  seccion('Herramientas del dueño', [[null, [
    ['!del', 'Responde a un mensaje para borrarlo (si no es tuyo, el bot debe ser admin del grupo).'],
    ['!say <texto>', 'El bot escribe el texto y borra tu comando.'],
    ['!groups | !gl', 'Lista de grupos con su número, estado y secciones de !info.'],
    ['!usage', 'Los comandos más usados del bot.'],
  ]]]),
  seccion('Control del bot', [[null, [
    ['!setbotf', 'Con una imagen (o respondiendo a una): imagen del menú !info. "!setbotf off" la quita.'],
    ['!status', 'Estado general del bot.'],
    ['!id', 'Recibir por privado los IDs de alguien (responde a su mensaje).'],
    ['!restart', 'Reiniciar el bot (requiere pm2).'],
    ['!time all session', 'Tiempo total encendido.'],
  ]]]),
];

// ---- Secciones que se pueden mostrar u ocultar por chat (!setinfo) ----
const ORDEN = ['stickers', 'descargas', 'moderacion', 'util'];
export const SECCIONES_BASE = ORDEN;
export const NOMBRES_SECCION = { stickers: 'stickers', descargas: 'descargas', moderacion: 'moderación', util: 'utilidades' };
const SINONIMOS = {
  stickers: 'stickers', sticker: 'stickers', packs: 'stickers',
  descargas: 'descargas', descarga: 'descargas', dl: 'descargas', youtube: 'descargas', yt: 'descargas', tiktok: 'descargas',
  moderacion: 'moderacion', mod: 'moderacion', grupo: 'moderacion', mute: 'moderacion',
  util: 'util', utilidades: 'util',
};
const sinTildes = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const claveSeccion = txt => SINONIMOS[sinTildes(txt)] || null;
export const nombresSecciones = claves => (claves ? claves.map(k => NOMBRES_SECCION[k]).join(', ') : 'todas');

// secciones: lista de claves visibles en este chat (null = todas)
export function info({ esDueno, parte = '', creador, contacto, secciones = null, opciones = {}, marca = null }) {
  const p0 = sinTildes(parte);
  const p = claveSeccion(p0) || p0;
  const visibles = secciones ? new Set(secciones) : null;
  const pie = caja('Información', ['', `Desarrollado por: ${creador}`, `Contacto: ${contacto}`, '']);
  const cab = marca ? [cabecera(marca)] : []; // el menú siempre empieza con los créditos

  if (p === 'dueno' && esDueno) {
    return [...cab, portada('ADMINISTRACIÓN', ['Exclusivo del propietario.']), ...ADMIN(), pie].join('\n\n');
  }
  if (SECCIONES[p]) {
    if (visibles && !visibles.has(p)) return aviso('Esa sección no está disponible en este chat. Usa !info para ver las disponibles.');
    return [...cab, SECCIONES[p](opciones), pie].join('\n\n');
  }

  return [
    ...cab,
    portada('CENTRO DE COMANDOS', ['Aquí encontrarás los comandos', 'disponibles y sus respectivos alias.']),
    ...(visibles ? ORDEN.filter(k => visibles.has(k)) : ORDEN).map(k => SECCIONES[k](opciones)),
    pie,
  ].join('\n\n');
}
