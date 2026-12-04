-- Reuniones → invitación de Google Calendar vía n8n.
--
-- gcal_emails:   correos externos confirmados (personas del cliente y correos sueltos).
-- gcal_event_id: lo escribe n8n; la app no lo toca.
-- gcal_sync:     las reuniones existentes quedan en false (nunca se envían); las nuevas nacen en true.
--
-- La URL y el secreto del webhook se leen del vault (repo público), con los nombres
-- 'n8n_meetings_webhook_url' y 'n8n_meetings_webhook_secret'. Sin URL, el trigger no hace nada.

alter table public.meetings
  add column if not exists gcal_emails text[] not null default '{}',
  add column if not exists gcal_event_id text,
  add column if not exists gcal_sync boolean not null default false;

alter table public.meetings alter column gcal_sync set default true;

create or replace function public.notify_meetings_gcal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row       public.meetings;
  v_url       text;
  v_secret    text;
  v_attendees jsonb;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  if not v_row.gcal_sync then
    return null;
  end if;

  -- Marcar realizada, la minuta y el gcal_event_id que escribe n8n no se avisan.
  -- Pasar gcal_sync de false a true sí avisa: sirve para reenviar reuniones pendientes.
  if tg_op = 'UPDATE'
     and new.gcal_sync is not distinct from old.gcal_sync
     and row(new.title, new.starts_at, new.ends_at, new.modality, new.location,
             new.meeting_url, new.notes, new.attendee_ids, new.gcal_emails, new.client_names)
         is not distinct from
         row(old.title, old.starts_at, old.ends_at, old.modality, old.location,
             old.meeting_url, old.notes, old.attendee_ids, old.gcal_emails, old.client_names)
     and (new.status = 'cancelada') is not distinct from (old.status = 'cancelada')
  then
    return null;
  end if;

  begin
    select decrypted_secret into v_url
      from vault.decrypted_secrets where name = 'n8n_meetings_webhook_url' limit 1;
    if v_url is null then
      return null;
    end if;

    select decrypted_secret into v_secret
      from vault.decrypted_secrets where name = 'n8n_meetings_webhook_secret' limit 1;

    select coalesce(
             jsonb_agg(jsonb_build_object(
               'user_id', u.user_id,
               'name', trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')),
               'email', u.email
             )),
             '[]'::jsonb
           )
      into v_attendees
      from public.users u
     where u.user_id::text = any(coalesce(v_row.attendee_ids, '{}'))
       and u.deleted_at is null
       and u.email is not null;

    perform net.http_post(
      url     := v_url,
      body    := jsonb_build_object(
                   'type', tg_op,
                   'table', 'meetings',
                   'record', case when tg_op = 'DELETE' then null else to_jsonb(new) end,
                   'old_record', case when tg_op = 'INSERT' then null else to_jsonb(old) end,
                   'mdn_attendees', v_attendees
                 ),
      headers := jsonb_build_object(
                   'Content-Type', 'application/json',
                   'X-MAPPI-Secret', coalesce(v_secret, '')
                 )
    );
  exception when others then
    -- el aviso a n8n nunca debe abortar el guardado de la reunión
    raise warning 'notify_meetings_gcal failed: %', sqlerrm;
  end;

  return null;
end;
$$;

drop trigger if exists trigger_notify_meetings_gcal on public.meetings;
create trigger trigger_notify_meetings_gcal
  after insert or update or delete on public.meetings
  for each row execute function public.notify_meetings_gcal();
