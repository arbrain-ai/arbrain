<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Verificación

Desde `arbrain/` (no correr `desktop:*` ni `next build` mientras la app o el dev server usan `.next`):

- Types: `npx tsc --noEmit` (también `npm run typecheck`).
- Test: `npm test` (`tsx --test 'tests/**/*.test.ts'`, ~15 s).
- Rust del shell: `cd src-tauri && cargo check --locked`.
- Lint: no hay ESLint ni script `lint` configurado; el typecheck es el filtro.
- Build web: `npm run build` (`next build --webpack`); build de escritorio solo con `desktop:install`.
- `desktop:install` con la app abierta NUNCA la reemplaza al momento: deja la versión pendiente y la app la aplica sola en reposo (2 min sin tocarla y sin turno en curso). Vale igual con `--no-open` (14 nov 2026: antes esa bandera se saltaba el reposo y cortaba la app). Solo `--ahora` explícito reemplaza en caliente; una app abierta anterior al mecanismo no se toca (ciérrala o `--ahora`). Decisión en `scripts/instalar-modo.mjs`, prueba en `tests/desktop/instalar-modo.test.ts`.
- Guardia del Studio (25 oct 2026): con menos de 15 GB libres, o con src-tauri fuera del checkout designado (`$HOME/Developer/artificial-brain/arbrain`), `desktop:*`, `npm run build` y `cargo` abortan (código 75). Las compilaciones pesadas esperan su turno (semáforo) y se congelan si `com.levy.vigia-disco` pausa. Ver `scripts/compilacion-pesada.mjs`.
- Memoria del Studio (28 oct 2026): el semáforo detiene un build si un proceso pasa de 12 GB (código 137, queda en la bitácora). En una copia de agente, `npm run dev` (`scripts/dev-agente.mjs`) toma el mismo semáforo, corre con heap de 4 GB y tope de 8 GB, y se apaga tras 15 min sin uso; para capturas, `npm run dev -- --capturas <comando>` (recibe `ARBRAIN_DEV_URL`). `next dev` crudo en una copia de agente lo niega `next.config.ts`. Buscar con `rg`, nunca `grep -r` sobre el repo.
- Fugas en cada push (29 oct 2026): el gancho `pre-push` corre `empaquetado/generador/fugas-push.mjs` sobre los archivos del push que viajan a la copia del alumno y bloquea solo si el push AGREGA datos privados (dice archivo, línea, regla y cómo se arregla). Instalar en una máquina: `node arbrain/empaquetado/generador/fugas-push.mjs --instalar`. Revisar un rango a mano: `--desde <ref> --hasta <ref>`. Diccionarios en huellas sha256 en `<git común>/arbrain-fugas/`. La corrida completa sigue siendo `generar.mjs` antes de cada versión.

Estado 10 oct 2026: types verde (0 errores); `src-tauri` cargo check verde (9 oct); tests 933/933 (los tests de masterclass validan el contrato del archivo real, no su estado vivo); build web no corrido (pisaría `.next`).
