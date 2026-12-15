# Mi perfil

## Resumen
Página personal (`/mi-perfil`) visible para cualquier persona con sesión: sus deberes según el cargo, su línea y marcas, sus vacaciones y permisos RRHH del año, sus datos, y cambio de foto y de contraseña. Todo se deriva de tablas existentes; no hay captura manual propia.

## Rutas y archivos
- **Ruta:** `/mi-perfil` bajo `ProtectedRoute` + `AppLayout`, **sin** `RequireModule`. Acceso desde el menú del usuario (tres puntos del Sidebar, `Sidebar.jsx`), opción "Mi perfil". La foto de perfil se cambia solo desde esta página; el menú del Sidebar no tiene esa opción.
- **Página:** `src/pages/MiPerfilPage.jsx` (query propia del perfil con columnas explícitas; `AuthContext` no trae teléfono, fechas ni funciones del cargo).
- **Diseño:** una vista simple de dos columnas (`PerfilPagina.jsx`). Izquierda (fija al hacer scroll): foto con aro del color de la línea, nombre, cargo, departamento, línea, datos de contacto (correo, teléfono, cumpleaños e ingreso; solo lectura) y los botones de cuenta. Derecha: un panel con dos pestañas: **Mi trabajo** (deberes, marcas por rol con logo o iniciales, equipo con la jefa primero) y **Vacaciones y permisos** (próxima vacación + lista del año, y permisos del año).
- **Piezas comunes (`src/components/perfil/`):** `FotoPerfil` · `CuentaAcciones` (cambiar foto con `AvatarUpload` oculto + diálogo de contraseña con `CambiarClaveForm`; no se renderiza en "Ver como") · `EstadoVacacion` · `constantesPerfil.js`.
- **Lógica pura:** `src/utils/miPerfil.js` (`clientsByRole`, `distinctClientCount`, `tenureLabel`, `permissionTotalsByType`, `permissionsInYear`, `validatePasswordChange`, `nextVacation`, `shortDate`, `vacationsInYear`, `availableYears`). `src/lib/passwordRules.js` (`MIN_PASSWORD_LENGTH`, compartido con `ResetPasswordPage`).
- **Reutiliza:** `fetchVacationsForUser` (`src/lib/vacations.js`, todas las vacaciones de la persona, sin cortar por año), `fetchPermissionsForEmployee`, `loadLines`/`loadClients` (`metricsApi`), `resolveVacationStatus`/`vacationDays`, `PERMISSION_TYPES`, `AvatarUpload`, `StatusPill`.

## Datos
- `users` (+ `positions.position_description/position_functions`, `departments`) · `metric_line_members`/`metric_lines` · `metric_clients` (`social_manager_id`, `designer_id`, `audiovisual_ids`, `apoyo_ids`) · `vacations` · `employee_permissions`.

## Permisos
- Todos ven **su propio** perfil. RLS de lectura propia: `vacations_read_own` y `employee_permissions_read_own` (`user_id = auth.uid()`), que se suman a las políticas de RRHH sin reemplazarlas.
- Modo "Ver como": muestra el perfil suplantado y oculta foto y contraseña (actuarían sobre la cuenta real).

## Reglas de negocio
- Cargo: descripción y funciones del cargo; vacío → "Tu cargo aún no tiene funciones cargadas".
- Marcas: solo activas, agrupadas por rol (Social manager, Diseño, Audiovisual, Apoyo); una marca puede salir en varios roles.
- Pestaña «Vacaciones y permisos»: selector de año con flechas (‹ 2026 ›) y atajo «Volver a {año actual}». Vacaciones y permisos se cargan completos una vez y se filtran por año en pantalla (`vacationsInYear`, `permissionsInYear`). Años disponibles (`availableYears`): del más antiguo con datos hasta el más lejano con datos, siempre incluyendo el año actual y el siguiente, para poder ver vacaciones ya asignadas para el año que viene y el historial de permisos de años pasados. Abre en el año actual.
- Vacaciones: lista del año elegido (las que cruzan fin de año aparecen en ambos años; sin cálculo de días que corresponden); sin ninguna → "Aún no tienes vacaciones asignadas en {año}". Estados vía `resolveVacationStatus`. En el año actual, el aviso «Tus próximas vacaciones empiezan en N días (fecha)» busca la próxima en todos los años y, si cae en otro año, ofrece «Ver {año}».
- Permisos: lista del año elegido; sin ninguno → "No tienes permisos, ausencias ni reposos registrados en {año}".
- Datos personales de solo lectura (los corrige RRHH en Empresa → Empleados).
- Cambio de clave (diálogo "Cambiar contraseña"): verifica la actual con `signInWithPassword` y luego `updateUser({ password })`; largo mínimo `MIN_PASSWORD_LENGTH`.

## Gotchas
- Fechas como strings `yyyy-MM-dd`; nunca `new Date(string)` (UTC−4).
- `users` tiene `monthly_salary`: el select del perfil nunca usa `*`.
