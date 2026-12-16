import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const raiz = path.resolve(import.meta.dirname, '../..')
const leer = (rel: string) => readFileSync(path.join(raiz, rel), 'utf8')

test('el desinstalador de Windows borra lo que la app escribe dentro de su carpeta de instalación', () => {
  const conf = JSON.parse(leer('src-tauri/tauri.conf.json'))
  assert.equal(conf.productName, 'Arbrain')
  assert.equal(conf.bundle.windows.nsis.installerHooks, './windows/desinstalar.nsh')
  const nsh = leer('src-tauri/windows/desinstalar.nsh')
  const bloque = nsh.match(/!macro NSIS_HOOK_PREUNINSTALL([\s\S]*?)!macroend/)
  assert.ok(bloque, 'falta la macro NSIS_HOOK_PREUNINSTALL')
  const borra = [...bloque[1].matchAll(/^\s*RMDir \/r "\$INSTDIR\\([^"]+)"/gm)].map(m => m[1])
  assert.deepEqual(borra.sort(), ['manos-windows', 'next\\standalone\\.next\\cache', 'next\\standalone\\.next\\server\\route-cache'].sort())
  const adaptador = leer('server/src/manos/adaptadores/windows.ts')
  assert.match(adaptador, /process\.env\.LOCALAPPDATA.*'Arbrain', 'manos-windows'\)/, 'la caché del ayudante ya no vive en %LOCALAPPDATA%\\Arbrain\\manos-windows: actualiza desinstalar.nsh')
})
