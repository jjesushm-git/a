import { crearApi } from './api.js';
import * as T from './tiempo.js';

// ------------------------------------------------------------ utilidades
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const E = { api: null, user: null, perfil: null, cfg: null, vista: 'reloj', recuperando: false, tick: null, perfiles: [], reg: null, hist: null, kiosco: null, codigo: null, presTimer: null, presAbierto: null };
// Almacenamiento seguro (algunos navegadores lo bloquean).
const guardado = {
  leer(tipo, k) { try { return window[tipo].getItem(k); } catch { return null; } },
  poner(tipo, k, v) { try { v == null ? window[tipo].removeItem(k) : window[tipo].setItem(k, v); } catch { /* sin almacenamiento */ } },
};
const LLAVE_KIOSCO = 'asistencia-kiosco', LLAVE_CODIGO = 'asistencia-codigo', LLAVE_CELULAR = 'asistencia-celular';
// Código del QR de la entrada. Llega en la dirección (?t=...) al escanear con la cámara.
function ponerCodigo(v) {
  E.codigo = v || null;
  guardado.poner('sessionStorage', LLAVE_CODIGO, E.codigo ? JSON.stringify({ c: E.codigo, t: Date.now() }) : null);
}
const codigoDeTexto = (texto) => {
  const t = String(texto || '').trim();
  if (/^[0-9a-f]{32}$/i.test(t)) return t.toLowerCase();
  try { const v = new URL(t).searchParams.get('t'); if (/^[0-9a-f]{32}$/i.test(v || '')) return v.toLowerCase(); } catch { /* no es dirección */ }
  return null;
};
function leerCodigoDeDireccion() {
  let params;
  try { params = new URLSearchParams(location.search); } catch { params = new URLSearchParams(); }
  const c = codigoDeTexto(params.get('t'));
  if (params.has('t')) {
    params.delete('t');
    const q = params.toString();
    try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch { /* sin historial */ }
  }
  if (c) return ponerCodigo(c);
  try {
    const g = JSON.parse(guardado.leer('sessionStorage', LLAVE_CODIGO));
    if (g && Date.now() - g.t < 3 * 60000) { E.codigo = g.c; return; }
  } catch { /* nada guardado */ }
  ponerCodigo(null);
}
// Identificador de este celular: se crea una vez y se guarda en el navegador.
function idCelular() {
  if (E.api?.demo) return 'demo-celular-de-' + (E.user?.id || 'nadie');
  let v = guardado.leer('localStorage', LLAVE_CELULAR);
  if (!/^[0-9a-f]{32}$/.test(v || '')) {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    v = [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
    guardado.poner('localStorage', LLAVE_CELULAR, v);
  }
  return v;
}
const tz = () => E.cfg?.zona_horaria || 'America/Mexico_City';
const esAdmin = () => E.perfil?.rol === 'admin' && E.perfil?.activo;
const hoyISO = () => T.fechaISO(new Date(), tz());
const nombreDe = (id) => E.perfiles.find((p) => p.id === id)?.nombre || '(sin nombre)';
// Nombre que abre el registro de esa persona (solo lo ve el administrador).
const enlaceNombre = (id, texto) => (esAdmin()
  ? `<button type="button" class="enlace" data-ver="${esc(id)}" title="Ver su registro">${esc(texto ?? nombreDe(id))}</button>`
  : esc(texto ?? nombreDe(id)));
function verRegistro(id) {
  if (!esAdmin()) return;
  const hoy = hoyISO();
  E.reg ??= { desde: hoy.slice(0, 8) + '01', hasta: hoy, usuario: '', modo: 'jornadas', datos: [] };
  E.reg.usuario = id;
  E.vista = 'registros';
  marco($('#app'));
  window.scrollTo?.(0, 0);
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest?.('[data-ver]');
  if (b) { ev.preventDefault(); verRegistro(b.dataset.ver); }
});

function aviso(texto, error = false) {
  const d = document.createElement('div');
  d.textContent = texto;
  if (error) d.className = 'error';
  $('#aviso').replaceChildren(d);
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => d.remove(), error ? 6000 : 3500);
}
async function intentar(fn, boton) {
  if (boton) boton.disabled = true;
  try { return await fn(); } catch (e) { aviso(e.message || String(e), true); } finally { if (boton) boton.disabled = false; }
}
// Etiquetas para tablas apiladas en teléfono.
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });
setInterval(() => E.tick?.(), 1000);

// ------------------------------------------------------------ modal
function modal(html, alAbrir) {
  const m = $('#modal');
  m.innerHTML = `<div class="caja" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  const cerrar = () => { m.hidden = true; m.innerHTML = ''; };
  m.onclick = (e) => { if (e.target === m) cerrar(); };
  document.onkeydown = (e) => { if (e.key === 'Escape' && !m.hidden) cerrar(); };
  $$('[data-cerrar]', m).forEach((b) => (b.onclick = cerrar));
  alAbrir?.(m, cerrar);
  $('input,select,button', m)?.focus();
}
function confirmar(texto, etiqueta = 'Sí, borrar') {
  return new Promise((res) => modal(`<h3>${esc(texto)}</h3>
    <div class="fila-acciones"><button class="primario" id="si">${esc(etiqueta)}</button><button data-cerrar>Cancelar</button></div>`,
  (m, cerrar) => { $('#si', m).onclick = () => { cerrar(); res(true); }; $$('[data-cerrar]', m).forEach((b) => b.addEventListener('click', () => res(false))); }));
}

// ------------------------------------------------------------ arranque
async function iniciar() {
  leerCodigoDeDireccion();
  E.kiosco = guardado.leer('localStorage', LLAVE_KIOSCO);
  try {
    E.api = await crearApi();
  } catch (e) {
    $('#app').innerHTML = `<div class="envoltura"><p class="cargando">No se pudo conectar: ${esc(e.message)}</p></div>`;
    return;
  }
  try { E.cfg = await E.api.config(); } catch { E.cfg = { empresa_nombre: 'Control de asistencia', logo: null, zona_horaria: 'America/Mexico_City' }; }
  if (E.api.enRecuperacion?.()) E.recuperando = true;
  E.api.alCambiarSesion((ev, u) => {
    if (ev === 'PASSWORD_RECOVERY') { E.recuperando = true; render(); return; }
    if (ev === 'INITIAL_SESSION') return;
    if ((u?.id || null) !== (E.user?.id || null)) cargarSesion();
  });
  await cargarSesion();
}

async function cargarSesion() {
  E.user = await E.api.usuario();
  E.perfil = null;
  if (E.user) {
    try { E.perfil = await E.api.miPerfil(E.user.id); }
    catch (e) { aviso('No se encontró tu perfil. ¿Corriste el archivo esquema.sql en Supabase? ' + e.message, true); }
    try { E.cfg = await E.api.config(); } catch { /* se queda la anterior */ }
    E.vista = 'reloj';
  }
  render();
}

function render() {
  E.tick = null;
  const app = $('#app');
  if (E.recuperando) return vistaNuevaContrasena(app);
  if (E.kiosco) return vistaKiosco(app);
  if (!E.user) return vistaAcceso(app);
  if (!E.perfil) return vistaPendiente(app, 'No se pudo cargar tu perfil.');
  if (!E.perfil.activo && E.perfil.baja_en) return vistaPendiente(app, 'Tu cuenta fue dada de baja. Ya no puedes marcar ni ver registros. Si es un error, habla con un administrador.');
  if (!E.perfil.activo) return vistaPendiente(app, 'Tu cuenta está pendiente de activación. Pide a un administrador que la active.');
  marco(app);
}

const cintaDemo = () => (E.api.demo ? `<div class="demo-cinta">Modo demostración: los datos de ejemplo se guardan solo en este navegador.<button id="reiniciar-demo">Reiniciar datos</button></div>` : '');
function enlazarDemo() {
  const b = $('#reiniciar-demo');
  if (b) b.onclick = async () => { await E.api.reiniciarDemo(); E.cfg = await E.api.config(); await cargarSesion(); aviso('Datos de ejemplo restablecidos.'); };
}
const logoImg = (cls = '') => (E.cfg?.logo ? `<img class="${cls}" src="${esc(E.cfg.logo)}" alt="Logo de ${esc(E.cfg.empresa_nombre)}">` : '');

// ------------------------------------------------------------ acceso
function vistaAcceso(app, modo = 'entrar') {
  const titulos = { entrar: 'Entrar', registrar: 'Crear cuenta', recuperar: 'Recuperar contraseña' };
  const formulario = E.api.demo
    ? `<form id="f">
        <h2>Prueba la demo</h2>
        <p class="nota">Entra con un usuario de ejemplo. En tu sitio real aquí aparece el acceso con correo y contraseña.</p>
        <button class="primario" type="button" data-demo="u1">Entrar como administradora (Ana)</button>
        <button type="button" data-demo="u2">Entrar como trabajador (Luis)</button>
        <button type="button" data-demo="u3">Entrar como trabajadora (María)</button>
        <button type="button" id="kiosco-demo">Abrir la pantalla de kiosco</button>
        <p class="nota">La pantalla de kiosco va en la entrada: muestra un QR que cambia cada 30 segundos y cada quien lo escanea con su celular.</p>
      </form>`
    : `<form id="f" novalidate>
        <h2>${titulos[modo]}</h2>
        ${modo === 'registrar' ? '<label>Nombre completo<input name="nombre" required autocomplete="name" maxlength="120"></label>' : ''}
        <label>Correo<input name="email" type="email" required autocomplete="email"></label>
        ${modo !== 'recuperar' ? `<label>Contraseña<input name="pass" type="password" required minlength="6" autocomplete="${modo === 'entrar' ? 'current-password' : 'new-password'}"></label>` : ''}
        <button class="primario" type="submit">${modo === 'entrar' ? 'Entrar' : modo === 'registrar' ? 'Crear cuenta' : 'Enviar enlace'}</button>
        <div class="fila-acciones">
          ${modo !== 'entrar' ? '<button type="button" class="enlace" data-modo="entrar">Ya tengo cuenta</button>' : '<button type="button" class="enlace" data-modo="registrar">Crear cuenta nueva</button>'}
          ${modo !== 'recuperar' ? '<button type="button" class="enlace" data-modo="recuperar">Olvidé mi contraseña</button>' : ''}
        </div>
        ${modo === 'registrar' ? '<p class="nota">Tu cuenta quedará pendiente hasta que un administrador la active.</p>' : ''}
        <button type="button" class="enlace" id="usar-kiosco">Usar este dispositivo como pantalla de kiosco</button>
      </form>`;
  app.innerHTML = `${cintaDemo()}<div class="acceso">
    <div class="lado">${logoImg()}<h1>${esc(E.cfg.empresa_nombre)}</h1>
      <div class="grande" id="hora-acceso">--:--</div><div id="dia-acceso" style="text-transform:capitalize"></div>
      <p style="opacity:.75">Registro de entradas y salidas</p></div>
    ${formulario}</div>`;
  if (E.codigo && !E.api.demo) $('#f').insertAdjacentHTML('afterbegin', '<p class="panel" style="border-color:var(--acento)"><b>QR recibido.</b> Entra con tu cuenta y tu entrada o salida se registra sola. Si tardas más de medio minuto, vuelve a escanear el QR de la pantalla.</p>');
  enlazarDemo();
  if ($('#kiosco-demo')) $('#kiosco-demo').onclick = () => activarKiosco(E.api.llaveDemo);
  if ($('#usar-kiosco')) $('#usar-kiosco').onclick = () => modal(`<h3>Pantalla de kiosco</h3>
      <p class="nota">Pega la llave del kiosco. Un administrador la obtiene en <b>Empresa → Pantalla de kiosco</b>.</p>
      <label>Llave del kiosco<input id="llave" autocomplete="off" spellcheck="false"></label>
      <div class="fila-acciones"><button class="primario" id="ok-llave">Activar</button><button data-cerrar>Cancelar</button></div>`,
  (caja, cerrar) => { $('#ok-llave', caja).onclick = (ev) => intentar(async () => {
    const llave = $('#llave', caja).value.trim();
    await E.api.kioscoCodigo(llave);   // valida la llave
    cerrar(); activarKiosco(llave);
  }, ev.currentTarget); });
  E.tick = () => { const n = new Date(); $('#hora-acceso').textContent = T.horaHM(n, tz()); $('#dia-acceso').textContent = T.fechaLarga(n, tz()); };
  E.tick();
  $$('[data-demo]').forEach((b) => (b.onclick = () => E.api.entrarComo(b.dataset.demo)));
  $$('[data-modo]').forEach((b) => (b.onclick = () => vistaAcceso(app, b.dataset.modo)));
  const f = $('#f');
  if (E.api.demo) return;
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    if (!d.email || (modo !== 'recuperar' && !d.pass) || (modo === 'registrar' && !d.nombre?.trim())) return aviso('Completa todos los campos.', true);
    intentar(async () => {
      if (modo === 'entrar') await E.api.entrar(d.email.trim(), d.pass);
      if (modo === 'registrar') {
        const r = await E.api.registrar(d.email.trim(), d.pass, d.nombre.trim());
        if (r.confirmarCorreo) { aviso('Te enviamos un correo para confirmar tu cuenta.'); vistaAcceso(app, 'entrar'); }
      }
      if (modo === 'recuperar') { await E.api.recuperar(d.email.trim()); aviso('Si el correo existe, te llegará un enlace para cambiar tu contraseña.'); }
    }, $('button[type=submit]', f));
  };
}

function vistaNuevaContrasena(app) {
  app.innerHTML = `<div class="envoltura"><main><form class="panel" id="f" style="max-width:460px;display:grid;gap:14px">
    <h2>Nueva contraseña</h2>
    <label>Contraseña nueva<input name="a" type="password" minlength="6" required autocomplete="new-password"></label>
    <label>Repítela<input name="b" type="password" minlength="6" required autocomplete="new-password"></label>
    <button class="primario">Guardar</button></form></main></div>`;
  $('#f').onsubmit = (ev) => {
    ev.preventDefault();
    const { a, b } = Object.fromEntries(new FormData(ev.target));
    if (a.length < 6) return aviso('Usa al menos 6 caracteres.', true);
    if (a !== b) return aviso('Las contraseñas no coinciden.', true);
    intentar(async () => { await E.api.nuevaContrasena(a); E.recuperando = false; aviso('Contraseña actualizada.'); await cargarSesion(); });
  };
}

function vistaPendiente(app, texto) {
  app.innerHTML = `${cintaDemo()}<div class="envoltura"><main><div class="panel" style="max-width:560px">
    ${logoImg()}<h2>Hola${E.perfil ? ', ' + esc(E.perfil.nombre) : ''}</h2><p>${esc(texto)}</p>
    <div class="fila-acciones"><button class="primario" id="otra">Volver a revisar</button><button id="salir">Salir</button></div></div></main></div>`;
  enlazarDemo();
  $('#otra').onclick = cargarSesion;
  $('#salir').onclick = () => E.api.salir();
}

// ------------------------------------------------------------ marco
const PESTANAS = [
  ['reloj', 'Marcar', false], ['historial', 'Mi historial', false],
  ['registros', 'Registros', true], ['trabajadores', 'Trabajadores', true], ['empresa', 'Empresa', true],
];
function marco(app) {
  app.innerHTML = `${cintaDemo()}<header class="barra"><div class="envoltura">
      <div class="marca">${logoImg()}<span>${esc(E.cfg.empresa_nombre)}</span></div>
      <nav class="pestanas" aria-label="Secciones">${PESTANAS.filter(([, , adm]) => !adm || esAdmin())
        .map(([id, t]) => `<button data-vista="${id}" ${E.vista === id ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>
      <span class="quien">${esc(E.perfil.nombre)} · ${esAdmin() ? 'Administrador' : 'Trabajador'}</span>
      <button class="salir" id="salir">Salir</button></div></header>
    <main class="envoltura" id="main"><p class="cargando">Cargando…</p></main>`;
  enlazarDemo();
  $$('[data-vista]').forEach((b) => (b.onclick = () => { E.vista = b.dataset.vista; marco(app); }));
  $('#salir').onclick = () => E.api.salir();
  const vistas = { reloj: vistaReloj, historial: vistaHistorial, registros: vistaRegistros, trabajadores: vistaTrabajadores, empresa: vistaEmpresa };
  E.tick = null;
  clearInterval(E.presTimer); E.presTimer = null;
  (vistas[E.vista] || vistaReloj)($('#main')).catch((e) => aviso(e.message, true));
}

// ------------------------------------------------------------ reloj (marcar)
async function vistaReloj(main) {
  const zona = tz();
  // Si llegó con el QR de la entrada, marca solo (el servidor decide si es entrada o salida).
  if (E.codigo) {
    const codigo = E.codigo;
    ponerCodigo(null);
    try {
      const m = await E.api.marcar(null, '', codigo, idCelular());
      resultado(true, m.tipo === 'entrada' ? 'Entrada registrada' : 'Salida registrada',
        `${E.perfil.nombre}<br><b>${esc(T.horaHM(new Date(m.marcado_en), zona))}</b> · ${esc(T.fechaLarga(new Date(m.marcado_en), zona))}`);
    } catch (e) {
      resultado(false, 'No se registró', esc(e.message || String(e)));
    }
  }
  const hoy = hoyISO();
  const [ult, deHoy] = await Promise.all([
    E.api.ultimoMarcaje(E.perfil.id),
    E.api.marcajes({ desde: T.inicioDia(hoy, zona), hasta: T.inicioDia(T.sumarDias(hoy, 1), zona), usuarioId: E.perfil.id }),
  ]);
  if (!main.isConnected) return;
  const dentro = ult?.tipo === 'entrada';
  const cerradas = T.jornadas(deHoy, zona).reduce((s, j) => s + (j.ms || 0), 0);
  const inicio = dentro ? new Date(ult.marcado_en) : null;
  const inicioHoy = T.inicioDia(hoy, zona);
  const exigeQR = !!E.cfg.exigir_qr;
  main.innerHTML = `<div class="reloj">
    <div class="cara">
      <div class="dia" id="dia"></div>
      <div class="hora" id="hora">--:--:--</div>
      <div class="estado ${dentro ? 'dentro' : ''}"><span class="punto"></span>${dentro ? `Dentro desde las ${T.horaHM(inicio, zona)}` : 'Fuera'}</div>
    </div>
    <div class="marcar">
      <h2>${dentro ? 'Termina tu jornada' : 'Empieza tu jornada'}</h2>
      ${exigeQR
        ? `<p class="panel">Abre la <b>cámara de tu celular</b> y apunta al QR de la pantalla de la entrada. Tu ${dentro ? 'salida' : 'entrada'} se registra sola. También puedes escanear desde aquí:</p>
           <button class="enorme ${dentro ? 'salida' : 'primario'}" id="escanear">Escanear QR</button>`
        : `<label>Nota (opcional)<input id="nota" maxlength="300" placeholder="Ej. salida a comisión"></label>
           <button class="enorme ${dentro ? 'salida' : 'primario'}" id="marcar">${dentro ? 'Marcar salida' : 'Marcar entrada'}</button>
           <button id="escanear">Escanear el QR de la entrada</button>`}
      <div class="cifras">
        <div><b id="horas-hoy">—</b><span>Trabajado hoy</span></div>
        <div><b>${ult ? T.horaHM(new Date(ult.marcado_en), zona) : '—'}</b><span>Último marcaje${ult ? ` (${ult.tipo})` : ''}</span></div>
      </div>
      <p class="nota">La hora la registra el servidor al momento de marcar. Tu cuenta solo funciona en tu celular.</p>
    </div></div>`;
  E.tick = () => {
    const n = new Date();
    $('#hora').textContent = T.horaSeg(n, zona);
    $('#dia').textContent = T.fechaLarga(n, zona);
    const extra = inicio ? n - Math.max(inicio, inicioHoy) : 0;
    $('#horas-hoy').textContent = T.duracion(cerradas + extra);
  };
  E.tick();
  $('#escanear').onclick = () => escanear((codigo) => { ponerCodigo(codigo); vistaReloj(main).catch((e) => aviso(e.message, true)); });
  if ($('#marcar')) $('#marcar').onclick = (ev) => intentar(async () => {
    const m = await E.api.marcar(dentro ? 'salida' : 'entrada', $('#nota').value, null, idCelular());
    aviso(`${m.tipo === 'entrada' ? 'Entrada' : 'Salida'} registrada a las ${T.horaHM(new Date(m.marcado_en), zona)}.`);
    await vistaReloj(main);
  }, ev.currentTarget);
}

// Pantalla grande con el resultado del marcaje (para enseñarla si hace falta).
function resultado(ok, titulo, detalleHtml) {
  $('#resultado')?.remove();
  const d = document.createElement('div');
  d.id = 'resultado';
  d.className = 'resultado ' + (ok ? 'bien' : 'mal');
  d.setAttribute('role', 'alertdialog');
  d.innerHTML = `<div class="r-caja"><div class="r-icono">${ok ? '✓' : '!'}</div><h2>${esc(titulo)}</h2><p>${detalleHtml}</p>
    <div class="fila-acciones" style="justify-content:center"><button class="primario" id="r-listo">Listo</button>
    ${E.api?.demo ? '<button id="r-kiosco">Volver a la pantalla de kiosco</button>' : ''}</div></div>`;
  document.body.append(d);
  try { navigator.vibrate?.(ok ? 150 : [80, 60, 80]); } catch { /* sin vibración */ }
  $('#r-listo', d).onclick = () => d.remove();
  if ($('#r-kiosco', d)) $('#r-kiosco', d).onclick = async () => { d.remove(); await E.api.salir(); activarKiosco(E.api.llaveDemo); };
  $('#r-listo', d).focus();
}

// Lector de QR con la cámara (respaldo por si la cámara normal no abre la app).
const JSQR_JS = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
let cargaJsQR = null;
function cargarJsQR() {
  cargaJsQR ??= new Promise((res, rej) => {
    if (window.jsQR) return res(window.jsQR);
    const sc = Object.assign(document.createElement('script'), { src: JSQR_JS, async: true });
    sc.onload = () => (window.jsQR ? res(window.jsQR) : rej(new Error('sin lector')));
    sc.onerror = () => { cargaJsQR = null; rej(new Error('No se pudo cargar el lector de QR.')); };
    document.head.append(sc);
  });
  return cargaJsQR;
}
function escanear(alLeer) {
  if (E.api?.demo) return aviso('En la demo usa la pantalla de kiosco y el botón "Simular escaneo".', true);
  if (!navigator.mediaDevices?.getUserMedia) return aviso('Este navegador no deja usar la cámara aquí. Abre la cámara normal de tu celular y apunta al QR.', true);
  modal(`<h3>Apunta al QR de la pantalla</h3>
    <div class="escaner"><video id="cam" playsinline muted autoplay></video><div class="mira"></div></div>
    <p class="nota" id="cam-nota">Abriendo la cámara…</p>
    <div class="fila-acciones"><button data-cerrar>Cancelar</button></div>`, async (caja, cerrar) => {
    const video = $('#cam', caja), nota = $('#cam-nota', caja);
    let flujo = null, listo = false;
    const parar = () => { listo = true; flujo?.getTracks().forEach((t) => t.stop()); };
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) {
      nota.textContent = e?.name === 'NotAllowedError'
        ? 'No diste permiso para usar la cámara. Puedes abrir la cámara normal de tu celular y apuntar al QR.'
        : 'No se pudo abrir la cámara. Abre la cámara normal de tu celular y apunta al QR.';
      return;
    }
    if (!video.isConnected) return parar();
    video.srcObject = flujo;
    try { await video.play(); } catch { /* algunos navegadores ya reproducen */ }
    nota.textContent = 'Buscando el QR…';
    let detector = null, jsQR = null;
    try { if ('BarcodeDetector' in window) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; }
    if (!detector) { try { jsQR = await cargarJsQR(); } catch (e) { nota.textContent = e.message + ' Abre la cámara normal de tu celular y apunta al QR.'; } }
    const lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
    const leer = async () => {
      if (listo) return;
      if (!video.isConnected) return parar();
      let texto = null;
      try {
        if (video.readyState >= 2) {
          if (detector) texto = (await detector.detect(video))[0]?.rawValue || null;
          else if (jsQR && ctx) {
            lienzo.width = video.videoWidth; lienzo.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            texto = jsQR(ctx.getImageData(0, 0, lienzo.width, lienzo.height).data, lienzo.width, lienzo.height)?.data || null;
          }
        }
      } catch { /* se reintenta */ }
      if (texto) {
        const codigo = codigoDeTexto(texto);
        if (codigo) { parar(); cerrar(); alLeer(codigo); return; }
        nota.textContent = 'Ese QR no es el de la pantalla de la entrada.';
      }
      setTimeout(leer, 250);
    };
    leer();
  });
}

async function vistaHistorial(main) {
  const zona = tz();
  E.hist ??= { desde: T.sumarDias(hoyISO(), -30), hasta: hoyISO() };
  main.innerHTML = `<h2>Mi historial</h2>
    <form class="fila-acciones panel" id="f">
      <label>Desde<input type="date" name="desde" value="${E.hist.desde}"></label>
      <label>Hasta<input type="date" name="hasta" value="${E.hist.hasta}"></label>
      <button class="primario">Ver</button></form>
    <div id="res" style="margin-top:20px"><p class="cargando">Cargando…</p></div>`;
  const cargar = async () => {
    const ms = await E.api.marcajes({ desde: T.inicioDia(E.hist.desde, zona), hasta: T.inicioDia(T.sumarDias(E.hist.hasta, 1), zona), usuarioId: E.perfil.id });
    if (!main.isConnected) return;
    const js = T.jornadas(ms, zona).reverse();
    const total = js.reduce((s, j) => s + (j.ms || 0), 0);
    $('#res').innerHTML = `<div class="resumen"><div><b>${T.duracion(total)}</b><span>Total en el periodo</span></div><div><b>${js.length}</b><span>Jornadas</span></div></div>
      <div class="panel">${tablaJornadas(js, false)}</div>`;
  };
  $('#f').onsubmit = (ev) => { ev.preventDefault(); Object.assign(E.hist, Object.fromEntries(new FormData(ev.target))); intentar(cargar); };
  await cargar();
}

function obs(j) {
  const t = [];
  if (!j.salida) t.push('<span class="etiqueta alerta">Sin salida</span>');
  if (!j.entrada) t.push('<span class="etiqueta alerta">Sin entrada</span>');
  if (j.manual) t.push('<span class="etiqueta">Ajuste manual</span>');
  const notas = [j.entrada?.nota, j.salida?.nota].filter(Boolean).map(esc).join(' · ');
  return t.join(' ') + (notas ? ` <span class="nota">${notas}</span>` : '');
}
function tablaJornadas(js, conNombre) {
  if (!js.length) return '<p class="vacio">No hay registros en este periodo.</p>';
  const zona = tz();
  return `<div class="scroll"><table class="stack"><thead><tr>${conNombre ? '<th>Trabajador</th>' : ''}<th>Fecha</th><th>Entrada</th><th>Salida</th><th class="num">Horas</th><th>Observaciones</th></tr></thead><tbody>
    ${js.map((j) => `<tr>${conNombre ? `<td>${enlaceNombre(j.usuario_id)}</td>` : ''}
      <td>${esc(T.fechaCorta(T.inicioDia(j.fecha, zona), zona))}</td>
      <td>${j.entrada ? T.horaHM(new Date(j.entrada.marcado_en), zona) : '—'}</td>
      <td>${j.salida ? T.horaHM(new Date(j.salida.marcado_en), zona) : '—'}</td>
      <td class="num">${j.ms == null ? '—' : T.horasHM(j.ms)}</td><td>${obs(j)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

// ------------------------------------------------------------ registros (admin)
async function vistaRegistros(main) {
  const zona = tz();
  const hoy = hoyISO();
  E.reg ??= { desde: hoy.slice(0, 8) + '01', hasta: hoy, usuario: '', modo: 'jornadas', datos: [] };
  E.perfiles = await E.api.perfiles();
  if (!main.isConnected) return;
  const R = E.reg;
  const persona = R.usuario ? E.perfiles.find((p) => p.id === R.usuario) : null;
  main.innerHTML = `<h2>Registros de asistencia</h2>
    <section class="presencia" aria-label="Quién está dentro ahora">
      <button type="button" class="pres-tarjeta dentro" data-pres="dentro" aria-expanded="false"><b id="pres-dentro">…</b><span>Dentro ahora</span></button>
      <button type="button" class="pres-tarjeta fuera" data-pres="fuera" aria-expanded="false"><b id="pres-fuera">…</b><span>Fuera ahora</span></button>
      <p class="pres-vivo"><span class="punto" aria-hidden="true"></span><span id="pres-hora">Actualizando…</span></p>
      <div id="pres-lista" class="pres-lista" hidden></div>
    </section>
    ${persona ? `<div class="filtro-persona panel"><div><span class="nota">Registro de</span><h3>${esc(persona.nombre)}</h3>
      <span class="nota">${esc(persona.email || '')}${persona.numero_empleado ? ' · No. ' + esc(persona.numero_empleado) : ''}${persona.activo ? '' : persona.baja_en ? ' · Dado de baja' : ' · Pendiente'}</span></div>
      <button type="button" id="ver-todos">Ver a todos</button></div>` : ''}
    <form class="fila-acciones panel" id="f">
      <label>Desde<input type="date" name="desde" value="${R.desde}" required></label>
      <label>Hasta<input type="date" name="hasta" value="${R.hasta}" required></label>
      <label>Trabajador<select name="usuario"><option value="">Todos</option>
        ${E.perfiles.map((p) => `<option value="${esc(p.id)}" ${p.id === R.usuario ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
      <button class="primario">Buscar</button></form>
    <div class="fila-acciones" style="margin:18px 0">
      <div class="segmento" role="group" aria-label="Vista">
        <button type="button" data-modo="jornadas" aria-pressed="${R.modo === 'jornadas'}">Jornadas</button>
        <button type="button" data-modo="marcajes" aria-pressed="${R.modo === 'marcajes'}">Marcajes</button></div>
      <button id="csv">Descargar CSV</button>
      <button id="csv-det">CSV detallado</button>
      ${E.api.demo ? '<button id="copiar">Copiar CSV</button>' : ''}
      <button id="imprimir">Reporte imprimible</button>
      <button id="nuevo" class="primario">Agregar marcaje</button>
    </div>
    <div id="res"><p class="cargando">Cargando…</p></div>`;

  const pintar = () => {
    const js = T.jornadas(R.datos, zona);
    const total = js.reduce((s, j) => s + (j.ms || 0), 0);
    const abiertas = js.filter((j) => !j.salida || !j.entrada).length;
    const gente = new Set(js.map((j) => j.usuario_id)).size;
    const cuerpo = R.modo === 'jornadas' ? tablaJornadas(js, true) : tablaMarcajes(R.datos);
    $('#res').innerHTML = `<div class="resumen">
      <div><b>${T.duracion(total)}</b><span>Horas en el periodo</span></div>
      <div><b>${js.length}</b><span>Jornadas</span></div>
      <div><b>${gente}</b><span>Trabajadores</span></div>
      <div><b style="color:${abiertas ? 'var(--acento)' : 'inherit'}">${abiertas}</b><span>Incompletas</span></div></div>
      <div class="panel">${cuerpo}</div>`;
    $$('[data-editar]').forEach((b) => (b.onclick = () => modalMarcaje(R.datos.find((m) => m.id == b.dataset.editar), recargar)));
    $$('[data-borrar]').forEach((b) => (b.onclick = async () => {
      if (await confirmar('¿Borrar este marcaje? No se puede deshacer.')) intentar(async () => { await E.api.borrarMarcaje(Number(b.dataset.borrar)); aviso('Marcaje borrado.'); await recargar(); });
    }));
  };
  const recargar = async () => {
    if (R.hasta < R.desde) return aviso('La fecha "hasta" es anterior a "desde".', true);
    R.datos = await E.api.marcajes({ desde: T.inicioDia(R.desde, zona), hasta: T.inicioDia(T.sumarDias(R.hasta, 1), zona), usuarioId: R.usuario || null });
    if (main.isConnected) pintar();
  };
  $('#f').onsubmit = (ev) => { ev.preventDefault(); Object.assign(R, Object.fromEntries(new FormData(ev.target))); intentar(recargar, $('button', ev.target)); };
  $$('[data-modo]').forEach((b) => (b.onclick = () => { R.modo = b.dataset.modo; $$('[data-modo]').forEach((x) => x.setAttribute('aria-pressed', x === b)); pintar(); }));
  $('#csv').onclick = () => descargar(`asistencia_${R.desde}_a_${R.hasta}.csv`, csvJornadas(R.datos));
  $('#csv-det').onclick = () => descargar(`marcajes_${R.desde}_a_${R.hasta}.csv`, csvMarcajes(R.datos));
  if ($('#copiar')) $('#copiar').onclick = async () => { try { await navigator.clipboard.writeText(csvJornadas(R.datos).slice(1)); aviso('CSV copiado. Pégalo en Excel o en un archivo .csv.'); } catch { aviso('No se pudo copiar desde aquí.', true); } };
  $('#imprimir').onclick = () => abrirReporte(R);
  $('#nuevo').onclick = () => modalMarcaje(null, recargar);
  if ($('#ver-todos')) $('#ver-todos').onclick = () => { R.usuario = ''; marco($('#app')); };
  iniciarPresencia(main);
  await recargar();
}

// Tarjetas "Dentro ahora" / "Fuera ahora": se actualizan solas cada 20 segundos.
const CADA_PRESENCIA = 20000;
function iniciarPresencia(main) {
  let datos = [];
  const zona = tz();
  const pintarLista = () => {
    const caja = $('#pres-lista');
    if (!caja) return;
    $$('[data-pres]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.pres === E.presAbierto)));
    if (!E.presAbierto) { caja.hidden = true; return; }
    const dentro = E.presAbierto === 'dentro';
    const gente = datos.filter((p) => p.dentro === dentro);
    caja.hidden = false;
    caja.innerHTML = `<h3>${dentro ? 'Dentro ahora' : 'Fuera ahora'} (${gente.length})</h3>` + (gente.length
      ? `<ul>${gente.map((p) => `<li>${enlaceNombre(p.id, p.nombre)}<span class="nota">${p.ultimo_marcaje
          ? `${dentro ? 'Entró' : 'Salió'}: ${esc(T.fechaHora(new Date(p.ultimo_marcaje), zona))}` : 'Sin marcajes'}</span></li>`).join('')}</ul>`
      : `<p class="vacio">${dentro ? 'Nadie está dentro.' : 'Todos están dentro.'}</p>`);
  };
  const actualizar = async () => {
    if (!main.isConnected) { clearInterval(E.presTimer); E.presTimer = null; return; }
    if (document.hidden) return;
    try {
      datos = await E.api.presencia();
      if (!main.isConnected) return;
      $('#pres-dentro').textContent = datos.filter((p) => p.dentro).length;
      $('#pres-fuera').textContent = datos.filter((p) => !p.dentro).length;
      $('#pres-hora').textContent = `En vivo · actualizado ${T.horaSeg(new Date(), zona)}`;
      pintarLista();
    } catch (e) {
      if ($('#pres-hora')) $('#pres-hora').textContent = 'No se pudo actualizar: ' + e.message;
    }
  };
  $$('[data-pres]').forEach((b) => (b.onclick = () => { E.presAbierto = E.presAbierto === b.dataset.pres ? null : b.dataset.pres; pintarLista(); }));
  clearInterval(E.presTimer);
  E.presTimer = setInterval(actualizar, CADA_PRESENCIA);
  actualizar();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && E.presTimer && E.vista === 'registros') $('[data-pres]') && iniciarPresencia($('#main')); });

function tablaMarcajes(datos) {
  if (!datos.length) return '<p class="vacio">No hay marcajes en este periodo.</p>';
  const zona = tz();
  return `<div class="scroll"><table class="stack"><thead><tr><th>Trabajador</th><th>Fecha y hora</th><th>Tipo</th><th>Origen</th><th>Nota</th><th></th></tr></thead><tbody>
    ${[...datos].reverse().map((m) => `<tr><td>${enlaceNombre(m.usuario_id)}</td>
      <td>${esc(T.fechaHora(new Date(m.marcado_en), zona))}</td>
      <td><span class="etiqueta ${m.tipo === 'entrada' ? 'ok' : ''}">${m.tipo === 'entrada' ? 'Entrada' : 'Salida'}</span></td>
      <td>${m.manual ? `Manual (${esc(nombreDe(m.registrado_por))})` : 'Reloj'}</td><td>${esc(m.nota || '')}</td>
      <td style="white-space:nowrap"><button class="chico" data-editar="${m.id}">Editar</button> <button class="chico" data-borrar="${m.id}">Borrar</button></td></tr>`).join('')}
  </tbody></table></div>`;
}

function modalMarcaje(m, alGuardar) {
  const zona = tz();
  const valor = T.paraInput(m ? new Date(m.marcado_en) : new Date(), zona);
  modal(`<h3>${m ? 'Editar marcaje' : 'Agregar marcaje manual'}</h3>
    <label>Trabajador<select id="mu" ${m ? 'disabled' : ''}>${E.perfiles.filter((p) => p.activo || p.id === m?.usuario_id)
      .map((p) => `<option value="${esc(p.id)}" ${p.id === (m?.usuario_id || E.reg?.usuario) ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
    <label>Tipo<select id="mt"><option value="entrada">Entrada</option><option value="salida" ${m?.tipo === 'salida' ? 'selected' : ''}>Salida</option></select></label>
    <label>Fecha y hora (${esc(zona)})<input id="mf" type="datetime-local" value="${valor}" required></label>
    <label>Nota<input id="mn" maxlength="300" value="${esc(m?.nota || '')}" placeholder="Motivo del ajuste"></label>
    <div class="fila-acciones"><button class="primario" id="mg">Guardar</button><button data-cerrar>Cancelar</button></div>`,
  (caja, cerrar) => {
    $('#mg', caja).onclick = (ev) => intentar(async () => {
      if (!$('#mf', caja).value) throw new Error('Indica la fecha y hora.');
      const datos = { tipo: $('#mt', caja).value, marcado_en: T.deInput($('#mf', caja).value, zona).toISOString(), nota: $('#mn', caja).value.trim() || null, registrado_por: E.perfil.id };
      if (m) await E.api.actualizarMarcaje(m.id, datos);
      else await E.api.crearMarcaje({ ...datos, usuario_id: $('#mu', caja).value });
      cerrar(); aviso('Marcaje guardado.'); await alGuardar();
    }, ev.currentTarget);
  });
}

// ------------------------------------------------------------ CSV
const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const csv = (filas) => '﻿' + filas.map((f) => f.map(celda).join(',')).join('\r\n') + '\r\n';
function csvJornadas(datos) {
  const zona = tz();
  const filas = [['Empleado', 'No. empleado', 'Correo', 'Fecha', 'Entrada', 'Salida', 'Horas (h:mm)', 'Horas (decimal)', 'Observaciones']];
  for (const j of T.jornadas(datos, zona)) {
    const p = E.perfiles.find((x) => x.id === j.usuario_id) || {};
    const o = [!j.salida && 'Sin salida', !j.entrada && 'Sin entrada', j.manual && 'Ajuste manual', j.entrada?.nota, j.salida?.nota].filter(Boolean).join('; ');
    filas.push([p.nombre, p.numero_empleado, p.email, j.fecha, j.entrada ? T.horaHM(new Date(j.entrada.marcado_en), zona) : '', j.salida ? T.horaHM(new Date(j.salida.marcado_en), zona) : '', T.horasHM(j.ms), T.horasDecimal(j.ms), o]);
  }
  return csv(filas);
}
function csvMarcajes(datos) {
  const zona = tz();
  const filas = [['Empleado', 'No. empleado', 'Fecha', 'Hora', 'Tipo', 'Origen', 'Registrado por', 'Nota', 'Fecha UTC']];
  for (const m of datos) {
    const p = E.perfiles.find((x) => x.id === m.usuario_id) || {};
    const d = new Date(m.marcado_en);
    filas.push([p.nombre, p.numero_empleado, T.fechaISO(d, zona), T.horaHM(d, zona), m.tipo, m.manual ? 'Manual' : 'Reloj', nombreDe(m.registrado_por), m.nota, m.marcado_en]);
  }
  return csv(filas);
}
function descargar(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  aviso(E.api.demo ? 'Si no se descargó, usa “Copiar CSV” (la vista previa bloquea descargas).' : `Descargando ${nombre}`);
}

// ------------------------------------------------------------ reporte imprimible
function abrirReporte(R) {
  const zona = tz();
  const js = T.jornadas(R.datos, zona).sort((a, b) => nombreDe(a.usuario_id).localeCompare(nombreDe(b.usuario_id)) || a.fecha.localeCompare(b.fecha));
  const porPersona = new Map();
  for (const j of js) {
    const r = porPersona.get(j.usuario_id) || { n: 0, ms: 0, inc: 0 };
    r.n++; r.ms += j.ms || 0; if (!j.salida || !j.entrada) r.inc++;
    porPersona.set(j.usuario_id, r);
  }
  const total = js.reduce((s, j) => s + (j.ms || 0), 0);
  const fmtF = (f) => T.fechaLarga(T.inicioDia(f, zona), zona);
  const quien = R.usuario ? nombreDe(R.usuario) : 'Todos los trabajadores';
  const el = $('#reporte');
  el.innerHTML = `<div class="controles"><button class="primario" id="rp">Imprimir o guardar PDF</button><button id="rc">Cerrar</button>
      <span class="nota">En el diálogo de impresión elige “Guardar como PDF” si quieres el archivo.</span></div>
    <article class="hoja">
      <header><div>${E.cfg.logo ? `<img src="${esc(E.cfg.logo)}" alt="Logo">` : ''}<h1>${esc(E.cfg.empresa_nombre)}</h1></div>
        <div class="meta"><b>Reporte de asistencia</b><br>${esc(fmtF(R.desde))}<br>al ${esc(fmtF(R.hasta))}<br>${esc(quien)}</div></header>
      <h2>Resumen</h2>
      <table><thead><tr><th>Trabajador</th><th>No.</th><th class="num">Jornadas</th><th class="num">Incompletas</th><th class="num">Horas</th></tr></thead><tbody>
        ${[...porPersona].map(([id, r]) => { const p = E.perfiles.find((x) => x.id === id) || {}; return `<tr><td>${esc(p.nombre)}</td><td>${esc(p.numero_empleado || '')}</td><td class="num">${r.n}</td><td class="num">${r.inc || ''}</td><td class="num">${T.horasHM(r.ms)}</td></tr>`; }).join('')}
        <tr><td><b>Total</b></td><td></td><td class="num"><b>${js.length}</b></td><td></td><td class="num"><b>${T.horasHM(total)}</b></td></tr>
      </tbody></table>
      <h2>Detalle de jornadas</h2>
      ${js.length ? `<table><thead><tr><th>Trabajador</th><th>Fecha</th><th>Entrada</th><th>Salida</th><th class="num">Horas</th><th>Observaciones</th></tr></thead><tbody>
        ${js.map((j) => `<tr><td>${esc(nombreDe(j.usuario_id))}</td><td>${j.fecha}</td>
          <td>${j.entrada ? T.horaHM(new Date(j.entrada.marcado_en), zona) : '—'}</td><td>${j.salida ? T.horaHM(new Date(j.salida.marcado_en), zona) : '—'}</td>
          <td class="num">${j.ms == null ? '—' : T.horasHM(j.ms)}</td>
          <td>${[!j.salida && 'Sin salida', !j.entrada && 'Sin entrada', j.manual && 'Ajuste manual'].filter(Boolean).join(', ')}</td></tr>`).join('')}
      </tbody></table>` : '<p>No hay registros en este periodo.</p>'}
      <div class="firmas"><div>Elaboró</div><div>Revisó</div></div>
      <footer>Generado el ${esc(T.fechaHora(new Date(), zona))} (${esc(zona)}) por ${esc(E.perfil.nombre)}.</footer>
    </article>`;
  el.hidden = false;
  el.scrollTop = 0;
  const cerrar = () => { el.hidden = true; el.innerHTML = ''; };
  $('#rc').onclick = cerrar;
  $('#rp').onclick = () => { try { window.print(); } catch { aviso('Este navegador no permitió imprimir.', true); } };
  $('#rp').focus();
}

// ------------------------------------------------------------ trabajadores (admin)
async function vistaTrabajadores(main) {
  const [perfiles, altas] = await Promise.all([E.api.perfiles(), E.api.altas().catch(() => [])]);
  E.perfiles = perfiles;
  if (!main.isConnected) return;
  const estado = (p) => (p.activo ? 0 : p.baja_en ? 2 : 1);   // 0 activo, 1 pendiente, 2 dado de baja
  const lista = [...perfiles].sort((a, b) => estado(a) - estado(b) || a.nombre.localeCompare(b.nombre));
  const pend = lista.filter((p) => estado(p) === 1).length;
  const zona = tz();
  main.innerHTML = `<div class="fila-titulo"><h2>Trabajadores</h2><button class="primario" id="agregar">+ Agregar trabajador</button></div>
    <p class="nota">Agrega a cada trabajador con su correo. Después esa persona crea su cuenta con ese mismo correo en la pantalla de acceso y entra ya activa.
      <b>Dar de baja</b> le quita el acceso: ya no puede marcar, pero su historial se conserva para los reportes y puedes reactivarlo.
      Cada cuenta queda ligada al primer celular con el que marca; si alguien cambia de teléfono, usa <b>Liberar</b>.${pend ? ` Hay <b>${pend}</b> cuenta(s) pendiente(s) de activar.` : ''}</p>
    <label class="check panel" style="display:flex"><input type="checkbox" id="solo-altas" ${E.cfg.solo_dados_de_alta ? 'checked' : ''}>
      <span>Solo pueden crear cuenta los correos que yo agregue (recomendado). Si está apagado, cualquiera puede registrarse y queda pendiente.</span></label>
    ${altas.length ? `<h3>Por crear su cuenta (${altas.length})</h3>
    <div class="panel"><div class="scroll"><table class="stack"><thead><tr><th>Nombre</th><th>Correo</th><th>No. empleado</th><th>Rol</th><th></th></tr></thead><tbody>
      ${altas.map((a) => `<tr><td>${esc(a.nombre)}</td><td>${esc(a.email)}</td><td>${esc(a.numero_empleado || '')}</td>
        <td>${a.rol === 'admin' ? 'Administrador' : 'Trabajador'}</td>
        <td><button class="chico" data-quitar="${esc(a.email)}">Quitar</button></td></tr>`).join('')}
    </tbody></table></div></div>` : ''}
    <h3>Con cuenta (${lista.length})</h3>
    <div class="panel"><div class="scroll"><table class="stack"><thead><tr><th>Nombre</th><th>No. empleado</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Celular</th><th></th></tr></thead><tbody>
    ${lista.map((p) => {
      const yo = p.id === E.perfil.id;
      const etiqueta = p.activo ? '<span class="etiqueta ok">Activo</span>'
        : p.baja_en ? `<span class="etiqueta">Dado de baja ${esc(T.fechaCorta(new Date(p.baja_en), zona))}</span>`
        : '<span class="etiqueta alerta">Pendiente</span>';
      const accion = p.activo
        ? (yo ? '' : `<button class="chico peligro" data-baja="${esc(p.id)}">Dar de baja</button>`)
        : `<button class="chico" data-alta="${esc(p.id)}">${p.baja_en ? 'Reactivar' : 'Activar'}</button>`;
      return `<tr data-id="${esc(p.id)}" class="${p.activo ? '' : 'inactivo'}">
      <td><input data-c="nombre" value="${esc(p.nombre)}" maxlength="120" aria-label="Nombre">
        <div>${enlaceNombre(p.id, 'Ver registro →')}</div></td>
      <td><input data-c="numero_empleado" value="${esc(p.numero_empleado || '')}" maxlength="30" aria-label="Número de empleado" style="max-width:120px"></td>
      <td>${esc(p.email || '')}</td>
      <td><select data-c="rol" aria-label="Rol"><option value="usuario">Trabajador</option><option value="admin" ${p.rol === 'admin' ? 'selected' : ''}>Administrador</option></select></td>
      <td>${etiqueta}</td>
      <td>${p.dispositivo_id
        ? `<span class="etiqueta ok">Ligado${p.dispositivo_en ? ' ' + esc(T.fechaCorta(new Date(p.dispositivo_en), zona)) : ''}</span> <button class="chico" data-liberar="${esc(p.id)}">Liberar</button>`
        : '<span class="nota">Sin ligar</span>'}</td>
      <td style="white-space:nowrap"><button class="chico primario" data-guardar>Guardar</button> ${accion}</td></tr>`;
    }).join('')}
    </tbody></table></div></div>`;

  const recargar = () => vistaTrabajadores(main);
  $('#agregar').onclick = () => modalAgregar(recargar);
  $('#solo-altas').onchange = (ev) => intentar(async () => {
    await E.api.guardarConfig({ solo_dados_de_alta: ev.target.checked });
    E.cfg.solo_dados_de_alta = ev.target.checked;
    aviso(ev.target.checked ? 'Listo: solo los correos que agregues pueden crear cuenta.' : 'Listo: cualquiera puede registrarse y queda pendiente.');
  });
  $$('[data-quitar]').forEach((b) => (b.onclick = async () => {
    if (await confirmar(`¿Quitar a ${b.dataset.quitar} de la lista? Ya no entrará activo si crea su cuenta.`, 'Sí, quitar')) {
      intentar(async () => { await E.api.quitarAlta(b.dataset.quitar); aviso('Quitado de la lista.'); await recargar(); });
    }
  }));
  $$('[data-baja]').forEach((b) => (b.onclick = async () => {
    const p = perfiles.find((x) => x.id === b.dataset.baja);
    if (!(await confirmar(`¿Dar de baja a ${p.nombre}? Ya no podrá entrar ni marcar y su celular queda liberado. Su historial se conserva y puedes reactivarlo cuando quieras.`, 'Sí, dar de baja'))) return;
    intentar(async () => { await E.api.darDeBaja(p.id, true); aviso(`${p.nombre} quedó dado de baja.`); await recargar(); });
  }));
  $$('[data-liberar]').forEach((b) => (b.onclick = async () => {
    const p = perfiles.find((x) => x.id === b.dataset.liberar);
    if (!(await confirmar(`¿Liberar el celular de ${p.nombre}? El siguiente celular con el que marque quedará ligado a su cuenta.`, 'Sí, liberar'))) return;
    intentar(async () => { await E.api.liberarCelular(p.id); aviso(`Listo: ${p.nombre} puede marcar desde su celular nuevo.`); await recargar(); });
  }));
  $$('[data-alta]').forEach((b) => (b.onclick = () => {
    const p = perfiles.find((x) => x.id === b.dataset.alta);
    intentar(async () => { await E.api.darDeBaja(p.id, false); aviso(`${p.nombre} quedó activo.`); await recargar(); }, b);
  }));
  $$('[data-guardar]').forEach((b) => (b.onclick = () => {
    const tr = b.closest('tr');
    const c = {};
    $$('[data-c]', tr).forEach((i) => (c[i.dataset.c] = i.value.trim()));
    if (!c.nombre) return aviso('El nombre no puede quedar vacío.', true);
    intentar(async () => {
      await E.api.actualizarPerfil(tr.dataset.id, c);
      aviso('Cambios guardados.');
      if (tr.dataset.id === E.perfil.id) { await cargarSesion(); return; }
      await recargar();
    }, b);
  }));
}

function modalAgregar(alGuardar) {
  modal(`<h2>Agregar trabajador</h2>
    <form id="fa" class="pila">
      <label>Nombre completo<input name="nombre" required maxlength="120" autocomplete="off"></label>
      <label>Correo<input name="email" type="email" required autocomplete="off" placeholder="nombre@correo.com"></label>
      <label>No. de empleado (opcional)<input name="numero" maxlength="30" autocomplete="off"></label>
      <label>Rol<select name="rol"><option value="usuario">Trabajador</option><option value="admin">Administrador</option></select></label>
      <p class="nota">Con ese correo la persona crea su cuenta (pantalla de acceso, "Crear cuenta") y entra ya activa.</p>
      <div class="fila-acciones"><button class="primario">Agregar</button><button type="button" data-cerrar>Cancelar</button></div>
    </form>`, (caja, cerrar) => {
    $('#fa', caja).onsubmit = (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      intentar(async () => {
        const r = await E.api.agregarTrabajador(d);
        cerrar();
        aviso(r === 'existente'
          ? `${d.nombre} ya tenía cuenta: quedó activo con estos datos.`
          : `Listo. Pide a ${d.nombre} que cree su cuenta con ${d.email.trim().toLowerCase()}; entrará ya activo.`);
        await alGuardar();
      }, $('button.primario', ev.target));
    };
  });
}

// ------------------------------------------------------------ empresa (admin)
async function vistaEmpresa(main) {
  let logo = E.cfg.logo || null;
  const zonas = T.ZONAS.includes(E.cfg.zona_horaria) ? T.ZONAS : [E.cfg.zona_horaria, ...T.ZONAS];
  main.innerHTML = `<h2>Datos de la empresa</h2>
    <div class="rejilla">
      <form class="panel" id="f" style="display:grid;gap:14px;align-content:start">
        <label>Nombre de la empresa<input name="empresa_nombre" value="${esc(E.cfg.empresa_nombre)}" required maxlength="120"></label>
        <label>Zona horaria de los reportes<select name="zona_horaria">${zonas.map((z) => `<option ${z === E.cfg.zona_horaria ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" name="exigir_qr" ${E.cfg.exigir_qr ? 'checked' : ''}> Exigir el QR de la pantalla de la entrada para marcar</label>
        <p class="nota" style="margin:0">Si está activo, solo se puede marcar escaneando con el celular el QR de la pantalla de la entrada. El QR cambia cada 30 segundos, así que una foto enviada no sirve, y cada cuenta funciona en un solo celular.</p>
        <button class="primario">Guardar</button>
      </form>
      <div class="panel" style="display:grid;gap:14px;align-content:start">
        <h3>Pantalla de kiosco</h3>
        <p class="nota" style="margin:0">Una tableta, computadora o pantalla en la entrada que muestra el reloj y un QR que cambia cada 30 segundos. No necesita cuenta: usa una llave secreta.</p>
        <button type="button" class="primario" id="k-activar">Activar este dispositivo como kiosco</button>
        <div class="fila-acciones"><button type="button" id="k-ver">Ver llave para otro dispositivo</button><button type="button" id="k-cambiar">Cambiar llave</button></div>
        <p class="nota" style="margin:0">Cambiar la llave desconecta todos los kioscos que usaban la anterior.</p>
      </div>
      <div class="panel" style="display:grid;gap:14px;align-content:start">
        <h3>Logo</h3>
        <div class="logo-vista" id="lv"></div>
        <label>Subir imagen (PNG, JPG, SVG o WebP)<input type="file" id="archivo" accept="image/png,image/jpeg,image/svg+xml,image/webp"></label>
        <div class="fila-acciones"><button type="button" id="quitar">Quitar logo</button></div>
        <p class="nota">Aparece en la barra, en la pantalla de acceso y en el reporte imprimible. Se reduce a 600 px de ancho como máximo.</p>
      </div></div>`;
  const pintarLogo = () => { $('#lv').innerHTML = logo ? `<img src="${esc(logo)}" alt="Vista previa del logo">` : '<span class="nota">Sin logo</span>'; };
  pintarLogo();
  $('#archivo').onchange = (ev) => intentar(async () => {
    const f = ev.target.files[0]; if (!f) return;
    if (f.size > 5e6) throw new Error('La imagen pesa más de 5 MB.');
    logo = await reducirImagen(f);
    pintarLogo();
    aviso('Logo listo. Presiona Guardar para aplicarlo.');
  });
  $('#quitar').onclick = () => { logo = null; pintarLogo(); aviso('Presiona Guardar para aplicar.'); };
  $('#k-activar').onclick = async (ev) => {
    if (!(await confirmar('Este dispositivo se volverá pantalla de kiosco y se cerrará tu sesión aquí. ¿Continuar?', 'Sí, activar'))) return;
    intentar(async () => { const llave = await E.api.tokenKiosco(false); await E.api.salir(); activarKiosco(llave); }, ev.currentTarget);
  };
  const mostrarLlave = (llave) => modal(`<h3>Llave del kiosco</h3>
      <p class="nota">En el otro dispositivo abre la app y elige <b>Usar este dispositivo como pantalla de kiosco</b>. Trátala como una contraseña.</p>
      <input readonly value="${esc(llave)}" id="llave-txt" style="font-family:monospace">
      <div class="fila-acciones"><button class="primario" id="copiar-llave">Copiar</button><button data-cerrar>Cerrar</button></div>`,
  (caja) => { $('#copiar-llave', caja).onclick = async () => { try { await navigator.clipboard.writeText(llave); aviso('Llave copiada.'); } catch { $('#llave-txt', caja).select(); aviso('Selecciónala y cópiala a mano.', true); } }; });
  $('#k-ver').onclick = (ev) => intentar(async () => mostrarLlave(await E.api.tokenKiosco(false)), ev.currentTarget);
  $('#k-cambiar').onclick = async () => {
    if (!(await confirmar('¿Cambiar la llave? Los kioscos actuales dejarán de funcionar hasta que pegues la nueva.', 'Sí, cambiar'))) return;
    intentar(async () => mostrarLlave(await E.api.tokenKiosco(true)));
  };
  $('#f').onsubmit = (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    if (!d.empresa_nombre.trim()) return aviso('Escribe el nombre de la empresa.', true);
    intentar(async () => {
      await E.api.guardarConfig({ empresa_nombre: d.empresa_nombre.trim(), zona_horaria: d.zona_horaria, logo, exigir_qr: !!d.exigir_qr });
      E.cfg = await E.api.config();
      aviso('Datos de la empresa guardados.');
      marco($('#app'));
    }, $('button', ev.target));
  };
}

// ------------------------------------------------------------ pantalla de kiosco
const QR_JS = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let cargaQR = null;
function cargarQR() {
  cargaQR ??= new Promise((res, rej) => {
    if (window.qrcode) return res(window.qrcode);
    const sc = Object.assign(document.createElement('script'), { src: QR_JS, async: true });
    sc.onload = () => (window.qrcode ? res(window.qrcode) : rej(new Error('sin QR')));
    sc.onerror = () => { cargaQR = null; rej(new Error('No se pudo cargar el generador de QR.')); };
    document.head.append(sc);
  });
  return cargaQR;
}
function activarKiosco(llave) {
  guardado.poner('localStorage', LLAVE_KIOSCO, llave);
  E.kiosco = llave;
  render();
}
async function vistaKiosco(app) {
  const zona = tz();
  const CADA = 30000;   // el QR cambia cada 30 s (el servidor lo acepta hasta 45 s)
  let reloj = null, sondeo = null, fin = 0, codigo = null, visto = null, aviso_ = null;
  app.innerHTML = `<div class="kiosco">
    <section class="k-reloj">${logoImg()}<p class="k-empresa">${esc(E.cfg.empresa_nombre)}</p>
      <div class="hora" id="k-hora">--:--:--</div><div class="dia" id="k-dia"></div>
      <button class="enlace k-salir" id="k-salir">Salir del modo kiosco</button></section>
    <section class="k-panel" id="k-panel"><p class="cargando">Cargando…</p></section></div>`;
  E.tick = () => { const n = new Date(); const h = $('#k-hora'); if (!h) return; h.textContent = T.horaSeg(n, zona); $('#k-dia').textContent = T.fechaLarga(n, zona); };
  E.tick();
  const limpiar = () => { clearInterval(reloj); clearInterval(sondeo); clearTimeout(aviso_); reloj = sondeo = null; };
  $('#k-salir').onclick = async () => {
    if (!(await confirmar('¿Salir del modo kiosco en este dispositivo?', 'Sí, salir'))) return;
    limpiar(); guardado.poner('localStorage', LLAVE_KIOSCO, null); E.kiosco = null; render();
  };
  const panel = () => $('#k-panel');
  panel().innerHTML = `<div class="k-qr">
      <h2>Escanea con la cámara de tu celular</h2>
      <p>Tu entrada o salida se registra sola con la hora.</p>
      <div class="qr-caja grande" id="qr"><span class="nota">Generando QR…</span></div>
      <div class="barra-tiempo"><div id="k-barra"></div></div>
      <p class="nota" id="k-quedan">El código cambia cada 30 segundos</p>
      <div class="k-aviso" id="k-aviso" hidden></div>
      <h3 class="k-sub">Últimos registros</h3>
      <ul class="k-recientes" id="k-recientes"><li class="nota">Todavía nadie en los últimos minutos.</li></ul>
      ${E.api.demo ? `<div class="k-demo"><p class="nota">Demo: simula que alguien escanea este QR con su celular.</p>
        <div class="fila-acciones" style="justify-content:center">${E.api.personasDemo().map((p) => `<button data-sim="${esc(p.id)}">${esc(p.nombre.split(' ')[0])}</button>`).join('')}</div></div>` : ''}
    </div>`;
  $$('[data-sim]').forEach((b) => (b.onclick = () => {
    if (!codigo) return;
    limpiar(); ponerCodigo(codigo); guardado.poner('localStorage', LLAVE_KIOSCO, null); E.kiosco = null;
    E.api.entrarComo(b.dataset.sim);
  }));

  async function nuevoCodigo() {
    try {
      codigo = (await E.api.kioscoCodigo(E.kiosco)).codigo;
    } catch (e) {
      if (/autorizado/i.test(e.message || '')) {
        limpiar();
        if (panel()) panel().innerHTML = `<div class="panel"><h2>Kiosco no autorizado</h2><p>${esc(e.message)}</p><p class="nota">Pide a un administrador la llave nueva (Empresa → Pantalla de kiosco).</p></div>`;
        return false;
      }
      codigo = null;
      fin = Date.now() + 5000;   // sin conexión: reintenta en 5 s
      if ($('#qr')) $('#qr').innerHTML = '<p class="nota">Sin conexión. Reintentando…</p>';
      return true;
    }
    fin = Date.now() + CADA;
    const url = location.origin + location.pathname + '?t=' + codigo;
    try {
      const qrcode = await cargarQR();
      const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
      if ($('#qr')) $('#qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    } catch (e) {
      if ($('#qr')) $('#qr').innerHTML = `<p class="nota">${esc(e.message)}</p>`;
    }
    return true;
  }
  async function recientes() {
    let lista;
    try { lista = await E.api.kioscoRecientes(E.kiosco); } catch { return; }
    const ul = $('#k-recientes'); if (!ul) return limpiar();
    ul.innerHTML = lista.length
      ? lista.map((r) => `<li class="${r.tipo === 'entrada' ? 'entra' : 'sale'}"><b>${esc(r.nombre)}</b><span>${r.tipo === 'entrada' ? 'Entrada' : 'Salida'} · ${esc(T.horaHM(new Date(r.marcado_en), zona))}</span></li>`).join('')
      : '<li class="nota">Todavía nadie en los últimos minutos.</li>';
    const primero = lista[0] ? lista[0].nombre + lista[0].marcado_en : null;
    if (visto !== null && primero && primero !== visto) {
      const r = lista[0], a = $('#k-aviso');
      if (a) {
        a.hidden = false; a.className = 'k-aviso ' + (r.tipo === 'entrada' ? 'entra' : 'sale');
        a.innerHTML = `✓ ${r.tipo === 'entrada' ? 'Entrada' : 'Salida'} de <b>${esc(r.nombre)}</b> a las ${esc(T.horaHM(new Date(r.marcado_en), zona))}`;
        clearTimeout(aviso_); aviso_ = setTimeout(() => { if ($('#k-aviso')) $('#k-aviso').hidden = true; }, 5000);
      }
    }
    visto = primero || '';
  }
  if (!(await nuevoCodigo())) return;
  let cambiando = false;
  reloj = setInterval(async () => {
    if (!$('#k-barra')) return limpiar();
    const quedan = Math.max(0, fin - Date.now());
    $('#k-barra').style.width = Math.min(100, quedan / (CADA / 100)) + '%';
    $('#k-quedan').textContent = codigo ? `Cambia en ${Math.ceil(quedan / 1000)} s` : 'Reintentando…';
    if (quedan <= 0 && !cambiando) { cambiando = true; if (!(await nuevoCodigo())) return; cambiando = false; }
  }, 250);
  await recientes();
  sondeo = setInterval(recientes, 3000);
}

function reducirImagen(archivo) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const esc_ = Math.min(1, 600 / (img.naturalWidth || 600), 300 / (img.naturalHeight || 300));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || 600) * esc_));
      c.height = Math.max(1, Math.round((img.naturalHeight || 300) * esc_));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let datos = c.toDataURL('image/png');
      if (datos.length > 600000) {
        const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        datos = c.toDataURL('image/jpeg', 0.85);
      }
      res(datos);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

iniciar();
