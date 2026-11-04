-- Cumpleaños de contacto de cliente: correo el día exacto y un solo aviso por persona.
--
-- Antes: la sección 2 de enqueue_date_notifications() insertaba con email=false (solo in-app)
-- y un mismo contacto presente en varias marcas generaba un aviso por marca.
-- Ahora:
--   - Se agrupa por contacto (nombre normalizado) y compañía: UN aviso por persona que
--     nombra todas las marcas.
--   - email=true solo el día exacto (offset 0) y solo para miembros de la línea de alguna
--     de las marcas. Nivel 4 (no miembro) y el aviso de 3 días quedan solo in-app.
--   - dedupe_key nuevo (sin id de cliente): client_contact_birthday:<company>:<contacto>:<fecha>:<user>.
-- El correo sale por el trigger on_notification_email -> notify-dispatch (sin cambios de BD).
-- Las secciones 1, 3 y 4 y el registro en notif_cron_runs son idénticos a
-- 20260901000000_fix_notif_date_cron_hardening.sql.

create or replace function public.enqueue_date_notifications()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today         date := (now() at time zone 'America/Caracas')::date;
  v_today3        date := v_today + 3;
  v_today_m       int  := extract(month from v_today)::int;
  v_today_d       int  := extract(day   from v_today)::int;
  v_rec           record;
  v_recipient     record;
  v_contact       jsonb;
  v_bday          int;
  v_bmonth        int;
  v_offset_days   int;
  v_target_date   date;
  v_title         text;
  v_body          text;
  v_dkey          text;
  v_inserted      int := 0;
  v_errors        int := 0;
  v_error_sample  text;
  v_rows          int;
begin

  -- ── 1. Client anniversaries & MDN-since dates ─────────────────────────────
  for v_rec in
    select c.id, c.name, c.company_id, c.line_id, c.anniversary_date, c.mdn_since
      from public.metric_clients c
     where c.deleted_at is null
       and (c.anniversary_date is not null or c.mdn_since is not null)
  loop
    begin
      if v_rec.anniversary_date is not null then
        for v_offset_days, v_target_date in
          values (0, v_today), (3, v_today3)
        loop
          if extract(month from v_rec.anniversary_date) = extract(month from v_target_date)
             and extract(day from v_rec.anniversary_date) = extract(day from v_target_date)
          then
            v_title := case v_offset_days
              when 0 then '🎂 Aniversario de cliente hoy'
              else        '📅 Aniversario de cliente en 3 días'
            end;
            v_body  := 'El cliente ' || v_rec.name || ' celebra su aniversario'
                       || case v_offset_days when 0 then ' hoy.' else ' en 3 días.' end;

            for v_recipient in
              select user_id from public.notif_client_recipients(v_rec.company_id, v_rec.line_id)
            loop
              v_dkey := 'client_anniversary:' || v_rec.id || ':' || v_target_date::text || ':' || v_recipient.user_id;
              insert into public.notifications
                (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
              values
                (v_rec.company_id, v_recipient.user_id, 'client_anniversary',
                 v_title, v_body, 'client', v_rec.id::text, false, false, v_dkey)
              on conflict (dedupe_key) where dedupe_key is not null do nothing;
              get diagnostics v_rows = row_count;
              v_inserted := v_inserted + v_rows;
            end loop;
          end if;
        end loop;
      end if;

      if v_rec.mdn_since is not null then
        for v_offset_days, v_target_date in
          values (0, v_today), (3, v_today3)
        loop
          if extract(month from v_rec.mdn_since) = extract(month from v_target_date)
             and extract(day from v_rec.mdn_since) = extract(day from v_target_date)
          then
            v_title := case v_offset_days
              when 0 then '🤝 Aniversario MDN de cliente hoy'
              else        '📅 Aniversario MDN de cliente en 3 días'
            end;
            v_body  := 'Hoy hace ' || (extract(year from v_today) - extract(year from v_rec.mdn_since))::int
                       || ' año(s) que ' || v_rec.name || ' trabaja con MDN'
                       || case v_offset_days when 0 then '.' else ' (en 3 días).' end;

            for v_recipient in
              select user_id from public.notif_client_recipients(v_rec.company_id, v_rec.line_id)
            loop
              v_dkey := 'client_mdn_anniversary:' || v_rec.id || ':' || v_target_date::text || ':' || v_recipient.user_id;
              insert into public.notifications
                (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
              values
                (v_rec.company_id, v_recipient.user_id, 'client_mdn_anniversary',
                 v_title, v_body, 'client', v_rec.id::text, false, false, v_dkey)
              on conflict (dedupe_key) where dedupe_key is not null do nothing;
              get diagnostics v_rows = row_count;
              v_inserted := v_inserted + v_rows;
            end loop;
          end if;
        end loop;
      end if;
    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample, 'client_anniversary client=' || v_rec.id || ': ' || sqlerrm);
    end;
  end loop;

  -- ── 2. Client contact birthdays ───────────────────────────────────────────
  -- contacts jsonb shape: [{ name, role, birth_day (int|''), birth_month (int|'') }]
  -- Un mismo contacto (mismo nombre) en varias marcas se agrupa en UN aviso por persona
  -- que nombra todas las marcas. El día exacto (offset 0) va además por correo a los
  -- miembros de la línea; nivel 4 (no miembro) lo recibe solo en la app. El aviso de
  -- 3 días es solo in-app.
  -- birth_day/birth_month se validan con regex ANTES del cast (en un CASE, para que el
  -- planner no evalúe el cast antes del filtro): un dato sucio no puede tumbar la consulta
  -- que alimenta el loop (incidente jul-ago 2026). Cada grupo va en su BEGIN/EXCEPTION.
  for v_rec in
    select c.company_id,
           coalesce(nullif(lower(btrim(ct->>'name')), ''), 'sin-nombre:' || c.id::text) as ckey,
           min(nullif(btrim(ct->>'name'), ''))                                  as cname,
           d.offset_days,
           d.target_date,
           string_agg(distinct c.name, ', ' order by c.name)                    as marcas,
           (array_agg(c.id order by c.name))[1]                                 as entity_id,
           coalesce(array_agg(distinct c.line_id) filter (where c.line_id is not null),
                    '{}'::uuid[])                                               as line_ids
      from public.metric_clients c
     cross join lateral jsonb_array_elements(
             case when jsonb_typeof(c.contacts) = 'array' then c.contacts else '[]'::jsonb end
           ) as ct
     cross join (values (0, v_today), (3, v_today3)) as d(offset_days, target_date)
     where c.deleted_at is null
       and case when (ct->>'birth_month') ~ '^\d{1,2}$' then (ct->>'birth_month')::int end
             = extract(month from d.target_date)
       and case when (ct->>'birth_day') ~ '^\d{1,2}$' then (ct->>'birth_day')::int end
             = extract(day from d.target_date)
     group by c.company_id, 2, d.offset_days, d.target_date
  loop
    begin
      v_title := case v_rec.offset_days
        when 0 then '🎂 Cumpleaños de contacto hoy'
        else        '📅 Cumpleaños de contacto en 3 días'
      end;
      v_body  := coalesce(v_rec.cname, 'Un contacto') || ' (' || v_rec.marcas || ') cumple años'
                 || case v_rec.offset_days when 0 then ' hoy.' else ' en 3 días.' end;

      for v_recipient in
        select x.user_id,
               exists (
                 select 1 from public.metric_line_members m
                  where m.user_id = x.user_id
                    and m.line_id = any(v_rec.line_ids)
               ) as is_member
          from (
            select r.user_id
              from unnest(v_rec.line_ids) as l(line_id),
                   lateral public.notif_client_recipients(v_rec.company_id, l.line_id) r
            union
            select r.user_id
              from public.notif_client_recipients(v_rec.company_id, null) r
          ) x
      loop
        v_dkey := 'client_contact_birthday:' || v_rec.company_id::text
                  || ':' || v_rec.ckey
                  || ':' || v_rec.target_date::text
                  || ':' || v_recipient.user_id;
        insert into public.notifications
          (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
        values
          (v_rec.company_id, v_recipient.user_id, 'client_contact_birthday',
           v_title, v_body, 'client', v_rec.entity_id::text,
           (v_rec.offset_days = 0 and v_recipient.is_member), false, v_dkey)
        on conflict (dedupe_key) where dedupe_key is not null do nothing;
        get diagnostics v_rows = row_count;
        v_inserted := v_inserted + v_rows;
      end loop;
    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample, 'client_contact_birthday contacto=' || v_rec.ckey || ': ' || sqlerrm);
    end;
  end loop;

  -- ── 3. MDN employee birthdays (solo el día exacto, empleados activos) ────────
  for v_rec in
    select u.user_id, u.company_id, u.first_name, u.last_name, u.birth_date
      from public.users u
     where u.birth_date is not null
       and u.deleted_at is null
       and extract(month from u.birth_date) = v_today_m
       and extract(day   from u.birth_date) = v_today_d
  loop
    begin
      for v_recipient in
        select u2.user_id from public.users u2
         where u2.company_id = v_rec.company_id
           and u2.deleted_at is null
      loop
        v_dkey := 'employee_birthday:' || v_rec.user_id::text || ':' || v_today::text || ':' || v_recipient.user_id::text;
        v_title := '🎂 Cumpleaños de ' || v_rec.first_name || ' ' || v_rec.last_name;
        v_body  := '¡Hoy es el cumpleaños de ' || v_rec.first_name || ' ' || v_rec.last_name || '! 🎉';

        insert into public.notifications
          (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
        values
          (v_rec.company_id::text, v_recipient.user_id::text, 'employee_birthday',
           v_title, v_body, 'employee', v_rec.user_id::text, false, false, v_dkey)
        on conflict (dedupe_key) where dedupe_key is not null do nothing;
        get diagnostics v_rows = row_count;
        v_inserted := v_inserted + v_rows;
      end loop;
    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample, 'employee_birthday user=' || v_rec.user_id || ': ' || sqlerrm);
    end;
  end loop;

  -- ── 4. MDN employee hire anniversaries (solo el día exacto, empleados activos) ──
  for v_rec in
    select u.user_id, u.company_id, u.first_name, u.last_name, u.hire_date
      from public.users u
     where u.hire_date is not null
       and u.deleted_at is null
       and extract(month from u.hire_date) = v_today_m
       and extract(day   from u.hire_date) = v_today_d
       and u.hire_date < v_today   -- evita notificar el día exacto de ingreso (año 0)
  loop
    begin
      for v_recipient in
        select u2.user_id from public.users u2
         where u2.company_id = v_rec.company_id
           and u2.deleted_at is null
      loop
        v_dkey := 'employee_mdn_anniversary:' || v_rec.user_id::text || ':' || v_today::text || ':' || v_recipient.user_id::text;
        v_title := '🎊 Aniversario MDN de ' || v_rec.first_name || ' ' || v_rec.last_name;
        v_body  := v_rec.first_name || ' cumple '
                   || (extract(year from v_today) - extract(year from v_rec.hire_date))::int
                   || ' año(s) en MDN hoy. ¡Felicitaciones!';

        insert into public.notifications
          (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
        values
          (v_rec.company_id::text, v_recipient.user_id::text, 'employee_mdn_anniversary',
           v_title, v_body, 'employee', v_rec.user_id::text, false, false, v_dkey)
        on conflict (dedupe_key) where dedupe_key is not null do nothing;
        get diagnostics v_rows = row_count;
        v_inserted := v_inserted + v_rows;
      end loop;
    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample, 'employee_mdn_anniversary user=' || v_rec.user_id || ': ' || sqlerrm);
    end;
  end loop;

  -- ── Registro de observabilidad ────────────────────────────────────────────
  insert into public.notif_cron_runs (job_name, notifications_inserted, errors_count, error_sample, ok)
  values ('enqueue-date-notifications', v_inserted, v_errors, v_error_sample, v_errors = 0);

end;
$$;
