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
  [/database error saving new user/i, 'Tu correo no está dado de alta. Pide al administrador que te agregue.'],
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
    // Dar de baja = desactivar (no borra su historial). El servidor guarda la fecha.
    async darDeBaja(id, baja = true) { ok(await sb.from('perfiles').update({ activo: !baja }).eq('id', id)); },
    // Alta de trabajadores (solo administradores; lo valida el servidor).
    async agregarTrabajador({ email, nombre, numero, rol }) {
      return ok(await sb.rpc('agregar_trabajador', { p_email: email, p_nombre: nombre, p_numero: numero || null, p_rol: rol || 'usuario' }));
    },
    async altas() { return ok(await sb.from('altas').select('*').order('creado_en', { ascending: false })); },
    async quitarAlta(email) { ok(await sb.from('altas').delete().eq('email', email)); },
    // Quién está dentro y quién fuera ahora (solo administradores).
    async presencia() { return ok(await sb.rpc('presencia')); },

    // tipo null = el servidor decide (entrada si estaba fuera, salida si estaba dentro).
    async marcar(tipo, nota, codigo, celular) {
      const r = ok(await sb.rpc('registrar_marcaje', { p_tipo: tipo || null, p_nota: nota || null, p_codigo: codigo || null, p_dispositivo: celular || null }));
      if (!r.ok) throw new Error(r.error);
      return r.marcaje;
    },
    // Kiosco (la pantalla de la entrada). La llave del kiosco solo la da un administrador.
    async tokenKiosco(regenerar = false) { return ok(await sb.rpc('token_kiosco', { p_regenerar: regenerar })); },
    async kioscoCodigo(llave) { return ok(await sb.rpc('kiosco_codigo', { p_kiosco: llave })); },
    async kioscoRecientes(llave) { return ok(await sb.rpc('kiosco_recientes', { p_kiosco: llave })); },
    // El administrador libera el celular ligado a un trabajador.
    async liberarCelular(id) { ok(await sb.rpc('liberar_celular', { p_usuario: id })); },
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
const CLAVE = 'asistencia-demo-v2';
const LLAVE_DEMO = 'demo-kiosco-0123456789abcdef0123456789abcdef';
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
    config: { id: 1, empresa_nombre: 'Empresa Demo S.A. de C.V.', logo: null, zona_horaria: TZ_DEMO, exigir_qr: true, solo_dados_de_alta: false },
    codigos: [],
    usos: [],
    altas: [],
    sesion: null,
  };
}

function crearApiDemo() {
  let db;
  try { db = JSON.parse(localStorage.getItem(CLAVE)); } catch { db = null; }
  if (!db) db = sembrar();
  db.altas ??= [];
  db.codigos ??= []; db.usos ??= []; delete db.pases;
  const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(db)); } catch { /* sin almacenamiento */ } };
  guardar();
  const yo = () => db.perfiles.find((p) => p.id === db.sesion) || null;
  const esAdmin = () => { const p = yo(); return !!p && p.rol === 'admin' && p.activo; };
  const exigirAdmin = () => { if (!esAdmin()) throw new Error('No tienes permiso para esa acción.'); };
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const espera = () => new Promise((r) => setTimeout(r, 120));
  let oyente = () => {};
  // Toma lo que otra pestaña (el kiosco o el "celular" de la demo) guardó.
  const leerOtros = () => {
    try {
      const otro = JSON.parse(localStorage.getItem(CLAVE));
      if (otro) Object.assign(db, { marcajes: otro.marcajes, perfiles: otro.perfiles, codigos: otro.codigos || [], usos: otro.usos || [], sig: Math.max(db.sig, otro.sig) });
    } catch { /* sin almacenamiento */ }
  };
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
      if (p.activo && c.activo === false && id === db.sesion) throw new Error('No puedes darte de baja a ti mismo.');
      const quedaAdmin = (c.rol ?? p.rol) === 'admin' && (c.activo ?? p.activo);
      if (p.rol === 'admin' && p.activo && !quedaAdmin &&
          !db.perfiles.some((x) => x.id !== id && x.rol === 'admin' && x.activo)) {
        throw new Error('Debe quedar al menos un administrador activo.');
      }
      const antes = p.activo;
      Object.assign(p, { nombre: c.nombre ?? p.nombre, numero_empleado: c.numero_empleado ?? p.numero_empleado, rol: c.rol ?? p.rol, activo: c.activo ?? p.activo });
      if (antes && !p.activo) { p.baja_en = new Date().toISOString(); p.dispositivo_id = null; p.dispositivo_en = null; }
      else if (p.activo) p.baja_en = null;
      guardar();
    },
    async darDeBaja(id, baja = true) { await this.actualizarPerfil(id, { activo: !baja }); },
    async agregarTrabajador({ email, nombre, numero, rol }) {
      exigirAdmin();
      const e = String(email || '').trim().toLowerCase(), n = String(nombre || '').trim().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Escribe un correo válido.');
      if (!n) throw new Error('Escribe el nombre del trabajador.');
      const datos = { nombre: n, numero_empleado: String(numero || '').trim() || null, rol: rol === 'admin' ? 'admin' : 'usuario' };
      const p = db.perfiles.find((x) => (x.email || '').toLowerCase() === e);
      if (p) { Object.assign(p, datos, { activo: true, baja_en: null }); guardar(); return 'existente'; }
      db.altas = db.altas.filter((a) => a.email !== e);
      db.altas.unshift({ email: e, ...datos, creado_en: new Date().toISOString(), creado_por: db.sesion });
      guardar();
      return 'pendiente';
    },
    async altas() { exigirAdmin(); return copia(db.altas); },
    async quitarAlta(email) { exigirAdmin(); db.altas = db.altas.filter((a) => a.email !== email); guardar(); },
    async presencia() {
      exigirAdmin();
      await espera();
      leerOtros();
      return db.perfiles.filter((p) => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => {
        const mios = db.marcajes.filter((m) => m.usuario_id === p.id);
        const u = mios[mios.length - 1];
        return { id: p.id, nombre: p.nombre, numero_empleado: p.numero_empleado, dentro: u?.tipo === 'entrada', ultimo_marcaje: u?.marcado_en || null };
      });
    },

    async marcar(tipo, nota, codigo, celular) {
      await espera();
      leerOtros();
      const p = yo();
      if (!p) throw new Error('No hay sesión iniciada.');
      if (!p.activo && p.baja_en) throw new Error('Tu cuenta fue dada de baja. Ya no puedes marcar.');
      if (!p.activo) throw new Error('Tu cuenta aún no está activa. Pide a un administrador que la active.');
      const disp = (celular || '').trim() || null;
      if (disp && (disp.length < 16 || disp.length > 64)) throw new Error('Identificador de celular inválido. Recarga la página.');
      if (p.dispositivo_id && disp !== p.dispositivo_id) throw new Error('Tu cuenta ya está ligada a otro celular. Si cambiaste de teléfono o de navegador, pide al administrador que libere tu celular.');
      if (disp && !p.dispositivo_id && db.perfiles.some((x) => x.id !== p.id && x.dispositivo_id === disp)) throw new Error('Este celular ya está ligado a la cuenta de otra persona. Cada quien marca desde su propio celular.');
      let cod = null;
      if (db.config.exigir_qr || codigo) {
        if (!codigo) throw new Error('Para marcar, escanea con tu celular el QR de la pantalla de la entrada.');
        if (db.config.exigir_qr && !disp) throw new Error('No se pudo identificar tu celular. Recarga la página e inténtalo otra vez.');
        cod = db.codigos.find((x) => x.token === codigo.trim());
        if (!cod) throw new Error('Ese QR no es válido. Escanea el que está ahora en la pantalla.');
        if (cod.vence_en < new Date().toISOString()) throw new Error('Ese QR ya cambió. Escanea el que está ahora en la pantalla.');
        if (db.usos.some((u) => u.token === cod.token && u.usuario_id === p.id)) throw new Error('Ya usaste este QR. Espera el siguiente (cambia cada 30 segundos).');
      }
      const mios = db.marcajes.filter((m) => m.usuario_id === p.id);
      const ultimo = mios[mios.length - 1];
      if (!tipo) tipo = ultimo?.tipo === 'entrada' ? 'salida' : 'entrada';
      if (tipo === 'entrada' && ultimo?.tipo === 'entrada') throw new Error('Ya tienes una entrada abierta. Marca tu salida primero.');
      if (tipo === 'salida' && (!ultimo || ultimo.tipo === 'salida')) throw new Error('No tienes una entrada abierta para marcar salida.');
      if (disp && !p.dispositivo_id) { p.dispositivo_id = disp; p.dispositivo_en = new Date().toISOString(); }
      const m = { id: db.sig++, usuario_id: p.id, tipo, marcado_en: new Date().toISOString(), nota: (nota || '').trim().slice(0, 300) || null, manual: false, registrado_por: p.id };
      db.marcajes.push(m); ordenar();
      if (cod) db.usos.push({ token: cod.token, usuario_id: p.id, marcaje_id: m.id, usado_en: m.marcado_en });
      guardar();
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

    async tokenKiosco() { exigirAdmin(); return LLAVE_DEMO; },
    async kioscoCodigo(llave) {
      if (llave !== LLAVE_DEMO) throw new Error('Este dispositivo no está autorizado como kiosco.');
      leerOtros();
      const hex = () => Math.floor(Math.random() * 16).toString(16);
      const ahora = Date.now();
      db.codigos = db.codigos.filter((c) => Date.parse(c.vence_en) > ahora - 864e5);
      const c = { token: Array.from({ length: 32 }, hex).join(''), creado_en: new Date(ahora).toISOString(), vence_en: new Date(ahora + 45000).toISOString() };
      db.codigos.push(c); guardar();
      return { codigo: c.token, vence_en: c.vence_en };
    },
    async kioscoRecientes(llave) {
      if (llave !== LLAVE_DEMO) throw new Error('Este dispositivo no está autorizado como kiosco.');
      leerOtros();
      const desde = new Date(Date.now() - 120000).toISOString();
      return db.usos.filter((u) => u.usado_en > desde).sort((a, b) => b.usado_en.localeCompare(a.usado_en)).slice(0, 6).map((u) => {
        const m = db.marcajes.find((x) => x.id === u.marcaje_id);
        return { nombre: db.perfiles.find((p) => p.id === u.usuario_id)?.nombre, tipo: m?.tipo, marcado_en: m?.marcado_en };
      });
    },
    async liberarCelular(id) {
      exigirAdmin();
      const p = db.perfiles.find((x) => x.id === id);
      if (p) { p.dispositivo_id = null; p.dispositivo_en = null; guardar(); }
    },
    llaveDemo: LLAVE_DEMO,
    personasDemo() { return db.perfiles.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre })); },

    async config() { return copia(db.config); },
    async guardarConfig(c) { exigirAdmin(); Object.assign(db.config, c); guardar(); },
  };
}
