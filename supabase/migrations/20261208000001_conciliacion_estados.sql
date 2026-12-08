-- =============================================================================
-- Smart Account 2 · Estados de cuenta guardados: conciliación con el sistema
--  · conciliacion_estados(cuenta): para cada estado de cuenta importado de la cuenta,
--    el saldo que tiene Smart Account al último movimiento con fecha hasta el corte.
--    Con permisos del usuario (security invoker): solo ve lo de sus cuentas.
-- =============================================================================

create or replace function public.conciliacion_estados(p_cuenta bigint)
returns table (importacion_id bigint, saldo_sistema numeric, movimientos_periodo bigint)
language sql stable security invoker set search_path = public as $$
  select i.id,
         (select v.saldo from public.v_transacciones v
           where v.cuenta_id = i.cuenta_id and v.fecha <= i.periodo_fin
           order by v.folio desc limit 1),
         (select count(*) from public.transacciones t
           where t.cuenta_id = i.cuenta_id and t.fecha between i.periodo_inicio and i.periodo_fin)
  from public.importaciones i
  where i.cuenta_id = p_cuenta and i.estado = 'importado' and i.periodo_fin is not null
$$;
revoke execute on function public.conciliacion_estados(bigint) from public, anon;
grant execute on function public.conciliacion_estados(bigint) to authenticated;
