// Utilidades de fechas con zona horaria explícita (la de la empresa).

const cacheFmt = new Map();
function fmt(tz, op) {
  const k = tz + JSON.stringify(op);
  if (!cacheFmt.has(k)) cacheFmt.set(k, new Intl.DateTimeFormat('es-MX', { timeZone: tz, ...op }));
  return cacheFmt.get(k);
}

// Partes de una fecha vista en la zona tz.
export function partes(fecha, tz) {
  const p = {};
  for (const { type, value } of fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(fecha)) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

function desfase(fecha, tz) {
  const p = partes(fecha, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(fecha.getTime() / 1000) * 1000;
}

// 'AAAA-MM-DD' + hora local de tz  ->  Date (instante UTC)
export function aUTC(fechaStr, h, mi, tz) {
  const [y, m, d] = fechaStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - desfase(new Date(guess), tz);
  t = guess - desfase(new Date(t), tz);
  return new Date(t);
}

export const inicioDia = (fechaStr, tz) => aUTC(fechaStr, 0, 0, tz);
export function sumarDias(fechaStr, n) {
  const [y, m, d] = fechaStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const dos = (n) => String(n).padStart(2, '0');
export function fechaISO(fecha, tz) { const p = partes(fecha, tz); return `${p.y}-${dos(p.m)}-${dos(p.d)}`; }
export function horaHM(fecha, tz) { const p = partes(fecha, tz); return `${dos(p.h)}:${dos(p.mi)}`; }
export function paraInput(fecha, tz) { return `${fechaISO(fecha, tz)}T${horaHM(fecha, tz)}`; }
export function deInput(valor, tz) { const [f, h] = valor.split('T'); const [hh, mm] = h.split(':').map(Number); return aUTC(f, hh, mm, tz); }
export const fechaLarga = (fecha, tz) => fmt(tz, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(fecha);
export const fechaCorta = (fecha, tz) => fmt(tz, { weekday: 'short', day: '2-digit', month: 'short' }).format(fecha);
export const horaSeg = (fecha, tz) => fmt(tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(fecha);
export const fechaHora = (fecha, tz) => fmt(tz, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(fecha);

export function duracion(ms) {
  if (ms == null || ms < 0) return '—';
  const min = Math.round(ms / 60000);
  return `${Math.floor(min / 60)} h ${dos(min % 60)} min`;
}
export const horasDecimal = (ms) => (ms == null ? '' : (ms / 3600000).toFixed(2));
export const horasHM = (ms) => { if (ms == null) return ''; const min = Math.round(ms / 60000); return `${Math.floor(min / 60)}:${dos(min % 60)}`; };

// Une entradas y salidas en jornadas por trabajador.
export function jornadas(marcajes, tz) {
  const porUsuario = new Map();
  for (const m of marcajes) {
    if (!porUsuario.has(m.usuario_id)) porUsuario.set(m.usuario_id, []);
    porUsuario.get(m.usuario_id).push(m);
  }
  const res = [];
  for (const [uid, lista] of porUsuario) {
    lista.sort((a, b) => a.marcado_en.localeCompare(b.marcado_en) || a.id - b.id);
    let abierta = null;
    for (const m of lista) {
      if (m.tipo === 'entrada') {
        if (abierta) res.push(abierta);
        abierta = { usuario_id: uid, entrada: m, salida: null };
      } else if (abierta) {
        abierta.salida = m; res.push(abierta); abierta = null;
      } else {
        res.push({ usuario_id: uid, entrada: null, salida: m });
      }
    }
    if (abierta) res.push(abierta);
  }
  for (const j of res) {
    const e = j.entrada && new Date(j.entrada.marcado_en);
    const s = j.salida && new Date(j.salida.marcado_en);
    j.fecha = fechaISO(e || s, tz);
    j.ms = e && s ? s - e : null;
    j.manual = !!(j.entrada?.manual || j.salida?.manual);
  }
  return res.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.entrada?.marcado_en || a.salida.marcado_en).localeCompare(b.entrada?.marcado_en || b.salida.marcado_en));
}

export const ZONAS = [
  'America/Mexico_City', 'America/Monterrey', 'America/Merida', 'America/Cancun', 'America/Chihuahua',
  'America/Hermosillo', 'America/Mazatlan', 'America/Tijuana', 'America/Bogota', 'America/Lima',
  'America/Guatemala', 'America/Santiago', 'America/Argentina/Buenos_Aires', 'America/New_York',
  'America/Chicago', 'America/Los_Angeles', 'Europe/Madrid',
];
