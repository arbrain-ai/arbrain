import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

// Pruebas que importan rutas de la web (Next) de verdad: necesitan `arbrain/node_modules` instalado. En la copia del
// alumno, con solo `server/` instalado (`npm ci` del daemon), se excluyen en vez de fallar al cargar `next/server`.
const WEB_INSTALADA = existsSync(fileURLToPath(new URL('../node_modules/next/package.json', import.meta.url)))
const PRUEBAS_CON_WEB = ['tests/chat-routes.test.ts']
// Vite resuelve alias con barras normales: en Windows fileURLToPath da barras invertidas y el alias no coincide.
const rutaVite = (url: URL) => fileURLToPath(url).replace(/\\/g, '/')

export default defineConfig({
  test: {
    // La copia del alumno trae `arbrain/EDICION` = cliente (carril O): sin esto, sus pruebas correrían como cliente y
    // las que describen la instalación original fallarían. Las pruebas fijan su edición; la variable del que corre manda.
    // Idioma (13 nov 2026): las pruebas describen los textos en español aunque la máquina tenga English en Ajustes.
    // La política de autonomía real de quien corre las pruebas no entra (sin archivo, rige el preset de la edición) y una
    // tarjeta de prueba nunca llega al daemon real por su `.env` (ARBRAIN_TOQUE_SIN_ENV).
    // Tampoco su configuración viva: cada turno del chat lee el registro de subagentes (23 dic 2026) y el real cambia solo.
    env: { ARBRAIN_CONFIG_DIR: join(tmpdir(), 'arbrain-pruebas-sin-config'), ARBRAIN_EDICION: process.env.ARBRAIN_EDICION || 'original', ARBRAIN_IDIOMA: process.env.ARBRAIN_IDIOMA || 'es', ARBRAIN_POLITICA_AUTONOMIA: join(tmpdir(), 'arbrain-pruebas-sin-politica', 'politica.json'), ARBRAIN_HECHO_SOLO_DIR: join(tmpdir(), 'arbrain-pruebas-hecho-solo'), ARBRAIN_TOQUE_SIN_ENV: '1' },
    exclude: [...configDefaults.exclude, ...(WEB_INSTALADA ? [] : PRUEBAS_CON_WEB)],
  },
  // PostCSS en línea (vacío): sin esto Vite busca `arbrain/postcss.config.js` y exige las dependencias de la web
  // (`@tailwindcss/postcss`) aunque el daemon no tenga CSS; en la copia del alumno, con solo `server/` instalado, fallaba.
  css: { postcss: {} },
  // Algunas pruebas ejercitan rutas de arbrain (Next) desde aquí: resuelven su alias `@/` y el marcador
  // `server-only`, que en Node no existe.
  resolve: {
    alias: {
      '@/': rutaVite(new URL('../src/', import.meta.url)),
      'server-only': rutaVite(new URL('./tests/stubs/server-only.ts', import.meta.url)),
    },
  },
})
