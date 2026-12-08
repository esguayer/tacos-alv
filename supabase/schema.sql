-- Tacos ALV · Tarjeta de sellos · esquema de Supabase
-- Idempotente: se puede volver a correr completo sin perder datos.
--
-- Seguridad:
--  * Las tablas no se pueden leer ni escribir directamente desde la app (RLS sin políticas).
--  * El personal usa funciones personal_* que piden la clave compartida del personal.
--  * Cada cliente ve SOLO su tarjeta con cliente_tarjeta(token); el token es un código
--    aleatorio largo que va en su link / QR personal.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Clave del personal (solo se guarda su hash bcrypt) e intentos fallidos.
create table if not exists private.config(
  id int primary key default 1 check (id = 1),
  clave_hash text not null
);
create table if not exists private.intentos(ts timestamptz not null default now());

-- Sellos necesarios para el premio.
create or replace function private.meta() returns int language sql immutable as $$ select 8 $$;

create table if not exists public.clientes(
  id uuid primary key default gen_random_uuid(),
  token text not null unique default translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_'),
  nombre text not null check (length(btrim(nombre)) between 1 and 80),
  telefono text unique check (telefono is null or telefono ~ '^[0-9]{7,15}$'),
  nota text not null default '' check (length(nota) <= 300),
  sellos int not null default 0 check (sellos between 0 and 8),
  premios int not null default 0 check (premios >= 0),
  ultimo_sello timestamptz,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create table if not exists public.movimientos(
  id bigint generated always as identity primary key,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  tipo text not null check (tipo in ('alta', 'sello', 'quitar', 'canje')),
  sellos int not null,
  ts timestamptz not null default now()
);
create index if not exists movimientos_cliente on public.movimientos(cliente_id, ts desc);
create index if not exists movimientos_ts on public.movimientos(ts);
alter table public.clientes enable row level security;
alter table public.movimientos enable row level security;
revoke all on public.clientes, public.movimientos from anon, authenticated;

-- Verifica la clave. Con muchos intentos fallidos recientes, cada intento se vuelve lento.
create or replace function private.ok(p_clave text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h text; fallos int;
begin
  select count(*) into fallos from private.intentos where ts > now() - interval '10 minutes';
  if fallos >= 20 then perform pg_sleep(2); end if;
  select clave_hash into h from private.config where id = 1;
  if h is not null and p_clave is not null and h = extensions.crypt(p_clave, h) then return true; end if;
  delete from private.intentos where ts < now() - interval '1 day';
  insert into private.intentos default values;
  return false;
end $$;
revoke all on function private.ok(text) from public, anon, authenticated;

-- Cliente en el formato que usa la app del personal.
create or replace function private.json_cliente(c public.clientes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'token', c.token, 'nombre', c.nombre, 'telefono', c.telefono,
    'nota', c.nota, 'sellos', c.sellos, 'premios', c.premios, 'ultimo_sello', c.ultimo_sello,
    'creado', c.creado, 'actualizado', c.actualizado)
$$;
revoke all on function private.json_cliente(public.clientes) from public, anon, authenticated;

create or replace function private.tel(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '')
$$;

-- ───────────── Personal ─────────────

create or replace function public.personal_entrar(p_clave text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return jsonb_build_object('ok', private.ok(p_clave), 'meta', private.meta());
end $$;

create or replace function public.personal_clientes(p_clave text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare lista jsonb; hoy jsonb; zona text := 'America/Cancun';
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  select coalesce(jsonb_agg(private.json_cliente(c) order by c.actualizado desc), '[]'::jsonb) into lista from public.clientes c;
  select jsonb_build_object(
      'sellos', count(*) filter (where tipo = 'sello') - count(*) filter (where tipo = 'quitar'),
      'canjes', count(*) filter (where tipo = 'canje'),
      'altas', count(*) filter (where tipo = 'alta'))
    into hoy from public.movimientos
    where ts >= (date_trunc('day', now() at time zone zona) at time zone zona);
  return jsonb_build_object('ok', true, 'meta', private.meta(), 'clientes', lista, 'hoy', hoy);
end $$;

create or replace function public.personal_alta(p_clave text, p_nombre text, p_telefono text, p_nota text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes; t text := private.tel(p_telefono);
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  if length(btrim(coalesce(p_nombre, ''))) = 0 then return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  if t is not null and length(t) not between 7 and 15 then return jsonb_build_object('ok', false, 'error', 'telefono'); end if;
  if t is not null and exists (select 1 from public.clientes where telefono = t) then
    return jsonb_build_object('ok', false, 'error', 'repetido');
  end if;
  insert into public.clientes(nombre, telefono, nota) values (left(btrim(p_nombre), 80), t, left(coalesce(p_nota, ''), 300))
    returning * into c;
  insert into public.movimientos(cliente_id, tipo, sellos) values (c.id, 'alta', 0);
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

create or replace function public.personal_editar(p_clave text, p_id uuid, p_nombre text, p_telefono text, p_nota text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes; t text := private.tel(p_telefono);
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  if length(btrim(coalesce(p_nombre, ''))) = 0 then return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  if t is not null and length(t) not between 7 and 15 then return jsonb_build_object('ok', false, 'error', 'telefono'); end if;
  if t is not null and exists (select 1 from public.clientes where telefono = t and id <> p_id) then
    return jsonb_build_object('ok', false, 'error', 'repetido');
  end if;
  update public.clientes set nombre = left(btrim(p_nombre), 80), telefono = t, nota = left(coalesce(p_nota, ''), 300), actualizado = now()
    where id = p_id returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

-- Agrega un sello. No pasa de la meta: al llegar, hay que canjear el premio primero.
create or replace function public.personal_sellar(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  update public.clientes set sellos = sellos + 1, ultimo_sello = now(), actualizado = now()
    where id = p_id and sellos < private.meta() returning * into c;
  if c.id is null then
    select * into c from public.clientes where id = p_id;
    if c.id is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
    return jsonb_build_object('ok', false, 'error', 'completa', 'cliente', private.json_cliente(c));
  end if;
  insert into public.movimientos(cliente_id, tipo, sellos) values (c.id, 'sello', c.sellos);
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

-- Quita un sello (para corregir un error).
create or replace function public.personal_quitar(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  update public.clientes set sellos = sellos - 1, actualizado = now()
    where id = p_id and sellos > 0 returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'vacia'); end if;
  insert into public.movimientos(cliente_id, tipo, sellos) values (c.id, 'quitar', c.sellos);
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

-- Entrega el premio: la tarjeta vuelve a 0 y se cuenta un premio canjeado.
create or replace function public.personal_canjear(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  update public.clientes set sellos = 0, premios = premios + 1, actualizado = now()
    where id = p_id and sellos >= private.meta() returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'incompleta'); end if;
  insert into public.movimientos(cliente_id, tipo, sellos) values (c.id, 'canje', 0);
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

create or replace function public.personal_historial(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare filas jsonb;
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'sellos', sellos, 'ts', ts) order by ts desc), '[]'::jsonb)
    into filas from (select * from public.movimientos where cliente_id = p_id order by ts desc limit 100) m;
  return jsonb_build_object('ok', true, 'movimientos', filas);
end $$;

create or replace function public.personal_borrar(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  delete from public.clientes where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Cambia el link del cliente (si lo perdió o lo compartió por error). El link anterior deja de servir.
create or replace function public.personal_nuevo_link(p_clave text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  update public.clientes set token = translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_'), actualizado = now()
    where id = p_id returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true, 'cliente', private.json_cliente(c));
end $$;

create or replace function public.personal_cambiar_clave(p_clave text, p_nueva text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.ok(p_clave) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  if p_nueva is null or length(p_nueva) < 8 then return jsonb_build_object('ok', false, 'error', 'corta'); end if;
  update private.config set clave_hash = extensions.crypt(p_nueva, extensions.gen_salt('bf', 8)) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- ───────────── Cliente ─────────────

-- Lo que ve el cliente con su link: solo su nombre de pila y sus sellos.
create or replace function public.cliente_tarjeta(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  if p_token is null or length(p_token) < 20 then return jsonb_build_object('ok', false); end if;
  select * into c from public.clientes where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'nombre', split_part(c.nombre, ' ', 1), 'sellos', c.sellos,
    'premios', c.premios, 'meta', private.meta(), 'ultimo_sello', c.ultimo_sello);
end $$;

-- Permisos: la app (anon) solo puede ejecutar estas funciones.
do $$
declare f text;
begin
  foreach f in array array[
    'public.personal_entrar(text)', 'public.personal_clientes(text)',
    'public.personal_alta(text, text, text, text)', 'public.personal_editar(text, uuid, text, text, text)',
    'public.personal_sellar(text, uuid)', 'public.personal_quitar(text, uuid)', 'public.personal_canjear(text, uuid)',
    'public.personal_historial(text, uuid)', 'public.personal_borrar(text, uuid)', 'public.personal_nuevo_link(text, uuid)',
    'public.personal_cambiar_clave(text, text)', 'public.cliente_tarjeta(text)']
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
revoke all on function private.tel(text), private.meta() from public, anon, authenticated;
