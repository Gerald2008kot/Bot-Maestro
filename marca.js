// Créditos y datos de marca. Todo se cambia desde el archivo .env (mira .env.example).
export function leerMarca(env = process.env) {
  const plataforma = String(env.PLATAFORMA_URL || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  return {
    titulo: env.MARCA_TITULO || "★彡《 𝐌𝐮𝐜𝐡𝐢𝐤'𝐬 𝐍𝐞𝐭 》彡★",
    credito: env.MARCA_CREDITO || 'Muchikic',
    web: env.MARCA_WEB || 'muchiks.net',
    plataforma: env.MARCA_PLATAFORMA || plataforma,
    nombre: env.MARCA_NOMBRE || '@Muchikic',     // aparece al pie del menú
    contacto: env.MARCA_CONTACTO || '',
    maestro: String(env.MAESTRO_NUMBER || '').replace(/\D/g, ''), // para que los subbots ignoren el chat con el Maestro
  };
}

// Primeras líneas de todos los menús
export const cabecera = m => [`${m.titulo} by ${m.credito}`, m.web, m.plataforma].filter(Boolean).join('\n');
