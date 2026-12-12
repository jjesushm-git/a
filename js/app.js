import { crearApi } from './api.js';
import * as T from './tiempo.js';

// ------------------------------------------------------------ utilidades
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const E = { api: null, user: null, perfil: null, cfg: null, vista: 'reloj', recuperando: false, tick: null, perfiles: [], reg: null, hist: null };
const tz = () => E.cfg?.zona_horaria || 'America/Mexico_City';
const esAdmin = () => E.perfil?.rol === 'admin' && E.perfil?.activo;
const hoyISO = () => T.fechaISO(new Date(), tz());
const nombreDe = (id) => E.perfiles.find((p) => p.id === id)?.nombre || '(sin nombre)';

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
  if (!E.user) return vistaAcceso(app);
  if (!E.perfil) return vistaPendiente(app, 'No se pudo cargar tu perfil.');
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
      </form>`;
  app.innerHTML = `${cintaDemo()}<div class="acceso">
    <div class="lado">${logoImg()}<h1>${esc(E.cfg.empresa_nombre)}</h1>
      <div class="grande" id="hora-acceso">--:--</div><div id="dia-acceso" style="text-transform:capitalize"></div>
      <p style="opacity:.75">Registro de entradas y salidas</p></div>
    ${formulario}</div>`;
  enlazarDemo();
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
  (vistas[E.vista] || vistaReloj)($('#main')).catch((e) => aviso(e.message, true));
}

// ------------------------------------------------------------ reloj (marcar)
async function vistaReloj(main) {
  const zona = tz();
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
  main.innerHTML = `<div class="reloj">
    <div class="cara">
      <div class="dia" id="dia"></div>
      <div class="hora" id="hora">--:--:--</div>
      <div class="estado ${dentro ? 'dentro' : ''}"><span class="punto"></span>${dentro ? `Dentro desde las ${T.horaHM(inicio, zona)}` : 'Fuera'}</div>
    </div>
    <div class="marcar">
      <h2>${dentro ? 'Termina tu jornada' : 'Empieza tu jornada'}</h2>
      <label>Nota (opcional)<input id="nota" maxlength="300" placeholder="Ej. salida a comisión"></label>
      <button class="enorme ${dentro ? 'salida' : 'primario'}" id="marcar">${dentro ? 'Marcar salida' : 'Marcar entrada'}</button>
      <div class="cifras">
        <div><b id="horas-hoy">—</b><span>Trabajado hoy</span></div>
        <div><b>${ult ? T.horaHM(new Date(ult.marcado_en), zona) : '—'}</b><span>Último marcaje${ult ? ` (${ult.tipo})` : ''}</span></div>
      </div>
      <p class="nota">La hora la registra el servidor al momento de marcar.</p>
    </div></div>`;
  E.tick = () => {
    const n = new Date();
    $('#hora').textContent = T.horaSeg(n, zona);
    $('#dia').textContent = T.fechaLarga(n, zona);
    const extra = inicio ? n - Math.max(inicio, inicioHoy) : 0;
    $('#horas-hoy').textContent = T.duracion(cerradas + extra);
  };
  E.tick();
  $('#marcar').onclick = (ev) => intentar(async () => {
    const m = await E.api.marcar(dentro ? 'salida' : 'entrada', $('#nota').value);
    aviso(`${m.tipo === 'entrada' ? 'Entrada' : 'Salida'} registrada a las ${T.horaHM(new Date(m.marcado_en), zona)}.`);
    await vistaReloj(main);
  }, ev.currentTarget);
}

// ------------------------------------------------------------ historial propio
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
    ${js.map((j) => `<tr>${conNombre ? `<td>${esc(nombreDe(j.usuario_id))}</td>` : ''}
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
  main.innerHTML = `<h2>Registros de asistencia</h2>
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
  await recargar();
}

function tablaMarcajes(datos) {
  if (!datos.length) return '<p class="vacio">No hay marcajes en este periodo.</p>';
  const zona = tz();
  return `<div class="scroll"><table class="stack"><thead><tr><th>Trabajador</th><th>Fecha y hora</th><th>Tipo</th><th>Origen</th><th>Nota</th><th></th></tr></thead><tbody>
    ${[...datos].reverse().map((m) => `<tr><td>${esc(nombreDe(m.usuario_id))}</td>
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
  E.perfiles = await E.api.perfiles();
  if (!main.isConnected) return;
  const lista = [...E.perfiles].sort((a, b) => a.activo - b.activo || a.nombre.localeCompare(b.nombre));
  const pend = lista.filter((p) => !p.activo).length;
  main.innerHTML = `<h2>Trabajadores</h2>
    <p class="nota">Cada persona crea su cuenta desde la pantalla de acceso y queda <b>pendiente</b> hasta que la actives aquí. Para dar de baja a alguien, desactívalo: su historial se conserva.${pend ? ` Hay <b>${pend}</b> pendiente(s).` : ''}</p>
    <div class="panel"><div class="scroll"><table class="stack"><thead><tr><th>Nombre</th><th>No. empleado</th><th>Correo</th><th>Rol</th><th>Activo</th><th></th></tr></thead><tbody>
    ${lista.map((p) => `<tr data-id="${esc(p.id)}">
      <td><input data-c="nombre" value="${esc(p.nombre)}" maxlength="120" aria-label="Nombre"></td>
      <td><input data-c="numero_empleado" value="${esc(p.numero_empleado || '')}" maxlength="30" aria-label="Número de empleado" style="max-width:120px"></td>
      <td>${esc(p.email || '')} ${p.activo ? '' : '<span class="etiqueta alerta">Pendiente</span>'}</td>
      <td><select data-c="rol" aria-label="Rol"><option value="usuario">Trabajador</option><option value="admin" ${p.rol === 'admin' ? 'selected' : ''}>Administrador</option></select></td>
      <td><label class="check"><input type="checkbox" data-c="activo" ${p.activo ? 'checked' : ''}> <span>Sí</span></label></td>
      <td><button class="chico primario" data-guardar>Guardar</button></td></tr>`).join('')}
    </tbody></table></div></div>`;
  $$('[data-guardar]').forEach((b) => (b.onclick = () => {
    const tr = b.closest('tr');
    const c = {};
    $$('[data-c]', tr).forEach((i) => (c[i.dataset.c] = i.type === 'checkbox' ? i.checked : i.value.trim()));
    if (!c.nombre) return aviso('El nombre no puede quedar vacío.', true);
    intentar(async () => {
      await E.api.actualizarPerfil(tr.dataset.id, c);
      aviso('Cambios guardados.');
      if (tr.dataset.id === E.perfil.id) { await cargarSesion(); return; }
      await vistaTrabajadores(main);
    }, b);
  }));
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
        <button class="primario">Guardar</button>
      </form>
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
  $('#f').onsubmit = (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    if (!d.empresa_nombre.trim()) return aviso('Escribe el nombre de la empresa.', true);
    intentar(async () => {
      await E.api.guardarConfig({ empresa_nombre: d.empresa_nombre.trim(), zona_horaria: d.zona_horaria, logo });
      E.cfg = await E.api.config();
      aviso('Datos de la empresa guardados.');
      marco($('#app'));
    }, $('button', ev.target));
  };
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
