-- Autocierre de reportes mensuales: el día 15 es el último día editable completo.
-- NO aplicar a producción sin confirmación del desarrollador.
--
-- Cambios respecto a 20261120120000_reportes_autocierre_dia_15:
--  * El cron corre a las 00:05 de Caracas (04:05 UTC) en vez de las 07:30, y el cierre ocurre el
--    día 16 a esa hora: el reporte se puede editar durante todo el día 15.
--  * Avisos diarios a la jefa del día 10 al 15 (el del 15 dice que cierra esa medianoche).
--  * Corrección de datos: los reportes de noviembre 2026 que el cron cerró la mañana del 15/12/2026
--    (antes de tiempo con la regla nueva) vuelven a quedar abiertos, como si nunca se hubieran
--    cerrado, para que el cron los cierre esta misma noche. Cada uno deja su fila de auditoría en
--    metric_report_unlocks con la copia de `data`.

-- ── 1. Función del cron ─────────────────────────────────────────────────────
create or replace function public.enqueue_metric_report_closures()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_last_day     constant int := 15;               -- último día editable del mes siguiente
  c_close_day    constant int := c_last_day + 1;   -- el cron de las 00:05 de este día cierra
  c_remind_from  constant int := 10;
  v_today        date := (now() at time zone 'America/Caracas')::date;
  v_day          int  := extract(day from v_today)::int;
  v_month_names  text[] := array['enero','febrero','marzo','abril','mayo','junio','julio',
                                  'agosto','septiembre','octubre','noviembre','diciembre'];
  v_year         int;
  v_month        int;
  v_month_label  text;
  v_line         record;
  v_report       record;
  v_recipient    record;
  v_title        text;
  v_body         text;
  v_dkey         text;
  v_entity_id    text;
  v_inserted     int := 0;
  v_errors       int := 0;
  v_error_sample text;
  v_rows         int;
  v_days_left    int;
begin
  -- Fuera de la ventana de avisos (10-15) y cierre (16): no hay nada que hacer.
  if v_day < c_remind_from or v_day > c_close_day then
    return;
  end if;

  -- Periodo que se está por cerrar: el mes calendario anterior a hoy.
  if extract(month from v_today) = 1 then
    v_year  := extract(year from v_today)::int - 1;
    v_month := 12;
  else
    v_year  := extract(year from v_today)::int;
    v_month := extract(month from v_today)::int - 1;
  end if;
  v_month_label := v_month_names[v_month];
  v_days_left   := c_last_day - v_day;

  for v_line in
    select id, company_id, name
      from public.metric_lines
     where coalesce(is_general, false) = false
  loop
    begin
      select id, closed_at
        into v_report
        from public.metric_reports
       where line_id = v_line.id and year = v_year and month = v_month;

      -- Ya cerrado (manual o automático): nada que avisar ni que cerrar.
      if found and v_report.closed_at is not null then
        continue;
      end if;

      v_entity_id := v_line.id::text || ':' || v_year::text || ':' || v_month::text;

      if v_day <= c_last_day then
        -- ── Recordatorio diario a la jefa (días 10 al 15) ────────────────────
        if v_days_left = 0 then
          v_title := '📋 Tu reporte de ' || initcap(v_month_label) || ' cierra esta medianoche';
          v_body  := 'Hoy es el último día para editar el reporte de ' || v_line.name || ' · '
                     || initcap(v_month_label) || ' ' || v_year
                     || '. A medianoche se cierra automáticamente tal como esté.';
        else
          v_title := '📋 Tu reporte de ' || initcap(v_month_label) || ' cierra al terminar el día ' || c_last_day;
          v_body  := 'Faltan ' || v_days_left || ' día(s) para el cierre automático del '
                     || 'reporte de ' || v_line.name || ' · ' || initcap(v_month_label) || ' ' || v_year
                     || '. Si ya está listo, marcalo como listo para cerrarlo ahora.';
        end if;

        for v_recipient in
          select user_id from public.metric_report_close_recipients(v_line.id, v_line.company_id, false)
        loop
          v_dkey := 'report_close_reminder:' || v_line.id::text || ':' || v_year || '-' || v_month
                    || ':' || v_today::text || ':' || v_recipient.user_id;
          insert into public.notifications
            (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
          values
            (v_line.company_id, v_recipient.user_id, 'report_close_reminder',
             v_title, v_body, 'metric_report', v_entity_id, false, false, v_dkey)
          on conflict (dedupe_key) where dedupe_key is not null do nothing;
          get diagnostics v_rows = row_count;
          v_inserted := v_inserted + v_rows;
        end loop;

      else
        -- ── Día 16, 00:05: cierre automático, solo de reportes que existen ───
        if not found then
          continue;
        end if;

        update public.metric_reports
           set closed_at = now(), closed_by = null, closed_auto = true
         where id = v_report.id;

        v_title := '🔒 Reporte cerrado automáticamente';
        v_body  := 'El reporte de ' || v_line.name || ' · ' || initcap(v_month_label) || ' ' || v_year
                   || ' se cerró automáticamente al terminar el día ' || c_last_day
                   || ' y ya no puede editarse. Solo un administrador puede desbloquearlo.';

        for v_recipient in
          select user_id from public.metric_report_close_recipients(v_line.id, v_line.company_id, true)
        loop
          v_dkey := 'report_autoclosed:' || v_line.id::text || ':' || v_year || '-' || v_month
                    || ':' || v_recipient.user_id;
          insert into public.notifications
            (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
          values
            (v_line.company_id, v_recipient.user_id, 'report_autoclosed',
             v_title, v_body, 'metric_report', v_entity_id, false, false, v_dkey)
          on conflict (dedupe_key) where dedupe_key is not null do nothing;
          get diagnostics v_rows = row_count;
          v_inserted := v_inserted + v_rows;
        end loop;
      end if;

    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample, 'line=' || v_line.id || ': ' || sqlerrm);
    end;
  end loop;

  insert into public.notif_cron_runs (job_name, notifications_inserted, errors_count, error_sample, ok)
  values ('enqueue-metric-report-closures', v_inserted, v_errors, v_error_sample, v_errors = 0);
end;
$$;

-- ── 2. Horario: 00:05 Caracas (04:05 UTC) ───────────────────────────────────
select cron.alter_job(job_id := jobid, schedule := '5 4 * * *')
  from cron.job
 where jobname = 'enqueue-metric-report-closures';

-- ── 3. Reabrir los reportes de noviembre 2026 cerrados antes de tiempo ──────
-- Solo los que cerró el cron la mañana del 15/12/2026. Se registra cada uno en la auditoría de
-- desbloqueos y se devuelve a estado abierto normal (sin reopened_at: lo derivado no queda
-- congelado). El trigger de inmutabilidad exige la RPC de admin con sesión de usuario, que una
-- migración no tiene; por eso se desactiva solo durante este UPDATE, dentro de la transacción.
insert into public.metric_report_unlocks
  (report_id, company_id, line_id, year, month, unlocked_by, reason,
   prev_closed_at, prev_closed_by, prev_closed_auto, data_snapshot)
select r.id, r.company_id, r.line_id, r.year, r.month,
       'c4c5f406-dafc-4a0b-b0f7-860306953ca1', -- Ovidio Pirela (admin)
       'Cierre automático anticipado: la regla pasó a cerrar al terminar el día 15 (migración 20261215120000)',
       r.closed_at, r.closed_by, r.closed_auto, r.data
  from public.metric_reports r
 where r.year = 2026 and r.month = 11
   and r.closed_auto = true
   and r.closed_at >= '2026-12-15 11:00:00+00' and r.closed_at < '2026-12-15 12:00:00+00';

alter table public.metric_reports disable trigger metric_reports_prevent_closed_edit;

update public.metric_reports
   set closed_at   = null,
       closed_by   = null,
       closed_auto = false,
       reopened_at = null,
       reopened_by = null,
       updated_at  = now()
 where year = 2026 and month = 11
   and closed_auto = true
   and closed_at >= '2026-12-15 11:00:00+00' and closed_at < '2026-12-15 12:00:00+00';

alter table public.metric_reports enable trigger metric_reports_prevent_closed_edit;

-- ── 4. Avisar hoy ───────────────────────────────────────────────────────────
-- Una corrida inmediata manda a las jefas el aviso del día («cierra esta medianoche»). Es lo mismo
-- que hace el cron cada día: fuera de los días 10-16 no hace nada y los avisos no se duplican.
select public.enqueue_metric_report_closures();
