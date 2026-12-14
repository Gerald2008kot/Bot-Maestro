// Datos locales de cada subbot (token, dueño, avisos enviados). Se guardan en un archivo con permisos solo para este usuario.
import fs from 'fs';
import path from 'path';

export function crearEstado(archivo) {
  let d = {};
  try { d = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch {}
  const guardar = () => {
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    const tmp = `${archivo}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(tmp, archivo);
  };
  return {
    get: id => d[id],
    set: (id, v) => { d[id] = v; guardar(); },
    patch: (id, v) => { d[id] = { ...d[id], ...v }; guardar(); },
    borrar: id => { delete d[id]; guardar(); },
    ids: () => Object.keys(d).map(Number),
  };
}
