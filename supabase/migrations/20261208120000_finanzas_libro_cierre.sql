-- Finanzas (libro): cierre manual de mes.
-- Un mes cerrado no admite cambios en sus tablas, filas ni % de reparto. Cerrar y
-- reabrir exige `finanzas.libro.cerrar_mes`. El bloqueo vive en triggers para que
-- valga también por API/MCP, no solo en la UI.

alter table public.fin_libro_meses
  add column closed    boolean not null default false,
  add column closed_at timestamptz,
  add column closed_by uuid;

-- ── ¿Está cerrado ese mes? ─────────────────────────────────────────────────────
create or replace function public.fin_libro_mes_cerrado(p_company text, p_year int, p_month int)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select m.closed from public.fin_libro_meses m
      where m.company_id = p_company and m.year = p_year and m.month = p_month),
    false)
$$;

-- ── Tablas y filas: nada se toca en un mes cerrado ────────────────────────────
create or replace function public.fin_libro_bloquea_tablas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op <> 'INSERT' and public.fin_libro_mes_cerrado(old.company_id, old.year, old.month) then
    raise exception 'El mes %/% está cerrado: reábrelo para editarlo', old.month, old.year
      using errcode = 'check_violation';
  end if;
  if tg_op <> 'DELETE' and public.fin_libro_mes_cerrado(new.company_id, new.year, new.month) then
    raise exception 'El mes %/% está cerrado: reábrelo para editarlo', new.month, new.year
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger fin_libro_tablas_bloqueo_cierre
  before insert or update or delete on public.fin_libro_tablas
  for each row execute function public.fin_libro_bloquea_tablas();

-- security definer: debe ver la tabla padre aunque el que escribe no pueda leerla.
create or replace function public.fin_libro_bloquea_filas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cerrado boolean := false;
begin
  -- El FK client_id (on delete set null) es un UPDATE: dejarlo pasar aunque el mes
  -- esté cerrado, o borrar una marca fallaría.
  if tg_op = 'UPDATE' and new.client_id is null and old.client_id is not null
     and (to_jsonb(new) - 'client_id') = (to_jsonb(old) - 'client_id') then
    return new;
  end if;
  if tg_op <> 'INSERT' then
    select public.fin_libro_mes_cerrado(t.company_id, t.year, t.month) into v_cerrado
      from public.fin_libro_tablas t where t.id = old.tabla_id;
  end if;
  if not coalesce(v_cerrado, false) and tg_op <> 'DELETE' then
    select public.fin_libro_mes_cerrado(t.company_id, t.year, t.month) into v_cerrado
      from public.fin_libro_tablas t where t.id = new.tabla_id;
  end if;
  if coalesce(v_cerrado, false) then
    raise exception 'El mes está cerrado: reábrelo para editarlo'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger fin_libro_filas_bloqueo_cierre
  before insert or update or delete on public.fin_libro_filas
  for each row execute function public.fin_libro_bloquea_filas();

-- ── fin_libro_meses: cerrar/reabrir con su capability; % congelados si cerrado ──
create or replace function public.fin_libro_meses_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_antes_cerrado boolean := false;
begin
  if tg_op = 'DELETE' then
    if old.closed then
      raise exception 'El mes está cerrado' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    v_antes_cerrado := old.closed;
  end if;

  -- auth.uid() null = service_role / cron: sin chequeo de capability.
  if new.closed is distinct from v_antes_cerrado and auth.uid() is not null
     and not public.user_can('finanzas.libro.cerrar_mes') then
    raise exception 'No tienes permiso para cerrar o reabrir el mes'
      using errcode = 'insufficient_privilege';
  end if;

  if tg_op = 'UPDATE' and (
       new.pct_gastos is distinct from old.pct_gastos
       or new.pct_socios is distinct from old.pct_socios
       or new.pct_ganancia is distinct from old.pct_ganancia) then
    if old.closed and new.closed then
      raise exception 'El mes está cerrado: reábrelo para editarlo'
        using errcode = 'check_violation';
    end if;
    if auth.uid() is not null and not public.user_can('finanzas.libro.manage') then
      raise exception 'No tienes permiso para cambiar el reparto'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  if new.closed and not v_antes_cerrado then
    new.closed_at := now();
    new.closed_by := auth.uid();
  elsif not new.closed then
    new.closed_at := null;
    new.closed_by := null;
  end if;
  return new;
end;
$$;

create trigger fin_libro_meses_guard
  before insert or update or delete on public.fin_libro_meses
  for each row execute function public.fin_libro_meses_guard();

-- Quien solo puede cerrar (sin llenar el libro) también escribe su fila del mes;
-- el trigger impide que toque los %.
create policy "fin_libro_meses_cerrar_insert" on public.fin_libro_meses
  for insert to authenticated
  with check (
    user_can('finanzas.libro.cerrar_mes')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );
create policy "fin_libro_meses_cerrar_update" on public.fin_libro_meses
  for update to authenticated
  using (
    user_can('finanzas.libro.cerrar_mes')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  )
  with check (
    user_can('finanzas.libro.cerrar_mes')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );

-- ── Capability nueva: mismas reglas que el módulo `finanzas` ───────────────────
-- (una capability sin fila en module_permissions queda ABIERTA a todos)
do $$
declare
  cid text;
  v_default jsonb := jsonb_build_object(
    'deny', '[]'::jsonb,
    'rules', jsonb_build_array(
      jsonb_build_object('all', jsonb_build_array(
        jsonb_build_object('type', 'min_level', 'value', 4, 'ids', '[]'::jsonb)
      ))
    )
  );
  v_rule jsonb;
begin
  for cid in
    select distinct company_id::text from public.users where company_id is not null
  loop
    select rules into v_rule
      from public.module_permissions
     where company_id::text = cid and module_key = 'finanzas';

    insert into public.module_permissions (company_id, module_key, rules)
    values (cid, 'finanzas.libro.cerrar_mes', coalesce(v_rule, v_default))
    on conflict (company_id, module_key) do nothing;
  end loop;
end;
$$;
