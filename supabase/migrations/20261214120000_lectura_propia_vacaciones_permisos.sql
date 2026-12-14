-- "Mi perfil" (/mi-perfil): cada persona debe poder leer SUS PROPIAS vacaciones y permisos RRHH.
-- Hasta hoy el SELECT exigía `empresa.vacaciones.manage` / `empresa.permisos` (RRHH y nivel alto),
-- así que un empleado de nivel 1-2 recibía [] aun para sus propias filas.
--
-- Las políticas PERMISSIVE se suman (OR) a las existentes: RRHH no pierde nada y nadie ve filas
-- ajenas. No se toca la escritura. Ver migración 20260828170000 (restricción original).

create policy "vacations_read_own"
  on public.vacations for select
  to authenticated
  using (user_id = auth.uid());

create policy "employee_permissions_read_own"
  on public.employee_permissions for select
  to authenticated
  using (user_id = auth.uid());
