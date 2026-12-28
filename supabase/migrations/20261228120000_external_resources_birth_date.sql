-- Fecha de cumpleaños de los recursos externos (Empresa → Empleados → Recursos externos).
--
-- 1. Columna `external_resources.birth_date` (opcional). El año puede ser real o no: solo
--    se usa el MM-DD para el calendario del Inicio y el aviso del día.
-- 2. Aviso in-app el día exacto del cumpleaños, a toda la empresa (mismo criterio que el
--    cumpleaños de un empleado). Va en una función y un job de pg_cron PROPIOS, sin tocar
--    enqueue_date_notifications(): esa función ya se regresionó una vez por redefinirla
--    sobre un cuerpo desactualizado (ver 20260901000000_fix_notif_date_cron_hardening.sql).

alter table public.external_resources
  add column if not exists birth_date date;

create or replace function public.enqueue_external_resource_birthday_notifications()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today        date := (now() at time zone 'America/Caracas')::date;
  v_rec          record;
  v_recipient    record;
  v_dkey         text;
  v_inserted     int := 0;
  v_errors       int := 0;
  v_error_sample text;
  v_rows         int;
begin
  for v_rec in
    select r.id, r.company_id, r.full_name
      from public.external_resources r
     where r.birth_date is not null
       and r.deleted_at is null
       and extract(month from r.birth_date) = extract(month from v_today)
       and extract(day   from r.birth_date) = extract(day   from v_today)
  loop
    -- Aislamiento por recurso: un dato inesperado no tumba el resto de los avisos.
    begin
      for v_recipient in
        select u.user_id from public.users u
         where u.company_id = v_rec.company_id
           and u.deleted_at is null
      loop
        v_dkey := 'external_resource_birthday:' || v_rec.id::text || ':' || v_today::text
                  || ':' || v_recipient.user_id::text;
        insert into public.notifications
          (company_id, user_id, type, title, body, entity_type, entity_id, email, read, dedupe_key)
        values
          (v_rec.company_id::text, v_recipient.user_id::text, 'external_resource_birthday',
           '🎂 Cumpleaños de ' || v_rec.full_name,
           '¡Hoy es el cumpleaños de ' || v_rec.full_name || ' (recurso externo)! 🎉',
           'external_resource', v_rec.id::text, false, false, v_dkey)
        on conflict (dedupe_key) where dedupe_key is not null do nothing;
        get diagnostics v_rows = row_count;
        v_inserted := v_inserted + v_rows;
      end loop;
    exception when others then
      v_errors := v_errors + 1;
      v_error_sample := coalesce(v_error_sample,
        'external_resource_birthday resource=' || v_rec.id || ': ' || sqlerrm);
    end;
  end loop;

  insert into public.notif_cron_runs (job_name, notifications_inserted, errors_count, error_sample, ok)
  values ('enqueue-external-resource-birthdays', v_inserted, v_errors, v_error_sample, v_errors = 0);
end;
$$;

revoke all on function public.enqueue_external_resource_birthday_notifications() from public, anon, authenticated;

-- Diario 08:05 Caracas (12:05 UTC), justo después del job de fechas. Idempotente.
select cron.schedule(
  'enqueue-external-resource-birthdays',
  '5 12 * * *',
  $$select public.enqueue_external_resource_birthday_notifications()$$
)
where not exists (
  select 1 from cron.job where jobname = 'enqueue-external-resource-birthdays'
);
