-- Ejecutar completo en Supabase > SQL Editor
create extension if not exists pgcrypto;

-- Usuarios: correo + contraseña (hash bcrypt). Los agrega el administrador con backend/scripts/crear-usuario.js
create table if not exists public.usuarios (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email)),
  password_hash text not null,
  activo        boolean not null default true,
  creado_en     timestamptz not null default now()
);

-- Sesiones: clave aleatoria (se guarda solo su hash SHA-256) con vencimiento
create table if not exists public.sesiones (
  token_hash text primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  expira_en  timestamptz not null
);

create table if not exists public.catalogo_adultos (
  orden int primary key, clave text unique not null, farmaco text, datos jsonb not null);
create table if not exists public.catalogo_pediatrico (
  orden int primary key, clave text unique not null, farmaco text, datos jsonb not null);
create table if not exists public.anestesicos (
  orden int primary key, nombre text, concentracion text, dosis_max_mg_kg numeric,
  dosis_max_abs_mg numeric, mg_por_tubo numeric, observacion text);
create table if not exists public.guias (
  id serial primary key, fuente text, hoja text, seccion text, orden int, columnas jsonb, fila jsonb);

-- Sugerencias enviadas por los usuarios (medicamentos faltantes, errores, mejoras). Las revisa el administrador.
create table if not exists public.sugerencias (
  id         uuid primary key default gen_random_uuid(),
  usuario_id uuid references public.usuarios(id) on delete set null,
  email      text,
  titulo     text not null,
  mensaje    text not null,
  creado_en  timestamptz not null default now()
);

-- Conexiones: registro de cada ingreso (usuario, IP y dispositivo) para el panel del administrador
create table if not exists public.conexiones (
  id         uuid primary key default gen_random_uuid(),
  usuario_id uuid references public.usuarios(id) on delete set null,
  email      text,
  ip         text,
  agente     text,
  creado_en  timestamptz not null default now()
);

-- Seguridad: RLS activado y SIN políticas => la clave pública (anon) no puede leer nada.
-- Solo el backend, con la service_role key, accede a las tablas.
alter table public.usuarios            enable row level security;
alter table public.sesiones            enable row level security;
alter table public.catalogo_adultos    enable row level security;
alter table public.catalogo_pediatrico enable row level security;
alter table public.anestesicos         enable row level security;
alter table public.guias               enable row level security;
alter table public.sugerencias         enable row level security;
alter table public.conexiones          enable row level security;
revoke all on public.usuarios, public.sesiones, public.catalogo_adultos, public.catalogo_pediatrico,
              public.anestesicos, public.guias, public.sugerencias, public.conexiones from anon, authenticated;
