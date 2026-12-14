---
description: Sube el trabajo actual: rama, PR y merge cuando el CI esté verde. Es lo que significa "ok pushea".
argument-hint: [nota opcional para el PR]
---

Juan autorizó este flujo para no entrar a GitHub a aprobar PRs. Aplica **a todo PR que abras**, no
solo cuando diga "ok pushea": los pasos 2 y 4 (OK de permisos/RLS y merge con CI verde) valen
también para `/feature`, `/cambios` y `/tareas-mappi`. Cuando diga "ok pushea", "pushea" o
"súbelo", ejecuta además todo desde el paso 1 con el trabajo pendiente. $ARGUMENTS

## 1. Antes de subir
- `git status` y rama actual. Si estás en `main`, crea una rama `feat/…`, `fix/…`, `chore/…` o
  `docs/…` según el cambio. Nunca hagas push a `main`.
- Revisa la definición de "Terminado" de `CLAUDE.md` (tests, build si tocó UI, doc del módulo,
  changelog). Si falta algo, dilo y detente.
- **Migraciones SQL:** el merge NO las aplica a producción. Avisa a Juan que quedan pendientes y
  no las apliques sin su confirmación explícita.

## 2. Permisos y RLS: pide el OK primero
Si el diff toca `src/lib/permissions.js`, `src/config/modules.js`, `docs/arquitectura/permisos.md`,
`netlify/functions/_lib/{auth,requireAdmin,requireCapability,requireUser}.js` o una migración con
políticas RLS (`create/alter/drop policy`, `user_can`, `module_permissions`, `security definer`):
- Explícale a Juan qué cambia en quién puede ver o hacer qué, y pide su OK en el chat.
- Solo con su OK, agrega la etiqueta `permisos-aprobados` al PR. El check `guard-permisos` falla
  sin ella. Nunca la pongas por tu cuenta.

## 3. Subir y abrir el PR
- Commit(s) en Conventional Commits en español y `git push -u origin <rama>`.
- `gh pr create` con título corto en español y cuerpo con "Qué cambia", pruebas corridas y la
  lista de la plantilla del repo.

## 4. Unir cuando el CI esté verde
- Primero: `gh pr merge <n> --auto --squash --delete-branch`.
- Si el repo aún no permite auto-merge (error), espera con `gh pr checks <n> --watch --fail-fast`
  y, solo si todos quedaron verdes, `gh pr merge <n> --squash --delete-branch`.
- Si un check falla: lee `gh run view --log-failed`, corrige en la misma rama y vuelve a subir.
  Nunca desactives checks, uses `--admin` ni hagas force push. Si no lo resuelves, detente y dile
  a Juan.

## 5. Cerrar
- `git switch main && git pull`. Reporta: URL del PR, estado final del merge y lo que quede manual
  (migración por aplicar, secretos, etc.).
