-- =====================================================================
--  Control de asistencia: esquema para Supabase (PostgreSQL)
--  Pega TODO este archivo en Supabase > SQL Editor > New query > Run.
--  Se puede volver a correr: no borra datos existentes.
-- =====================================================================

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

-- ---------- Funciones auxiliares -------------------------------------

-- ¿El usuario con sesión es administrador activo?
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and rol = 'admin' and activo);
$$;

-- Al registrarse alguien, se crea su perfil.
-- El PRIMER usuario queda como administrador activo; los demás quedan
-- como "usuario" pendientes de activar por un administrador.
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare primero boolean;
begin
  perform pg_advisory_xact_lock(7300101);
  select not exists (select 1 from perfiles) into primero;
  insert into perfiles (id, email, nombre, rol, activo)
  values (
    new.id,
    new.email,
    coalesce(nullif(left(trim(new.raw_user_meta_data->>'nombre'), 120), ''), split_part(new.email, '@', 1)),
    case when primero then 'admin' else 'usuario' end,
    primero
  );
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

-- Marcaje del propio trabajador. La hora la pone el SERVIDOR (no el
-- navegador), así nadie puede adelantar o atrasar su reloj.
-- Valida que se alternen entrada y salida.
create or replace function public.registrar_marcaje(p_tipo text, p_nota text default null)
returns public.marcajes
language plpgsql security definer set search_path = public as $$
declare
  yo      perfiles;
  ultimo  marcajes;
  nuevo   marcajes;
begin
  select * into yo from perfiles where id = auth.uid();
  if yo.id is null then
    raise exception 'No hay sesión iniciada.';
  end if;
  if not yo.activo then
    raise exception 'Tu cuenta aún no está activa. Pide a un administrador que la active.';
  end if;
  if p_tipo not in ('entrada','salida') then
    raise exception 'Tipo de marcaje inválido.';
  end if;

  perform pg_advisory_xact_lock(hashtext(yo.id::text));
  select * into ultimo from marcajes
   where usuario_id = yo.id order by marcado_en desc, id desc limit 1;

  if p_tipo = 'entrada' and ultimo.tipo = 'entrada' then
    raise exception 'Ya tienes una entrada abierta. Marca tu salida primero.';
  end if;
  if p_tipo = 'salida' and (ultimo.id is null or ultimo.tipo = 'salida') then
    raise exception 'No tienes una entrada abierta para marcar salida.';
  end if;

  insert into marcajes (usuario_id, tipo, nota, registrado_por)
  values (yo.id, p_tipo, nullif(left(trim(p_nota), 300), ''), yo.id)
  returning * into nuevo;
  return nuevo;
end $$;

revoke execute on function public.registrar_marcaje(text, text) from public, anon;
grant  execute on function public.registrar_marcaje(text, text) to authenticated;

-- ---------- Seguridad por fila (RLS) ---------------------------------
-- La llave pública del navegador solo puede hacer lo que permiten
-- estas políticas.

alter table public.perfiles      enable row level security;
alter table public.marcajes      enable row level security;
alter table public.configuracion enable row level security;

drop policy if exists "ver perfil propio o admin"   on public.perfiles;
drop policy if exists "admin actualiza perfiles"    on public.perfiles;
create policy "ver perfil propio o admin" on public.perfiles
  for select to authenticated using (id = auth.uid() or public.es_admin());
create policy "admin actualiza perfiles" on public.perfiles
  for update to authenticated using (public.es_admin()) with check (public.es_admin());
-- (No hay política de insert ni delete: los perfiles los crea el trigger.
--  Para dar de baja a alguien, desactívalo; para borrarlo del todo,
--  elimínalo en Supabase > Authentication > Users.)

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

drop policy if exists "configuracion visible"   on public.configuracion;
drop policy if exists "admin edita configuracion" on public.configuracion;
create policy "configuracion visible" on public.configuracion
  for select to anon, authenticated using (true);   -- logo y nombre en la pantalla de acceso
create policy "admin edita configuracion" on public.configuracion
  for update to authenticated using (public.es_admin()) with check (public.es_admin());

-- Listo. Primer usuario que se registre = administrador.
