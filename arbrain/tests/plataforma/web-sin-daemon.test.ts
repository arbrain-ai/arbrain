/**
 * La web no arrastra al daemon (6 dic 2026). `next build` revisa los tipos de TODO lo que entra por `tsconfig.json` de arbrain/
 * (src y tests). En el Studio, el checkout del deploy web (~/Servers/arbrain-web) no instala server/node_modules: si algún
 * archivo de ese programa llega (aunque sea por una prueba) a un módulo del daemon que importa paquetes que solo tiene el server,
 * el build falla y la web se queda en la versión vieja sin que nadie lo note. Pasó del 3 al 6 dic: tests/cabina/mapa-juego.test.ts
 * importaba server/src/cabina/tools.ts y Daniel no veía los bloques del mapa v22 («No hay un bloque perillas en esta versión»).
 * Aquí la máquina de los agentes SÍ tiene server/node_modules, así que el typecheck local pasa: esta prueba mira el grafo, no los tipos.
 */
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const raiz = path.resolve(import.meta.dirname, '../..')
const paquetes = (archivo: string) => { const p = JSON.parse(readFileSync(path.join(raiz, archivo), 'utf8')); return new Set([...Object.keys(p.dependencies ?? {}), ...Object.keys(p.devDependencies ?? {})]) }

test('ningún archivo del chequeo de tipos de la web importa paquetes que solo instala el server', () => {
  const web = paquetes('package.json')
  const soloServer = [...paquetes('server/package.json')].filter(p => !web.has(p) && !p.startsWith('@types/'))
  assert.ok(soloServer.includes('better-sqlite3'), 'la lista de paquetes del server cambió: revisar esta prueba')
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(raiz, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)) } })!
  // Solo el grafo de imports (resolución de módulos), sin revisar tipos: rápido.
  const programa = ts.createProgram({ rootNames: cfg.fileNames, options: { ...cfg.options, noEmit: true, types: [] } })
  const malos: string[] = []
  for (const sf of programa.getSourceFiles()) {
    const rel = path.relative(raiz, sf.fileName)
    if (rel.startsWith('..') || rel.includes('node_modules')) continue
    for (const { fileName: spec } of ts.preProcessFile(sf.text, true, true).importedFiles) {
      const paquete = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
      if (soloServer.includes(paquete)) malos.push(`${rel} importa «${spec}»`)
    }
  }
  assert.deepEqual(malos, [], 'Estos archivos entran al chequeo de tipos de la web (`next build`) y arrastran código del daemon.\n'
    + 'Corta el import desde la web/prueba que los alcanza (ruta en variable en un import() de prueba, o excluye la prueba en tsconfig.json).\n'
    + 'Para ver la cadena: npx tsc --noEmit --explainFiles | grep -A5 <archivo>')
})
