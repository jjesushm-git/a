-- =====================================================================
--  Control de asistencia: esquema para Supabase (PostgreSQL)
--  Pega TODO este archivo en Supabase > SQL Editor > New query > Run.
--  Se puede volver a correr: no borra datos existentes.
-- =====================================================================

-- pgcrypto ya viene instalado en Supabase (esquema "extensions").
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- Tablas ----------------------------------------------------

create table if not exists public.perfiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  nombre           text not null default '',
  email            text,
  numero_empleado  text,
  rol              text not null default 'usuario' check (rol in ('admin','usuario')),
  activo           boolean not null default false,
  creado_en        timestamptz not null default now()
);

create table if not exists public.marcajes (
  id              bigint generated always as identity primary key,
  usuario_id      uuid not null references public.perfiles(id) on delete cascade,
  tipo            text not null check (tipo in ('entrada','salida')),
  marcado_en      timestamptz not null default now(),
  nota            text check (char_length(nota) <= 300),
  manual          boolean not null default false,
  registrado_por  uuid references public.perfiles(id) on delete set null,
  creado_en       timestamptz not null default now()
);
create index if not exists marcajes_usuario_fecha on public.marcajes (usuario_id, marcado_en desc);
create index if not exists marcajes_fecha on public.marcajes (marcado_en);

-- Una sola fila con los datos de la empresa (nombre, logo, zona horaria).
create table if not exists public.configuracion (
  id              int primary key default 1 check (id = 1),
  empresa_nombre  text not null default 'Mi empresa',
  logo            text check (logo is null or char_length(logo) <= 700000), -- imagen como data URL (la app la reduce antes de subirla)
  zona_horaria    text not null default 'America/Mexico_City',
  actualizado_en  timestamptz not null default now()
);
insert into public.configuracion (id) values (1) on conflict (id) do nothing;
-- Si está activo, para marcar hay que escanear el QR de la pantalla de kiosco.
alter table public.configuracion add column if not exists exigir_qr boolean not null default false;

-- Fecha en que el administrador dio de baja al trabajador (null = no está de baja).
alter table public.perfiles add column if not exists baja_en timestamptz;

-- Si está activo, solo pueden crear cuenta los correos que el administrador dio de alta.
alter table public.configuracion add column if not exists solo_dados_de_alta boolean not null default false;

-- Trabajadores que el administrador agregó y que aún no crean su cuenta.
-- Al registrarse con ese correo, su perfil se crea ACTIVO con estos datos.
create table if not exists public.altas (
  email            text primary key check (email = lower(email)),
  nombre           text not null check (char_length(nombre) between 1 and 120),
  numero_empleado  text,
  rol              text not null default 'usuario' check (rol in ('admin','usuario')),
  creado_en        timestamptz not null default now(),
  creado_por       uuid references public.perfiles(id) on delete set null
);

-- Llave secreta del kiosco. Tiene RLS sin políticas: nadie la lee desde el navegador.
create table if not exists public.secretos (
  id            int primary key default 1 check (id = 1),
  token_kiosco  text
);
insert into public.secretos (id) values (1) on conflict (id) do nothing;

-- Versión anterior (QR por trabajador): ya no se usa.
drop function if exists public.kiosco_trabajadores(text);
drop function if exists public.kiosco_crear_pase(text, uuid);
drop function if exists public.kiosco_estado_pase(text, text);
drop table if exists public.pases;

-- Códigos del QR del kiosco: uno nuevo cada 30 segundos, para todos.
create table if not exists public.codigos_kiosco (
  token      text primary key,                  -- 32 caracteres al azar
  creado_en  timestamptz not null default now(),
  vence_en   timestamptz not null
);
create index if not exists codigos_kiosco_vence on public.codigos_kiosco (vence_en);

-- Quién usó cada código (un trabajador no puede usar el mismo código dos veces).
create table if not exists public.usos_codigo (
  token       text not null references public.codigos_kiosco(token) on delete cascade,
  usuario_id  uuid not null references public.perfiles(id) on delete cascade,
  marcaje_id  bigint references public.marcajes(id) on delete set null,
  usado_en    timestamptz not null default now(),
  primary key (token, usuario_id)
);

-- Cada cuenta queda ligada a un solo celular (el primero con el que marca).
alter table public.perfiles add column if not exists dispositivo_id text;
alter table public.perfiles add column if not exists dispositivo_en timestamptz;

-- ---------- Funciones auxiliares -------------------------------------

-- ¿El usuario con sesión es administrador activo?
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and rol = 'admin' and activo);
$$;

-- El administrador agrega un trabajador por su correo.
-- Si ya tiene cuenta, lo activa y actualiza; si no, lo deja "por registrarse".
create or replace function public.agregar_trabajador(p_email text, p_nombre text, p_numero text default null, p_rol text default 'usuario')
returns text
language plpgsql volatile security definer set search_path = public as $$
declare e text := lower(btrim(p_email)); n text := left(btrim(p_nombre), 120);
begin
  if not es_admin() then raise exception 'Solo un administrador puede agregar trabajadores.'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  if n is null or n = '' then raise exception 'Escribe el nombre del trabajador.'; end if;
  if p_rol not in ('admin','usuario') then raise exception 'Rol inválido.'; end if;
  if exists (select 1 from perfiles where lower(email) = e) then
    update perfiles set nombre = n, numero_empleado = nullif(btrim(p_numero), ''), rol = p_rol, activo = true
     where lower(email) = e;
    return 'existente';
  end if;
  insert into altas (email, nombre, numero_empleado, rol, creado_por)
  values (e, n, nullif(btrim(p_numero), ''), p_rol, auth.uid())
  on conflict (email) do update set nombre = excluded.nombre, numero_empleado = excluded.numero_empleado, rol = excluded.rol;
  return 'pendiente';
end $$;
revoke execute on function public.agregar_trabajador(text, text, text, text) from public, anon;
grant  execute on function public.agregar_trabajador(text, text, text, text) to authenticated;

-- Al registrarse alguien, se crea su perfil.
-- El PRIMER usuario queda como administrador activo; los demás quedan
-- como "usuario" pendientes de activar por un administrador.
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  primero boolean;
  a       altas;
begin
  perform pg_advisory_xact_lock(7300101);
  select not exists (select 1 from perfiles) into primero;
  select * into a from altas where email = lower(new.email);

  if a.email is not null then
    -- Dado de alta por un administrador: entra activo con los datos que puso el admin.
    insert into perfiles (id, email, nombre, numero_empleado, rol, activo)
    values (new.id, new.email, a.nombre, a.numero_empleado, a.rol, true);
    delete from altas where email = a.email;
  elsif primero then
    insert into perfiles (id, email, nombre, rol, activo)
    values (new.id, new.email,
            coalesce(nullif(left(trim(new.raw_user_meta_data->>'nombre'), 120), ''), split_part(new.email, '@', 1)),
            'admin', true);
  elsif coalesce((select solo_dados_de_alta from configuracion where id = 1), false) then
    raise exception 'Este correo no está dado de alta. Pide al administrador que te agregue.';
  else
    insert into perfiles (id, email, nombre, rol, activo)
    values (new.id, new.email,
            coalesce(nullif(left(trim(new.raw_user_meta_data->>'nombre'), 120), ''), split_part(new.email, '@', 1)),
            'usuario', false);
  end if;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- Evita quedarse sin administradores y que se cambien campos fijos.
create or replace function public.proteger_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.creado_en := old.creado_en;
  -- Dar de baja = desactivar. El historial de marcajes se conserva.
  if old.activo and not new.activo then
    if auth.uid() = old.id then raise exception 'No puedes darte de baja a ti mismo.'; end if;
    new.baja_en := now();
    new.dispositivo_id := null; new.dispositivo_en := null;           -- libera su celular
  elsif new.activo then
    new.baja_en := null;                                                 -- reactivado
  else
    new.baja_en := old.baja_en;
  end if;
  if old.rol = 'admin' and old.activo and (new.rol <> 'admin' or not new.activo) then
    if not exists (select 1 from perfiles where rol = 'admin' and activo and id <> old.id) then
      raise exception 'Debe quedar al menos un administrador activo.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists proteger_perfil on public.perfiles;
create trigger proteger_perfil
  before update on public.perfiles
  for each row execute function public.proteger_perfil();

-- ---------- Kiosco y QR ---------------------------------------------
-- El kiosco (una tableta o PC en la entrada) se identifica con una llave
-- larga que solo conoce el administrador. Con ella pide cada 30 segundos
-- un código nuevo para el QR. Ese QR es el mismo para todos: cada quien
-- lo escanea con SU celular, donde ya tiene su sesión abierta.

create or replace function public._kiosco_valido(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_token is not null and length(p_token) >= 32
     and exists (select 1 from secretos where id = 1 and token_kiosco = p_token);
$$;

-- El administrador obtiene (o cambia) la llave para activar kioscos.
create or replace function public.token_kiosco(p_regenerar boolean default false) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare t text;
begin
  if not es_admin() then raise exception 'Solo un administrador puede ver la llave del kiosco.'; end if;
  select token_kiosco into t from secretos where id = 1;
  if t is null or p_regenerar then
    t := encode(extensions.gen_random_bytes(24), 'hex');
    update secretos set token_kiosco = t where id = 1;
  end if;
  return t;
end $$;

-- El kiosco pide un código nuevo para el QR (lo hace cada 30 segundos).
-- Cada código sirve 45 segundos: 30 en pantalla y 15 de margen para escanear.
create or replace function public.kiosco_codigo(p_kiosco text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare t text; v timestamptz := now() + interval '45 seconds';
begin
  if not _kiosco_valido(p_kiosco) then raise exception 'Este dispositivo no está autorizado como kiosco.'; end if;
  delete from codigos_kiosco where vence_en < now() - interval '1 day';   -- limpieza
  t := encode(extensions.gen_random_bytes(16), 'hex');
  insert into codigos_kiosco (token, vence_en) values (t, v);
  return jsonb_build_object('codigo', t, 'vence_en', v);
end $$;

-- Los últimos marcajes hechos con el QR, para que el kiosco muestre la confirmación.
create or replace function public.kiosco_recientes(p_kiosco text)
returns table (nombre text, tipo text, marcado_en timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not _kiosco_valido(p_kiosco) then raise exception 'Este dispositivo no está autorizado como kiosco.'; end if;
  return query
    select p.nombre, m.tipo, m.marcado_en
      from usos_codigo u join marcajes m on m.id = u.marcaje_id join perfiles p on p.id = u.usuario_id
     where u.usado_en > now() - interval '2 minutes'
     order by u.usado_en desc limit 6;
end $$;

-- El administrador libera el celular de un trabajador (por ejemplo, si cambió de teléfono).
create or replace function public.liberar_celular(p_usuario uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo un administrador puede liberar el celular de un trabajador.'; end if;
  update perfiles set dispositivo_id = null, dispositivo_en = null where id = p_usuario;
end $$;
revoke execute on function public.liberar_celular(uuid) from public, anon;
grant  execute on function public.liberar_celular(uuid) to authenticated;

-- Marcaje del propio trabajador. La hora la pone el SERVIDOR (no el
-- celular), así nadie puede adelantar o atrasar su reloj.
-- p_tipo: 'entrada', 'salida' o null (null = el servidor decide: si estaba
-- dentro marca salida; si estaba fuera, entrada).
-- p_codigo: el código del QR del kiosco. p_dispositivo: id del celular.
-- Responde {"ok": true, "marcaje": {...}} o {"ok": false, "error": "..."}.
drop function if exists public.registrar_marcaje(text, text);
drop function if exists public.registrar_marcaje(text, text, text);
create or replace function public.registrar_marcaje(p_tipo text default null, p_nota text default null,
                                                    p_codigo text default null, p_dispositivo text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  yo      perfiles;
  ultimo  marcajes;
  nuevo   marcajes;
  cod     codigos_kiosco;
  exigir  boolean;
  tipo    text := p_tipo;
  disp    text := nullif(btrim(p_dispositivo), '');
begin
  select * into yo from perfiles where id = auth.uid();
  if yo.id is null then
    raise exception 'No hay sesión iniciada.';
  end if;
  if not yo.activo and yo.baja_en is not null then
    raise exception 'Tu cuenta fue dada de baja. Ya no puedes marcar.';
  end if;
  if not yo.activo then
    raise exception 'Tu cuenta aún no está activa. Pide a un administrador que la active.';
  end if;

  perform pg_advisory_xact_lock(hashtext(yo.id::text));
  select * into yo from perfiles where id = yo.id;   -- releer ya con el candado

  -- Un solo celular por cuenta.
  if disp is not null and (length(disp) < 16 or length(disp) > 64) then
    return jsonb_build_object('ok', false, 'error', 'Identificador de celular inválido. Recarga la página.');
  end if;
  if yo.dispositivo_id is not null and disp is distinct from yo.dispositivo_id then
    return jsonb_build_object('ok', false, 'error',
      'Tu cuenta ya está ligada a otro celular. Si cambiaste de teléfono o de navegador, pide al administrador que libere tu celular.');
  end if;
  if disp is not null and yo.dispositivo_id is null
     and exists (select 1 from perfiles where dispositivo_id = disp and id <> yo.id) then
    return jsonb_build_object('ok', false, 'error',
      'Este celular ya está ligado a la cuenta de otra persona. Cada quien marca desde su propio celular.');
  end if;

  -- QR del kiosco.
  select exigir_qr into exigir from configuracion where id = 1;
  if coalesce(exigir, false) or p_codigo is not null then
    if p_codigo is null then
      return jsonb_build_object('ok', false, 'error', 'Para marcar, escanea con tu celular el QR de la pantalla de la entrada.');
    end if;
    if coalesce(exigir, false) and disp is null then
      return jsonb_build_object('ok', false, 'error', 'No se pudo identificar tu celular. Recarga la página e inténtalo otra vez.');
    end if;
    select * into cod from codigos_kiosco where token = btrim(p_codigo);
    if cod.token is null then
      return jsonb_build_object('ok', false, 'error', 'Ese QR no es válido. Escanea el que está ahora en la pantalla.');
    end if;
    if cod.vence_en < now() then
      return jsonb_build_object('ok', false, 'error', 'Ese QR ya cambió. Escanea el que está ahora en la pantalla.');
    end if;
    if exists (select 1 from usos_codigo where token = cod.token and usuario_id = yo.id) then
      return jsonb_build_object('ok', false, 'error', 'Ya usaste este QR. Espera el siguiente (cambia cada 30 segundos).');
    end if;
  end if;

  select * into ultimo from marcajes
   where usuario_id = yo.id order by marcado_en desc, id desc limit 1;

  if tipo is null then
    tipo := case when ultimo.tipo = 'entrada' then 'salida' else 'entrada' end;
  end if;
  if tipo not in ('entrada','salida') then
    raise exception 'Tipo de marcaje inválido.';
  end if;
  if tipo = 'entrada' and ultimo.tipo = 'entrada' then
    raise exception 'Ya tienes una entrada abierta. Marca tu salida primero.';
  end if;
  if tipo = 'salida' and (ultimo.id is null or ultimo.tipo = 'salida') then
    raise exception 'No tienes una entrada abierta para marcar salida.';
  end if;

  -- Liga el celular la primera vez que marca con él.
  if disp is not null and yo.dispositivo_id is null then
    update perfiles set dispositivo_id = disp, dispositivo_en = now() where id = yo.id;
  end if;

  insert into marcajes (usuario_id, tipo, nota, registrado_por)
  values (yo.id, tipo, nullif(left(trim(p_nota), 300), ''), yo.id)
  returning * into nuevo;
  if cod.token is not null then
    insert into usos_codigo (token, usuario_id, marcaje_id) values (cod.token, yo.id, nuevo.id);
  end if;
  return jsonb_build_object('ok', true, 'marcaje', to_jsonb(nuevo));
end $$;

-- Quién está dentro y quién fuera ahora (solo administradores).
-- "Dentro" = su último marcaje es una entrada. Solo cuenta trabajadores activos.
create or replace function public.presencia()
returns table (id uuid, nombre text, numero_empleado text, dentro boolean, ultimo_marcaje timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo un administrador puede ver quién está dentro.'; end if;
  return query
    select p.id, p.nombre, p.numero_empleado,
           coalesce(u.tipo = 'entrada', false), u.marcado_en
      from perfiles p
      left join lateral (select m.tipo, m.marcado_en from marcajes m where m.usuario_id = p.id
                          order by m.marcado_en desc, m.id desc limit 1) u on true
     where p.activo order by p.nombre;
end $$;
revoke execute on function public.presencia() from public, anon;
grant  execute on function public.presencia() to authenticated;

-- Permisos de ejecución: lo interno no se puede llamar desde el navegador.
revoke execute on function public._kiosco_valido(text) from public, anon, authenticated;
revoke execute on function public.registrar_marcaje(text, text, text, text) from public, anon;
grant  execute on function public.registrar_marcaje(text, text, text, text) to authenticated;
revoke execute on function public.token_kiosco(boolean) from public, anon;
grant  execute on function public.token_kiosco(boolean) to authenticated;
grant  execute on function public.kiosco_codigo(text) to anon, authenticated;
grant  execute on function public.kiosco_recientes(text) to anon, authenticated;

-- ---------- Seguridad por fila (RLS) ---------------------------------
-- La llave pública del navegador solo puede hacer lo que permiten
-- estas políticas.

alter table public.perfiles      enable row level security;
alter table public.marcajes      enable row level security;
alter table public.configuracion enable row level security;
alter table public.secretos      enable row level security;   -- sin políticas: inaccesible desde la API
alter table public.altas         enable row level security;
alter table public.codigos_kiosco enable row level security;  -- sin políticas: inaccesible desde la API
alter table public.usos_codigo   enable row level security;   -- sin políticas: inaccesible desde la API

drop policy if exists "ver perfil propio o admin"   on public.perfiles;
drop policy if exists "admin actualiza perfiles"    on public.perfiles;
create policy "ver perfil propio o admin" on public.perfiles
  for select to authenticated using (id = auth.uid() or public.es_admin());
create policy "admin actualiza perfiles" on public.perfiles
  for update to authenticated using (public.es_admin()) with check (public.es_admin());
-- (No hay política de insert ni delete: los perfiles los crea el trigger.
--  Dar de baja = poner activo en false desde la app: ya no puede marcar,
--  no aparece en el kiosco y su historial se conserva para los reportes.
--  Para borrarlo del todo, con su historial, elimínalo en
--  Supabase > Authentication > Users.)

drop policy if exists "ver marcajes propios o admin" on public.marcajes;
drop policy if exists "admin crea marcajes"          on public.marcajes;
drop policy if exists "admin edita marcajes"         on public.marcajes;
drop policy if exists "admin borra marcajes"         on public.marcajes;
create policy "ver marcajes propios o admin" on public.marcajes
  for select to authenticated using (usuario_id = auth.uid() or public.es_admin());
create policy "admin crea marcajes" on public.marcajes
  for insert to authenticated with check (public.es_admin());
create policy "admin edita marcajes" on public.marcajes
  for update to authenticated using (public.es_admin()) with check (public.es_admin());
create policy "admin borra marcajes" on public.marcajes
  for delete to authenticated using (public.es_admin());
-- Los trabajadores marcan SOLO con la función registrar_marcaje().

drop policy if exists "admin ve altas"    on public.altas;
drop policy if exists "admin borra altas" on public.altas;
create policy "admin ve altas" on public.altas
  for select to authenticated using (public.es_admin());
create policy "admin borra altas" on public.altas
  for delete to authenticated using (public.es_admin());
-- (Las altas se crean con la función agregar_trabajador().)

drop policy if exists "configuracion visible"   on public.configuracion;
drop policy if exists "admin edita configuracion" on public.configuracion;
create policy "configuracion visible" on public.configuracion
  for select to anon, authenticated using (true);   -- logo y nombre en la pantalla de acceso
create policy "admin edita configuracion" on public.configuracion
  for update to authenticated using (public.es_admin()) with check (public.es_admin());

-- Listo. Primer usuario que se registre = administrador.
