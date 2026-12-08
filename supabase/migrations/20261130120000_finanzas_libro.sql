-- Finanzas v2: "libro" libre que replica la hoja de cálculo de Administración
-- (Relación %, Distribución y cuentas). Reemplaza en la UI al circuito factura →
-- cobro → partidas; las tablas fin_* anteriores quedan intactas como histórico.
--
-- IMPORTANTE: el seed de module_permissions va en esta misma migración porque una
-- capability sin fila queda ABIERTA a todos.

-- ── Tablas del libro: una por bloque de la hoja, por mes ───────────────────────
-- `rol` le da significado al dashboard (cartera, cobro_bs, gasto, …). Las tablas
-- que crea Administración a su gusto usan 'libre'.
create table public.fin_libro_tablas (
  id         uuid primary key default gen_random_uuid(),
  company_id text not null,
  year       int not null,
  month      int not null check (month between 1 and 12),
  vista      text not null check (vista in ('relacion', 'distribucion', 'cuentas')),
  rol        text not null check (rol <> ''),
  titulo     text not null check (length(btrim(titulo)) > 0),
  orden      numeric not null default 0,
  created_at timestamptz not null default now()
);

create index fin_libro_tablas_mes_idx on public.fin_libro_tablas (company_id, year, month);
-- Una sola tabla por rol y mes (evita duplicar la plantilla si dos personas abren a la vez).
create unique index fin_libro_tablas_rol_unico
  on public.fin_libro_tablas (company_id, year, month, rol)
  where rol <> 'libre';

-- ── Filas ──────────────────────────────────────────────────────────────────────
-- El id lo genera el cliente para que el autoguardado (upsert) nunca duplique.
-- monto_usd se guarda ya calculado (bs / tasa) para poder analizarlo en SQL;
-- `formula` conserva lo que se escribió, p. ej. "=(3350+1998)/891,11".
create table public.fin_libro_filas (
  id          uuid primary key default gen_random_uuid(),
  tabla_id    uuid not null references public.fin_libro_tablas(id) on delete cascade,
  company_id  text not null,
  orden       numeric not null default 0,
  fecha       date,
  descripcion text not null default '',
  monto_bs    numeric(18, 4),
  tasa        numeric(18, 4),
  monto_usd   numeric(18, 4),
  formula     text,
  -- Solo en cobros: filas de la tabla de cartera que ese cobro cubre.
  cartera_ids uuid[] not null default '{}',
  -- Solo en cartera: marca de Empresa → Clientes de la que se trajo.
  client_id   uuid references public.metric_clients(id) on delete set null,
  nota        text not null default '',
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);

create index fin_libro_filas_tabla_idx on public.fin_libro_filas (tabla_id);

-- ── % de reparto del mes ───────────────────────────────────────────────────────
create table public.fin_libro_meses (
  company_id   text not null,
  year         int not null,
  month        int not null check (month between 1 and 12),
  pct_gastos   numeric(5, 2) not null default 72,
  pct_socios   numeric(5, 2) not null default 18,
  pct_ganancia numeric(5, 2) not null default 10,
  primary key (company_id, year, month)
);

-- ── RLS ────────────────────────────────────────────────────────────────────────
alter table public.fin_libro_tablas enable row level security;
alter table public.fin_libro_filas enable row level security;
alter table public.fin_libro_meses enable row level security;

create policy "fin_libro_tablas_read" on public.fin_libro_tablas
  for select to authenticated using (
    user_can('finanzas')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );
create policy "fin_libro_tablas_write" on public.fin_libro_tablas
  for all to authenticated
  using (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  )
  with check (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );

create policy "fin_libro_filas_read" on public.fin_libro_filas
  for select to authenticated using (
    user_can('finanzas')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );
create policy "fin_libro_filas_write" on public.fin_libro_filas
  for all to authenticated
  using (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  )
  with check (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
    and exists (
      select 1 from public.fin_libro_tablas t
      where t.id = fin_libro_filas.tabla_id and t.company_id = fin_libro_filas.company_id
    )
  );

create policy "fin_libro_meses_read" on public.fin_libro_meses
  for select to authenticated using (
    user_can('finanzas')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );
create policy "fin_libro_meses_write" on public.fin_libro_meses
  for all to authenticated
  using (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  )
  with check (
    user_can('finanzas.libro.manage')
    and company_id = (select u.company_id::text from public.users u where u.user_id = auth.uid())
  );

alter publication supabase_realtime add table public.fin_libro_tablas;
alter publication supabase_realtime add table public.fin_libro_filas;
alter publication supabase_realtime add table public.fin_libro_meses;

-- ── Capabilities nuevas: mismas reglas que el módulo `finanzas` ────────────────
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
  v_key text;
begin
  for cid in
    select distinct company_id::text from public.users where company_id is not null
  loop
    select rules into v_rule
      from public.module_permissions
     where company_id::text = cid and module_key = 'finanzas';

    foreach v_key in array array[
      'finanzas.relacion',
      'finanzas.cuentas',
      'finanzas.libro.manage'
    ]
    loop
      insert into public.module_permissions (company_id, module_key, rules)
      values (cid, v_key, coalesce(v_rule, v_default))
      on conflict (company_id, module_key) do nothing;
    end loop;
  end loop;
end;
$$;
