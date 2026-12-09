-- Check "pagó" de la tabla Clientes del libro de Finanzas (las celdas verdes de la hoja).
-- Es una marca manual de la fila; no afecta los totales. La escritura ya la cubren las
-- policies de fin_libro_filas y el bloqueo de mes cerrado.
alter table public.fin_libro_filas
  add column if not exists pagado boolean not null default false;
