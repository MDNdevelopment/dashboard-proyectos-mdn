-- Suscripciones: tipo de servicio «loyalty» para separar las suscripciones Loyalty (las que
-- la agencia paga por marca: Cow, Fein Kaffee, Smashack, Superfina…) del total MDN que se
-- reparte en partes iguales entre los teams operativos.
alter table public.company_subscriptions
  drop constraint company_subscriptions_service_type_check;

alter table public.company_subscriptions
  add constraint company_subscriptions_service_type_check
  check (service_type in ('ia', 'imagen', 'video', 'diseno', 'almacenamiento', 'loyalty', 'otro'));

-- Backfill: las Loyalty ya cargadas se reconocen por el prefijo del nombre.
update public.company_subscriptions set service_type = 'loyalty'
 where name ~* '^loyalty\s';
