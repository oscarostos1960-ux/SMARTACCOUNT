-- Conciliación más fina: cada movimiento importado cuenta en el estado de cuenta del que vino
-- (aunque su fecha de compra sea anterior al corte); los capturados a mano o importados de una
-- "consulta" sin periodo se ubican por su fecha.
create or replace function public.conciliacion_estados(p_cuenta bigint)
returns table (importacion_id bigint, saldo_sistema numeric, movimientos_periodo bigint)
language sql stable security invoker set search_path = public as $$
  with imps as (
    select id, periodo_fin from public.importaciones where cuenta_id = p_cuenta and estado = 'importado'
  )
  select i.id,
         c.saldo_inicial + coalesce((
           select sum(t.abono - t.cargo)
           from public.transacciones t left join imps it on it.id = t.importacion_id
           where t.cuenta_id = i.cuenta_id
             and case when it.periodo_fin is not null then it.periodo_fin <= i.periodo_fin else t.fecha <= i.periodo_fin end
         ), 0),
         (select count(*) from public.transacciones t
           where t.cuenta_id = i.cuenta_id and t.fecha between i.periodo_inicio and i.periodo_fin)
  from public.importaciones i join public.cuentas c on c.id = i.cuenta_id
  where i.cuenta_id = p_cuenta and i.estado = 'importado' and i.periodo_fin is not null
$$;
