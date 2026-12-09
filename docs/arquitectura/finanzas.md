### 2.15 Finanzas

## Resumen

Módulo de **nivel empresa**: un "libro" libre de ingresos y egresos que replica la hoja de cálculo de Administración (Relación %, Distribución y cuentas bancarias). Administración llena tablas tipo Excel; el Dashboard (lo que ve dirección) se calcula de ellas. No hay facturas ni estados; lo único que bloquea la captura es el cierre manual del mes.
- No confundir con el `finanzas` embebido en `metric_reports.data` (§2.5, captura manual por línea y mes, `src/components/metricas/FinanzasView.jsx`).

## Rutas

- `/finanzas` (Dashboard) · `/finanzas/relacion` · `/finanzas/distribucion` · `/finanzas/cuentas` (pestaña "Ganancia socio <mes>"). Mes activo en `?mes=YYYY-MM`.
- Las rutas del Finanzas anterior (`facturacion`, `clientes`, `distribucion/:partida`, `movimientos`, `divisas`, `caja-bs`, `por-cobrar`) redirigen a `/finanzas` conservando `?mes` (`FinanzasRedirect` en `main.jsx`).
- Sidebar: botón "Finanzas", gate `canR('finanzas')`.

## Archivos

- `src/pages/FinanzasPage.jsx` — carga el mes, autoguardado de filas (`useAutosave`), realtime (canal `finanzas-libro`, `useCoalescedRefetch`).
- `src/components/finanzas/`: `LibroTabla.jsx` (grilla editable), `LibroView.jsx` (una pestaña: tablas + paneles), `DashboardView.jsx`, `CubreSelector.jsx`, `libroApi.js` (datos).
- `src/utils/finanzasLibro.js` — lógica pura: roles/columnas/plantilla, números y fórmulas, pegado, fusión, totales.
- `netlify/functions/bcv-rate.js` (`/api/bcv-rate`) — sin consumidor en la app.

## Datos

- `fin_libro_tablas`: `id, company_id, year, month, vista ('relacion'|'distribucion'|'cuentas'), rol, titulo, orden`. Único `(company_id,year,month,rol)` salvo `rol='libre'`.
- `fin_libro_filas`: `id` (generado en el cliente), `tabla_id` (cascade), `company_id, orden, fecha, descripcion, monto_bs, tasa, monto_usd, formula, cartera_ids uuid[], client_id→metric_clients, nota, pagado boolean (check manual de Clientes), updated_by, updated_at`.
- `fin_libro_meses`: `company_id, year, month, pct_gastos, pct_socios, pct_ganancia` (72/18/10), `closed, closed_at, closed_by` (cierre del mes).
- Tablas `fin_*` del circuito anterior (`fin_months`, `fin_invoices`, `fin_payments`, …): **histórico**, ninguna parte de la app las lee ni escribe (ver `datos.md`).

## Permisos

- `finanzas` (módulo, lectura de las tres tablas), tabs `finanzas.dashboard|relacion|distribucion|cuentas`, escritura `finanzas.libro.manage` (UI y RLS, además de `company_id` propio). Sin ella todo es solo lectura.
- `finanzas.libro.cerrar_mes`: cerrar y reabrir el mes (UI, policies propias de `fin_libro_meses` y trigger). No da permiso para tocar los %.
- `finanzas.clientes.manage` sigue vigente: lo económico de `metric_clients` (`monthly_fee`, `payment_day`, `es_intercambio`) solo se cambia con ella (trigger `metric_clients_guard_economico()`, `ClientModal.jsx`); se edita en Empresa → Clientes.
- Una capability sin fila en `module_permissions` queda ABIERTA: sembrar toda capability nueva con las reglas de `finanzas`.

## Reglas de negocio

### Tablas y roles
- El `rol` da columnas (`COLUMNAS_POR_ROL`) y significado en los totales: `cartera, cobro_bs, cobro_divisa, campana, ganancia, socios, gasto, cuenta_ganancia, libre`.
- Un mes sin libro ofrece "Empezar este mes" (`abrirMes()`): crea `PLANTILLA`, hereda del mes anterior títulos, tablas libres (sin filas) y %.
- Solo las tablas `libre` ("+ Tabla") se renombran o eliminan.
- Cada dato existe una vez: Ganancia y Socios son las mismas tablas en Distribución y en Ganancia socio.
- Cada pestaña pone todas sus tablas y paneles en una sola fila con scroll horizontal (orden en `DISPOSICION` de `LibroView`; las tablas libres al final), con un botón por bloque para saltar a él. Cada tabla tiene ancho fijo, scroll propio y encabezado y total fijos.

### Cierre de mes
- Manual: botón "Cerrar mes" junto al selector de mes (`CierreMes.jsx`), con confirmación; "Reabrir mes" en un mes cerrado. Ambos con `finanzas.libro.cerrar_mes`; se deshabilita mientras hay cambios sin guardar.
- `cambiarCierre()` hace upsert de solo `closed` en `fin_libro_meses`; el trigger `fin_libro_meses_guard` pone `closed_at`/`closed_by`, exige la capability para cambiar `closed` y bloquea los % de un mes cerrado.
- Un mes cerrado es solo lectura para todos (`canEdit` falso en `FinanzasPage`). En BD lo imponen `fin_libro_bloquea_tablas` y `fin_libro_bloquea_filas` (BEFORE insert/update/delete, vía `fin_libro_mes_cerrado()`); vale también por API/MCP. Son `security definer` (ven la tabla padre aunque el que escribe no pueda leerla) y dejan pasar el `set null` de `client_id` al borrar una marca. `service_role` (`auth.uid()` null) no pasa el chequeo de capability, pero sí el bloqueo.
- Cerrar no crea el mes siguiente ni copia nada: el mes siguiente se empieza con "Empezar este mes".

### Solo lo que está en la hoja
- Tablas, columnas (`COLUMNAS_POR_ROL`, `ENCABEZADOS_POR_ROL`) y paneles replican la hoja de Administración; no añadir bloques, columnas ni atajos que ella no tenga. La excepción es "+ Tabla" (tablas libres, con Bs, tasa y nota).
- El bloque "Ganancia" (`cuenta_ganancia`) aparece en las tres pestañas y Ganancia/Socios en dos: son las mismas tablas. En Distribución, Ganancia y Socios muestran solo cliente, $ y saldo.

### Captura (`LibroTabla`)
- Enter/↓ baja (en la última fila crea otra), flechas mueven, Tab avanza; pegar un bloque TSV llena varias filas.
- Números en formato venezolano o con punto decimal (`parseNumero`); fórmulas `+ − × ÷ ()` con "=" (sin `eval`).
- No hay columna de tasa: "=Bs/tasa" en la celda $ guarda `monto_bs`, `tasa` y `monto_usd`, y al enfocarla vuelve a mostrar la fórmula. Un $ escrito a mano limpia Bs y tasa si el $ era calculado.
- Celdas numéricas y de fecha se aplican al salir; texto, en cada tecla.

- En la tabla Clientes (`cartera`) la primera columna es un check manual **Pagó** (`pagado`), como las celdas verdes de la hoja: pinta la fila. No se puede marcar sin monto, y borrar el monto (o ponerlo en 0) la desmarca; esto se valida solo en la UI. El pie tiene dos líneas: `n de total pagados` con la suma y el % de lo pagado, y `Facturado` con el total. Es independiente de "Cubre" y no cambia totales ni Pendiente.

### Cálculos
- **%** de un cobro = parte de la cartera que suman las marcas elegidas en "Cubre" (la fórmula `=D25+D26` de la hoja). **Pendiente** (solo en el Dashboard) = cartera que ningún cobro cubre; un abono parcial cuenta como cubierta.
- **Presupuesto de gastos** = total de cartera × % de gastos.
- Las filas de Ganancia/Socios y del bloque Ganancia se escriben a mano.

## Gotchas

- Autoguardado: solo se envían filas cambiadas (`filasCambiadas`); las filas en blanco nuevas no se guardan; los borrados son explícitos (nunca derivados por diferencia).
- Realtime: `fusionarFilas` conserva lo local sin guardar; una recarga cruzada con una escritura se descarta y se reprograma.
- PostgREST corta en 1000 filas: `libroApi` pagina.
- El trigger `metric_clients_limpia_facturas_intercambio` sigue activo sobre `fin_invoices` (histórico).

## Conexiones con otros módulos

- Empresa → Clientes: el libro no se alimenta de `metric_clients`; la cartera se escribe o se pega.
- Empresa → Suscripciones: **no alimenta Finanzas**; sus cobros se escriben a mano en Gastos.
- Futuro: análisis con el Asistente IA leyendo `fin_libro_*`.
