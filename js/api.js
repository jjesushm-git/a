// Capa de datos: misma interfaz para Supabase (producción) y para el modo demo.
import { CONFIG } from './config.js';
import { aUTC, partes } from './tiempo.js';

const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';

export async function crearApi() {
  if (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY) return crearApiSupabase();
  return crearApiDemo();
}

// ---------------------------------------------------------------- Supabase
const TRADUCCIONES = [
  [/invalid login credentials/i, 'Correo o contraseña incorrectos.'],
  [/email not confirmed/i, 'Confirma tu correo antes de entrar (revisa tu bandeja).'],
  [/user already registered/i, 'Ese correo ya está registrado.'],
  [/password should be at least/i, 'La contraseña debe tener al menos 6 caracteres.'],
  [/rate limit/i, 'Demasiados intentos. Espera unos minutos.'],
  [/failed to fetch/i, 'Sin conexión con el servidor.'],
  [/row-level security|permission denied/i, 'No tienes permiso para esa acción.'],
];
function traducir(msg = '') {
  for (const [re, es] of TRADUCCIONES) if (re.test(msg)) return es;
  return msg;
}

async function crearApiSupabase() {
  const { createClient } = await import(SUPABASE_JS);
  const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  const ok = (r) => { if (r.error) throw new Error(traducir(r.error.message)); return r.data; };
  const aqui = () => location.origin + location.pathname;
  // El enlace de "olvidé mi contraseña" llega con type=recovery; se detecta desde el arranque.
  let recuperacion = /type=recovery/.test(location.hash);
  sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') recuperacion = true; });

  return {
    demo: false,
    enRecuperacion: () => recuperacion,
    async usuario() { const { data } = await sb.auth.getSession(); return data.session?.user || null; },
    alCambiarSesion(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s?.user || null)); },
    async entrar(email, pass) { ok(await sb.auth.signInWithPassword({ email, password: pass })); },
    async registrar(email, pass, nombre) {
      const d = ok(await sb.auth.signUp({ email, password: pass, options: { data: { nombre }, emailRedirectTo: aqui() } }));
      return { confirmarCorreo: !d.session };
    },
    async recuperar(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: aqui() })); },
    async nuevaContrasena(pass) { ok(await sb.auth.updateUser({ password: pass })); },
    async salir() { await sb.auth.signOut(); },

    async miPerfil(uid) { return ok(await sb.from('perfiles').select('*').eq('id', uid).single()); },
    async perfiles() { return ok(await sb.from('perfiles').select('*').order('nombre')); },
    async actualizarPerfil(id, c) { ok(await sb.from('perfiles').update(c).eq('id', id)); },

    async marcar(tipo, nota) { return ok(await sb.rpc('registrar_marcaje', { p_tipo: tipo, p_nota: nota || null })); },
    async ultimoMarcaje(uid) {
      const d = ok(await sb.from('marcajes').select('*').eq('usuario_id', uid)
        .order('marcado_en', { ascending: false }).order('id', { ascending: false }).limit(1));
      return d[0] || null;
    },
    // Trae todos los marcajes del rango (paginando de 1000 en 1000).
    async marcajes({ desde, hasta, usuarioId } = {}) {
      const todos = [];
      for (let i = 0; ; i += 1000) {
        let q = sb.from('marcajes').select('*').order('marcado_en').order('id').range(i, i + 999);
        if (desde) q = q.gte('marcado_en', desde.toISOString());
        if (hasta) q = q.lt('marcado_en', hasta.toISOString());
        if (usuarioId) q = q.eq('usuario_id', usuarioId);
        const d = ok(await q);
        todos.push(...d);
        if (d.length < 1000) return todos;
      }
    },
    async crearMarcaje(m) { ok(await sb.from('marcajes').insert({ ...m, manual: true })); },
    async actualizarMarcaje(id, c) { ok(await sb.from('marcajes').update({ ...c, manual: true }).eq('id', id)); },
    async borrarMarcaje(id) { ok(await sb.from('marcajes').delete().eq('id', id)); },

    async config() { return ok(await sb.from('configuracion').select('*').eq('id', 1).single()); },
    async guardarConfig(c) {
      ok(await sb.from('configuracion').update({ ...c, actualizado_en: new Date().toISOString() }).eq('id', 1));
    },
  };
}

// ---------------------------------------------------------------- Demo
// Simula el servidor con las mismas reglas, guardando en localStorage.
const CLAVE = 'asistencia-demo-v1';
const TZ_DEMO = 'America/Mexico_City';

function sembrar() {
  const gente = [
    { id: 'u1', nombre: 'Ana Torres', email: 'ana@empresa-demo.mx', numero_empleado: '001', rol: 'admin', activo: true },
    { id: 'u2', nombre: 'Luis Ramírez', email: 'luis@empresa-demo.mx', numero_empleado: '014', rol: 'usuario', activo: true },
    { id: 'u3', nombre: 'María López', email: 'maria@empresa-demo.mx', numero_empleado: '022', rol: 'usuario', activo: true },
    { id: 'u4', nombre: 'Jorge Méndez', email: 'jorge@empresa-demo.mx', numero_empleado: '031', rol: 'usuario', activo: true },
    { id: 'u5', nombre: 'Sofía Herrera', email: 'sofia@empresa-demo.mx', numero_empleado: '', rol: 'usuario', activo: false },
  ].map((p) => ({ ...p, creado_en: new Date(Date.now() - 30 * 864e5).toISOString() }));
  const marcajes = [];
  let id = 1, semilla = 7;
  const azar = (n) => { semilla = (semilla * 9301 + 49297) % 233280; return Math.floor((semilla / 233280) * n); };
  const hoy = partes(new Date(), TZ_DEMO);
  const ahora = Date.now();
  for (let d = 15; d >= 0; d--) {
    const base = new Date(Date.UTC(hoy.y, hoy.m - 1, hoy.d - d));
    const dow = base.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const fecha = base.toISOString().slice(0, 10);
    for (const p of gente.filter((g) => g.activo)) {
      if (azar(12) === 0) continue; // falta
      const e = aUTC(fecha, 7 + (azar(3) ? 1 : 0), azar(30) + (azar(2) ? 30 : 0), TZ_DEMO);
      const s = aUTC(fecha, 16 + azar(2), azar(59), TZ_DEMO);
      if (e.getTime() > ahora) continue;
      marcajes.push({ id: id++, usuario_id: p.id, tipo: 'entrada', marcado_en: e.toISOString(), nota: null, manual: false, registrado_por: p.id });
      if (s.getTime() < ahora) {
        marcajes.push({ id: id++, usuario_id: p.id, tipo: 'salida', marcado_en: s.toISOString(), nota: null, manual: false, registrado_por: p.id });
      }
    }
  }
  return {
    perfiles: gente,
    marcajes,
    sig: id,
    config: { id: 1, empresa_nombre: 'Empresa Demo S.A. de C.V.', logo: null, zona_horaria: TZ_DEMO },
    sesion: null,
  };
}

function crearApiDemo() {
  let db;
  try { db = JSON.parse(localStorage.getItem(CLAVE)); } catch { db = null; }
  if (!db) db = sembrar();
  const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(db)); } catch { /* sin almacenamiento */ } };
  guardar();
  const yo = () => db.perfiles.find((p) => p.id === db.sesion) || null;
  const esAdmin = () => { const p = yo(); return !!p && p.rol === 'admin' && p.activo; };
  const exigirAdmin = () => { if (!esAdmin()) throw new Error('No tienes permiso para esa acción.'); };
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const espera = () => new Promise((r) => setTimeout(r, 120));
  let oyente = () => {};
  const ordenar = () => db.marcajes.sort((a, b) => a.marcado_en.localeCompare(b.marcado_en) || a.id - b.id);

  return {
    demo: true,
    async usuario() { const p = yo(); return p ? { id: p.id, email: p.email } : null; },
    alCambiarSesion(cb) { oyente = cb; },
    async entrarComo(id) { db.sesion = id; guardar(); oyente('SIGNED_IN', { id }); },
    async entrar() { throw new Error('En la demo usa los botones de acceso rápido.'); },
    async registrar() { throw new Error('En la demo no se pueden crear cuentas.'); },
    async recuperar() { throw new Error('No disponible en la demo.'); },
    async nuevaContrasena() {},
    async salir() { db.sesion = null; guardar(); oyente('SIGNED_OUT', null); },
    async reiniciarDemo() { db = sembrar(); guardar(); },

    async miPerfil(uid) { await espera(); return copia(db.perfiles.find((p) => p.id === uid)); },
    async perfiles() {
      await espera();
      const lista = esAdmin() ? db.perfiles : db.perfiles.filter((p) => p.id === db.sesion);
      return copia(lista).sort((a, b) => a.nombre.localeCompare(b.nombre));
    },
    async actualizarPerfil(id, c) {
      exigirAdmin();
      const p = db.perfiles.find((x) => x.id === id);
      const quedaAdmin = (c.rol ?? p.rol) === 'admin' && (c.activo ?? p.activo);
      if (p.rol === 'admin' && p.activo && !quedaAdmin &&
          !db.perfiles.some((x) => x.id !== id && x.rol === 'admin' && x.activo)) {
        throw new Error('Debe quedar al menos un administrador activo.');
      }
      Object.assign(p, { nombre: c.nombre ?? p.nombre, numero_empleado: c.numero_empleado ?? p.numero_empleado, rol: c.rol ?? p.rol, activo: c.activo ?? p.activo });
      guardar();
    },

    async marcar(tipo, nota) {
      await espera();
      const p = yo();
      if (!p) throw new Error('No hay sesión iniciada.');
      if (!p.activo) throw new Error('Tu cuenta aún no está activa. Pide a un administrador que la active.');
      const mios = db.marcajes.filter((m) => m.usuario_id === p.id);
      const ultimo = mios[mios.length - 1];
      if (tipo === 'entrada' && ultimo?.tipo === 'entrada') throw new Error('Ya tienes una entrada abierta. Marca tu salida primero.');
      if (tipo === 'salida' && (!ultimo || ultimo.tipo === 'salida')) throw new Error('No tienes una entrada abierta para marcar salida.');
      const m = { id: db.sig++, usuario_id: p.id, tipo, marcado_en: new Date().toISOString(), nota: (nota || '').trim().slice(0, 300) || null, manual: false, registrado_por: p.id };
      db.marcajes.push(m); ordenar(); guardar();
      return copia(m);
    },
    async ultimoMarcaje(uid) {
      const mios = db.marcajes.filter((m) => m.usuario_id === uid);
      return mios.length ? copia(mios[mios.length - 1]) : null;
    },
    async marcajes({ desde, hasta, usuarioId } = {}) {
      await espera();
      return copia(db.marcajes.filter((m) =>
        (esAdmin() || m.usuario_id === db.sesion) &&
        (!usuarioId || m.usuario_id === usuarioId) &&
        (!desde || m.marcado_en >= desde.toISOString()) &&
        (!hasta || m.marcado_en < hasta.toISOString())));
    },
    async crearMarcaje(m) {
      exigirAdmin();
      db.marcajes.push({ id: db.sig++, nota: null, ...m, manual: true }); ordenar(); guardar();
    },
    async actualizarMarcaje(id, c) {
      exigirAdmin();
      Object.assign(db.marcajes.find((m) => m.id === id), c, { manual: true }); ordenar(); guardar();
    },
    async borrarMarcaje(id) {
      exigirAdmin();
      db.marcajes = db.marcajes.filter((m) => m.id !== id); guardar();
    },

    async config() { return copia(db.config); },
    async guardarConfig(c) { exigirAdmin(); Object.assign(db.config, c); guardar(); },
  };
}
