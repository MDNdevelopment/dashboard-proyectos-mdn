### 2.15 Finanzas

## Resumen

Módulo de **nivel empresa**: un "libro" libre de ingresos y egresos que replica la hoja de cálculo de Administración (Relación %, Distribución y cuentas bancarias). Administración llena tablas tipo Excel; el Dashboard (lo que ve dirección) se calcula de ellas. No hay facturas, estados, cierre de mes ni reglas que bloqueen la captura.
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
- `fin_libro_filas`: `id` (generado en el cliente), `tabla_id` (cascade), `company_id, orden, fecha, descripcion, monto_bs, tasa, monto_usd, formula, cartera_ids uuid[], client_id→metric_clients, nota, updated_by, updated_at`.
- `fin_libro_meses`: `company_id, year, month, pct_gastos, pct_socios, pct_ganancia` (72/18/10).
- Tablas `fin_*` del circuito anterior (`fin_months`, `fin_invoices`, `fin_payments`, …): **histórico**, ninguna parte de la app las lee ni escribe (ver `datos.md`).

## Permisos

- `finanzas` (módulo, lectura de las tres tablas), tabs `finanzas.dashboard|relacion|distribucion|cuentas`, escritura `finanzas.libro.manage` (UI y RLS, además de `company_id` propio). Sin ella todo es solo lectura.
- `finanzas.clientes.manage` sigue vigente: lo económico de `metric_clients` (`monthly_fee`, `payment_day`, `es_intercambio`) solo se cambia con ella (trigger `metric_clients_guard_economico()`, `ClientModal.jsx`); se edita en Empresa → Clientes.
- Una capability sin fila en `module_permissions` queda ABIERTA: sembrar toda capability nueva con las reglas de `finanzas`.

## Reglas de negocio

### Tablas y roles
- El `rol` da columnas (`COLUMNAS_POR_ROL`) y significado en los totales: `cartera, cobro_bs, cobro_divisa, campana, ingreso_extra, ganancia, socios, gasto, cuenta_ganancia, cuenta_socios, libre`.
- Un mes sin libro ofrece "Empezar este mes" (`abrirMes()`): crea `PLANTILLA`, hereda del mes anterior títulos, tablas libres (sin filas) y %.
- Solo las tablas `libre` ("+ Tabla") se renombran o eliminan.
- Cada dato existe una vez: Ganancia y Socios son las mismas tablas en Distribución y en Ganancia socio.
- Cada pestaña pone todas sus tablas y paneles en una sola fila con scroll horizontal (orden en `DISPOSICION` de `LibroView`; las tablas libres al final), con un botón por bloque para saltar a él. Cada tabla tiene ancho fijo, scroll propio y encabezado y total fijos.

### Captura (`LibroTabla`)
- Enter/↓ baja (en la última fila crea otra), flechas mueven, Tab avanza; pegar un bloque TSV llena varias filas.
- Números en formato venezolano o con punto decimal (`parseNumero`); fórmulas `+ − × ÷ ()` con "=" (sin `eval`).
- Con Bs y tasa el $ se calcula y se **guarda**; "=Bs/tasa" en la celda $ rellena ambas; un $ escrito a mano limpia Bs y tasa si el $ era calculado. La tasa es libre (paralela); al escribir Bs en una fila sin tasa se toma la última de la tabla.
- Celdas numéricas y de fecha se aplican al salir; texto, en cada tecla.

### Cálculos
- **%** de un cobro = parte de la cartera que suman las marcas elegidas en "Cubre" (un cobro puede agrupar varias). **Pendiente** = filas de cartera que ningún cobro cubre (un abono parcial cuenta como cubierta).
- **Presupuesto de gastos** = total de cartera × % de gastos (no sobre lo cobrado).
- Los 10%/18% de cada cobro se muestran como referencia; las filas de Ganancia/Socios se escriben a mano, igual que los pases a las cuentas.
- "Traer de Empresa → Clientes": `monthly_fee` de las marcas con `clientInMonth`, sin intercambio. "Movimiento de cartera" compara `clientInMonth` con el mes anterior.
- "Traer saldo del mes anterior": agrega `SALDO ANTERIOR` con la suma de esa cuenta.

## Gotchas

- Autoguardado: solo se envían filas cambiadas (`filasCambiadas`); las filas en blanco nuevas no se guardan; los borrados son explícitos (nunca derivados por diferencia).
- Realtime: `fusionarFilas` conserva lo local sin guardar; una recarga cruzada con una escritura se descarta y se reprograma.
- PostgREST corta en 1000 filas: `libroApi` pagina.
- El trigger `metric_clients_limpia_facturas_intercambio` sigue activo sobre `fin_invoices` (histórico).

## Conexiones con otros módulos

- Empresa → Clientes (`metric_clients`): fuente de la cartera y del movimiento de cartera.
- Reportes/Métricas/Tareas/Ads/Chequeo: comparten `clientInMonth()`.
- Empresa → Suscripciones: **no alimenta Finanzas**; sus cobros se escriben a mano en Gastos.
- Futuro: análisis con el Asistente IA leyendo `fin_libro_*`.
