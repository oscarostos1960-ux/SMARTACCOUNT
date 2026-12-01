-- =============================================================================
-- Smart Account 2 · Movimientos pendientes de registro (grabados por voz)
--  · pendientes_registro: cada grabación con su transcripción; se registra después con calma.
--  · Bucket privado "audios": las grabaciones, en <usuario>/<archivo>.
-- =============================================================================

create table public.pendientes_registro (
  id             bigint generated always as identity primary key,
  usuario_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  espacio_id     bigint not null default privado.espacio_por_omision() references public.espacios(id),
  audio_ruta     text unique,                          -- ruta en el bucket "audios"
  audio_tipo     text,
  duracion_seg   integer,
  transcripcion  text,
  error          text,                                 -- si la transcripción falló
  estado         text not null default 'pendiente' check (estado in ('pendiente', 'registrado', 'descartado')),
  transaccion_id bigint references public.transacciones(id) on delete set null,
  registrado_en  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
comment on table public.pendientes_registro is 'Grabaciones de voz de movimientos que faltan por registrar';
create index pendientes_registro_estado_idx on public.pendientes_registro (espacio_id, estado, created_at desc);
create index pendientes_registro_transaccion_idx on public.pendientes_registro (transaccion_id) where transaccion_id is not null;
create trigger pendientes_registro_updated before update on public.pendientes_registro
  for each row execute function public.tg_set_updated_at();

alter table public.pendientes_registro enable row level security;
-- Cada quien ve lo que grabó; el titular ve todo lo de su espacio. Graba quien puede capturar movimientos.
create policy pendientes_select on public.pendientes_registro for select to authenticated
  using (usuario_id = (select auth.uid()) or (select privado.es_titular()));
create policy pendientes_insert on public.pendientes_registro for insert to authenticated
  with check (usuario_id = (select auth.uid())
              and ((select privado.es_titular()) or cardinality((select privado.cuentas_editables())) > 0));
create policy pendientes_update on public.pendientes_registro for update to authenticated
  using (usuario_id = (select auth.uid()) or (select privado.es_titular()))
  with check (usuario_id = (select auth.uid()) or (select privado.es_titular()));
create policy pendientes_delete on public.pendientes_registro for delete to authenticated
  using (usuario_id = (select auth.uid()) or (select privado.es_titular()));
create policy pendientes_espacio on public.pendientes_registro as restrictive for all to authenticated
  using (espacio_id = (select privado.mi_espacio()))
  with check (espacio_id = (select privado.mi_espacio()));

-- Grabaciones: bucket privado, cada usuario en su carpeta (25 MB máximo)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audios', 'audios', false, 26214400,
        array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do nothing;

create policy audios_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'audios' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select privado.es_titular())));
create policy audios_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy audios_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audios' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select privado.es_titular())));

-- Solo archivos del propio espacio (como los estados de cuenta)
drop policy if exists archivos_espacio on storage.objects;
create policy archivos_espacio on storage.objects as restrictive for all to authenticated
  using (
    bucket_id not in ('documentos', 'estados', 'audios')
    or (bucket_id = 'documentos' and (select privado.cuentas_espacio()) @> array[((storage.foldername(name))[1])::bigint])
    or (bucket_id in ('estados', 'audios') and (select privado.usuarios_espacio()) @> array[(storage.foldername(name))[1]]))
  with check (
    bucket_id not in ('documentos', 'estados', 'audios')
    or (bucket_id = 'documentos' and (select privado.cuentas_espacio()) @> array[((storage.foldername(name))[1])::bigint])
    or (bucket_id in ('estados', 'audios') and (select privado.usuarios_espacio()) @> array[(storage.foldername(name))[1]]));
