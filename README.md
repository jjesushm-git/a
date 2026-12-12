# Control de asistencia: entradas y salidas

App web para que los trabajadores marquen su **entrada** y **salida**, con roles de **administrador** y **trabajador**, base de datos en la nube, exportación a **CSV** y **reporte imprimible con el logo** de la empresa. Todo funciona desde el navegador y se puede hospedar **gratis**.

| Parte | Servicio gratuito | Por qué |
|---|---|---|
| Página web (HTML, CSS, JS) | **GitHub Pages** | Sirve archivos estáticos gratis desde un repositorio. No hay que compilar nada. |
| Base de datos y acceso | **Supabase** (plan Free) | PostgreSQL en la nube con usuarios, contraseñas y reglas de seguridad por fila (RLS), sin escribir un servidor. |

> **¿Primera vez con Supabase?** Sigue el manual en Word **`Manual_Supabase.docx`** (viene en este zip). Explica paso a paso, nombrando cada botón, cómo crear el proyecto, correr el SQL, enlazar tu sitio y probar el QR.

> Si abres la app **sin configurar Supabase**, entra en **modo demo** con datos de ejemplo guardados solo en tu navegador. Sirve para probarla antes de publicarla.

---

## Qué hace

**Trabajador**
- Reloj grande y un botón: *Marcar entrada* / *Marcar salida* (con nota opcional).
- La hora la pone el **servidor**, no el teléfono; no se puede marcar dos entradas seguidas ni una salida sin entrada.
- Ve sus horas del día y su historial por rango de fechas.

**Administrador** (además de lo anterior)
- **Registros**: filtra por fechas y trabajador; ve jornadas (entrada + salida + horas) o marcajes sueltos; agrega, corrige o borra marcajes (quedan marcados como *ajuste manual* y con quién los hizo).
- **Descargar CSV** de jornadas (abre bien en Excel, con acentos) y **CSV detallado** de cada marcaje.
- **Reporte imprimible** con logo, nombre de la empresa, periodo, resumen por trabajador, detalle y líneas de firma. En el diálogo de impresión elige *Guardar como PDF*.
- **Dentro / fuera en vivo**: en *Registros*, dos tarjetas muestran cuántos trabajadores activos están **dentro ahora** y **fuera ahora**. Se actualizan solas cada 20 segundos; al tocar una tarjeta ves quién está y desde qué hora.
- **Registro de cada persona**: el nombre de cada trabajador (en las tarjetas, en las tablas y en *Trabajadores*) es un enlace que abre solo su registro, con sus jornadas, marcajes, CSV y reporte.
- **Trabajadores**: **+ Agregar trabajador** (nombre, correo, número, rol), **Dar de baja** con confirmación, **Reactivar**, y cambiar nombre, número o rol.
- **Kiosco con QR**: una pantalla en la entrada con el reloj y un QR que cambia cada 30 segundos; cada quien lo escanea con la cámara de su celular y queda registrado. Cada cuenta funciona en un solo celular (ver más abajo).
- **Empresa**: nombre, zona horaria y **logo** (se sube desde la app).

> Todo lo de administrador está oculto para los trabajadores **y además lo bloquea la base de datos**: si un trabajador intenta llamar esas funciones a mano, el servidor responde que no tiene permiso.

> Un archivo CSV es solo texto y no puede llevar imágenes; por eso el logo va en el reporte imprimible / PDF, y el CSV lleva los datos para Excel.

---

## Archivos

```
asistencia/
├── index.html            Página única de la app
├── .nojekyll             Le dice a GitHub Pages que sirva los archivos tal cual
├── css/estilos.css       Estilos (incluye el formato de impresión)
├── js/config.js          ← AQUÍ van tu URL y llave pública de Supabase
├── js/app.js             Pantallas y lógica
├── js/api.js             Conexión con Supabase (y modo demo)
├── js/tiempo.js          Fechas, zonas horarias y cálculo de jornadas
├── supabase/esquema.sql  Tablas, funciones y reglas de seguridad
└── Manual_Supabase.docx  Manual paso a paso para conectar con Supabase
```

---

## Paso 1. Crear el proyecto en Supabase (gratis)

1. Entra a <https://supabase.com> y crea una cuenta (puedes entrar con tu cuenta de GitHub).
2. **New project** → elige tu organización, ponle nombre (ej. `asistencia`), escribe una contraseña para la base de datos (guárdala) y elige la región más cercana. Plan **Free**.
3. Espera a que termine de crearse (1 a 2 minutos).

## Paso 2. Crear las tablas y los permisos

1. En el menú izquierdo: **SQL Editor** → **New query**.
2. Abre `supabase/esquema.sql`, copia **todo** y pégalo.
3. Presiona **Run**. Debe decir *Success*. (Se puede volver a correr sin perder datos.)

Esto crea:
- `perfiles` (nombre, número de empleado, rol, activo), `marcajes` y `configuracion` (empresa, logo, zona horaria).
- La función `registrar_marcaje()` que usan los trabajadores para marcar con la hora del servidor.
- Las reglas **RLS**: cada trabajador solo ve lo suyo; solo los administradores ven todo, corrigen marcajes, activan cuentas y cambian el logo. Siempre queda al menos un administrador activo.

## Paso 3. Configurar el acceso

En Supabase → **Authentication**:

1. **URL Configuration**
   - **Site URL**: la dirección donde quedará tu sitio, por ejemplo `https://TU-USUARIO.github.io/asistencia/`
   - **Redirect URLs**: agrega esa misma dirección (y `http://localhost:8080/` si vas a probar en tu computadora).
2. **Sign In / Providers → Email**: déjalo activado.
   - *Confirm email* activado (recomendado): cada persona confirma su correo antes de entrar. El correo integrado de Supabase tiene un límite bajo de envíos por hora; para un equipo pequeño suele bastar. Si se queda corto, configura tu propio SMTP en *Authentication → Emails* o desactiva la confirmación (los administradores igual tienen que activar cada cuenta en la app).

## Paso 4. Poner las llaves en `js/config.js`

1. En Supabase: **Project Settings → API Keys** (o *Data API*).
2. Copia la **Project URL** y la llave **publishable** (en proyectos antiguos se llama **anon public**).
3. Pégalas en `js/config.js`:

```js
export const CONFIG = {
  SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_xxxxxxxxxxxxxxxx',
};
```

**¿Es seguro dejarlas en un repositorio público?** Sí: esa llave está hecha para ir en el navegador. Lo que protege los datos son las reglas RLS del paso 2. **Nunca** pongas en el sitio la llave `service_role` / `secret`: esa sí da acceso total.

## Paso 5. Subir a GitHub y publicar con GitHub Pages

> GitHub Pages es gratis con **repositorio público** (en cuentas gratuitas, los repositorios privados no pueden usar Pages).

**Opción A: desde la web, sin instalar nada**

1. Entra a <https://github.com/new>, nombre `asistencia`, **Public**, **Create repository**.
2. Clic en **uploading an existing file**.
3. Arrastra **el contenido** de la carpeta `asistencia` (no la carpeta en sí): `index.html`, `README.md`, y las carpetas `css`, `js` y `supabase`. El archivo `.nojekyll` es oculto; si tu explorador no lo muestra, no pasa nada.
4. **Commit changes**.

**Opción B: con git**

```bash
cd asistencia
git init -b main
git add .
git commit -m "Control de asistencia"
git remote add origin https://github.com/TU-USUARIO/asistencia.git
git push -u origin main
```

**Activar Pages**

1. En el repositorio: **Settings → Pages**.
2. *Build and deployment* → **Source: Deploy from a branch** → Branch **main**, carpeta **/ (root)** → **Save**.
3. En uno o dos minutos aparece la dirección: `https://TU-USUARIO.github.io/asistencia/`.
4. Revisa que esa dirección sea la misma del paso 3 (Site URL y Redirect URLs).

Cada vez que cambies un archivo en el repositorio, Pages vuelve a publicar solo.

## Paso 6. Primer uso

1. Abre tu sitio y presiona **Crear cuenta nueva**. **La primera cuenta que se registre queda como administrador**, así que créala tú primero.
2. Confirma tu correo (si lo dejaste activado) y entra.
3. Ve a **Empresa**: escribe el nombre, revisa la zona horaria y sube el **logo** → **Guardar**.
4. En **Trabajadores → + Agregar trabajador**, da de alta a cada persona con su **correo**, nombre, número y rol.
5. Pide a cada quien que abra el sitio y use **Crear cuenta nueva** con **ese mismo correo**: entra **ya activo**, con los datos que pusiste.
6. Recomendado: enciende **Solo pueden crear cuenta los correos que yo agregue**. Así nadie ajeno puede registrarse. (Si la dejas apagada, quien se registre por su cuenta queda *pendiente* hasta que le des **Activar**.)

## Alta y baja de trabajadores (solo administrador)

- **Alta**: *+ Agregar trabajador* guarda el correo en la lista *Por crear su cuenta*. Cuando esa persona crea su cuenta con ese correo, entra activa. Si el correo ya tenía cuenta, se actualizan sus datos y queda activa. *Quitar* lo borra de la lista.
- **Baja**: *Dar de baja* pide confirmación. La persona ya no puede marcar, su celular queda liberado, desaparece de las tarjetas de dentro/fuera, y al entrar solo ve "Tu cuenta fue dada de baja". **Su historial se conserva** para reportes. *Reactivar* le devuelve el acceso.
- No puedes darte de baja a ti mismo y siempre debe quedar un administrador activo.
- Para borrar a alguien **con todo su historial**: Supabase → *Authentication → Users → Delete user* (no se puede deshacer).
- Lo hace la base de datos con la función `agregar_trabajador` y las reglas de la tabla `perfiles`, que revisan que quien lo pide sea administrador activo. **No se usa ninguna llave secreta** y no hace falta ninguna Edge Function.

## Kiosco con reloj y QR

**Cómo queda**: en la entrada hay una pantalla con el reloj y **un solo QR para todos**. Cada trabajador entra **una sola vez** con su cuenta en **su propio celular** (la sesión se queda guardada). Desde ese día solo abre la **cámara normal** del celular, apunta al QR y toca el aviso que aparece: se abre tu sitio y su entrada o salida queda registrada sola, con la hora. El celular muestra una confirmación grande con su nombre, si fue entrada o salida y la hora, y la pantalla de la entrada muestra quién acaba de marcar.

Para ponerlo:

1. En la tableta o computadora de la entrada, entra como administrador → **Empresa → Activar este dispositivo como kiosco**. (O en otra computadora *Ver llave para otro dispositivo*, y en la tableta *Usar este dispositivo como pantalla de kiosco* y pegar la llave.)
2. En **Empresa** enciende **Exigir el QR de la pantalla de la entrada para marcar** → **Guardar**.
3. Cada trabajador abre tu sitio en su celular, entra con su correo y contraseña y ya no cierra sesión. Su primer marcaje liga la cuenta a ese celular. Que entre en el navegador que abre la cámara: **Safari** en iPhone y **Chrome** en Android.

Si la cámara del celular no abre el sitio, dentro de la app está el botón **Escanear QR**, que usa la cámara desde la misma página.

**Qué contiene el QR**: solo la dirección de tu sitio con un código al final, por ejemplo `https://tu-usuario.github.io/a/?t=3f9c2a71b0d84e6aa1c95f2e7d40b8c1`. La app quita el código de la barra de direcciones en cuanto lo usa.

**Contra trampas**:
- El código son 32 caracteres al azar creados por el servidor y **cambia cada 30 segundos** (el servidor lo acepta como máximo 45 s). Una foto enviada por mensaje deja de servir enseguida.
- Cada persona puede usar cada código **una sola vez**.
- **Una cuenta, un celular**: la cuenta queda ligada al celular con el que marca la primera vez; desde otro celular el servidor la rechaza. Y un celular ya ligado no sirve para la cuenta de otra persona. Así nadie puede checar por otro.
- Si alguien cambia de teléfono, borra los datos del navegador o usa otro navegador, el administrador va a **Trabajadores → Celular → Liberar** y el siguiente celular con el que marque queda ligado.
- Solo un aparato con la **llave del kiosco** puede crear códigos. Si la llave se filtra: **Empresa → Cambiar llave** y vuelve a activar el kiosco.
- La hora la pone el servidor, y el servidor decide si es entrada o salida.
- Límite honesto: el celular se reconoce por un identificador guardado en su navegador. Si alguien presta su celular **con su sesión abierta** a otra persona, esa persona podría marcar por él. Coloca la pantalla a la vista de un encargado si eso te preocupa.

## Uso diario

- **Marcar**: con la cámara del celular, escaneando el QR de la pantalla de la entrada (o con el botón *Marcar* si no exiges QR).
- **Cambió de celular**: **Trabajadores → Liberar** en su fila.
- **Quién está**: en **Registros**, las tarjetas *Dentro ahora* / *Fuera ahora*.
- **Olvidó marcar**: el administrador lo agrega en **Registros → Agregar marcaje**, con una nota del motivo.
- **Exportar**: en **Registros**, elige fechas (y si quieres, toca el nombre de una persona) → **Descargar CSV** o **Reporte imprimible → Imprimir o guardar PDF**.

## Actualizar desde una versión anterior

Corre otra vez **todo** `supabase/esquema.sql` en el *SQL Editor* de Supabase (se puede correr las veces que quieras; conserva tus datos) y luego sube los archivos nuevos a GitHub **sin borrar tus llaves** de `js/config.js`.

## Probar en tu computadora

```bash
cd asistencia
python3 -m http.server 8080
# abre http://localhost:8080
```

Con `js/config.js` vacío abre el **modo demo**; con tus llaves se conecta a Supabase. (Abrir `index.html` con doble clic no funciona porque usa módulos de JavaScript: hace falta un servidor, aunque sea local.)

---

## Decisiones que tomé por defecto (se pueden cambiar)

- **Hora oficial**: la del servidor al momento de marcar.
- **Alternancia**: entrada → salida → entrada…; no se permiten dos iguales seguidas.
- **Turno nocturno**: una jornada cuenta para el día de su entrada (22:00 a 06:00 = 8 h el día que entró).
- **Zona horaria**: `America/Mexico_City` para mostrar horas y cortar los días en reportes; se cambia en *Empresa*.
- **Altas**: el administrador agrega el correo y la persona crea su cuenta con él; el primer registro es administrador.
- **Bajas**: se desactiva al trabajador (con fecha de baja) y su historial se conserva.
- **Dentro / fuera**: "dentro" = su último marcaje es una entrada; solo cuenta trabajadores activos; se actualiza cada 20 s (consulta periódica, que funciona en el plan gratis sin configurar nada más).
- **QR**: uno para todos, cambia cada 30 s (válido hasta 45 s), un uso por persona; una cuenta por celular.
- **Sin** ubicación GPS, foto ni cálculo de horas extra o retardos.
- **Logo**: se guarda en la base de datos, reducido a 600 px de ancho máximo.

## Límites del plan gratuito

- Supabase **pausa los proyectos gratuitos que pasan una semana sin actividad**. Con uso diario no ocurre; si pasa, se reactiva desde el panel. Revisa los límites actuales en <https://supabase.com/pricing>.
- Como respaldo, descarga el CSV detallado cada mes.

## Si algo falla

| Síntoma | Causa probable |
|---|---|
| Se queda en modo demo | `js/config.js` vacío o no se subió el cambio a GitHub. |
| "No se encontró tu perfil" | No se corrió `esquema.sql`, o la cuenta se creó antes de correrlo. Corre el SQL y crea la cuenta de nuevo. |
| El enlace del correo lleva a otra página o a localhost | *Site URL* / *Redirect URLs* no coinciden con tu dirección de GitHub Pages. |
| "Tu cuenta está pendiente" | Se registró con un correo que no agregaste. Dale *Activar* en *Trabajadores* o corrige el correo. |
| "Tu correo no está dado de alta" | Está encendido *Solo pueden crear cuenta los correos que yo agregue*. Agrega su correo en *Trabajadores*. |
| No aparece el botón de marcar | Está encendido *Exigir el QR*: hay que escanear el QR de la pantalla de la entrada. |
| "Ese QR ya cambió" / "Ya usaste este QR" | Escanea el QR que está ahora en la pantalla (cambia cada 30 s). |
| "Tu cuenta ya está ligada a otro celular" | Cambió de celular o de navegador: el administrador da *Liberar* en *Trabajadores*. |
| "Este celular ya está ligado a la cuenta de otra persona" | Cada quien debe marcar desde su propio celular. Si fue un error, libera el celular de la otra cuenta. |
| La cámara abre el sitio pero pide entrar | Entra con tu cuenta; si tardas más de medio minuto, vuelve a escanear. Después ya no lo pedirá. |
| El kiosco dice "Sin conexión. Reintentando…" | La pantalla perdió internet; vuelve sola cuando regresa. |
| Tarjetas "No se pudo actualizar" | Sin internet, o falta correr el `esquema.sql` nuevo. |
| Página 404 en GitHub Pages | Pages no está activado, o `index.html` no está en la raíz del repositorio. |
| No llegan los correos | Límite del correo integrado de Supabase; espera, configura SMTP o desactiva la confirmación. |
