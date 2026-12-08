-- APLICAR SOLO AL ACTIVAR el flujo de n8n (antes, el equipo se quedaría sin ningún correo).
-- El aviso "Nueva reunión" queda solo en la campanita: el correo es la invitación de Google
-- Calendar. Los recordatorios (enqueue_meeting_reminders) no cambian.

create or replace function public.notify_meeting_attendees()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_ids text[];
  v_id      text;
  v_title   text;
  v_body    text;
  v_clients text;
begin
  if tg_op = 'INSERT' then
    v_new_ids := coalesce(new.attendee_ids, '{}');
  else
    select array_agg(u)
      into v_new_ids
      from unnest(coalesce(new.attendee_ids, '{}')) u
     where not (u = any(coalesce(old.attendee_ids, '{}')));
  end if;

  v_clients := nullif(array_to_string(new.client_names, ', '), '');
  v_title := '📅 Nueva reunión: ' || new.title;
  v_body  := coalesce(v_clients, new.client_name, 'Sin cliente') || ' — '
             || to_char(new.starts_at at time zone 'America/Caracas', 'DD/MM/YYYY FMHH12:MI AM');

  foreach v_id in array coalesce(v_new_ids, '{}')
  loop
    if tg_op = 'INSERT' and v_id = coalesce(new.created_by, '') then
      continue;
    end if;

    insert into public.notifications (
      company_id, user_id, type, title, body,
      entity_type, entity_id, email, read, dedupe_key
    ) values (
      new.company_id,
      v_id,
      'meeting_invite',
      v_title,
      v_body,
      'meeting',
      new.id::text,
      false,
      false,
      'meeting_invite:' || new.id::text || ':' || v_id
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end loop;

  return new;
end;
$$;
