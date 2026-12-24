// El manual interactivo del cerebro del alumno (23 dic 2026, Daniel: «quiero que su Levy sea proactivo y les haga preguntas
// cuando ellos le pregunten que analice cómo funciona… el propio Levy los guía exactamente de lo que deberían aprender»).
// Vigila que viaje el V6 aprobado, cerrado y completo, que sus tres puertas abran el mismo archivo, que sus rutas existan en
// la copia y que la guía del tutor diga lo que el manual enseña, en los dos idiomas.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { tipoDocumento } from '../../src/features/cabina/documento/ruta'
import { parsearGuion } from '../../src/features/primer-arranque/lib/tour'
import { GUION_INCORPORADO } from '../../src/features/primer-arranque/textos/tour-guion'

const repo = (r: string) => new URL(`../../${r}`, import.meta.url)
const leer = (r: string) => readFileSync(repo(r), 'utf8').replace(/\r\n/g, '\n')
const COPIA = existsSync(repo('EDICION'))
/** Las constantes de la app, leídas del archivo: importarlo arrastra las vistas del panel con sus estilos. */
const puerta = leer('src/features/cabina/panel/manual-cerebro.ts')
const constante = (n: string) => new RegExp(`export const ${n} = '([^']+)'`).exec(puerta)?.[1] ?? ''
const RUTA_MANUAL_CEREBRO = constante('RUTA_MANUAL_CEREBRO'), TITULO_MANUAL_CEREBRO = constante('TITULO_MANUAL_CEREBRO')
const MANUALES = COPIA ? 'cerebro/manuales' : 'empaquetado/plantillas/cerebro/manuales'
const html = leer(`${MANUALES}/anatomia.html`)
const guia = leer(`${MANUALES}/anatomia.md`)
/** Sin las imágenes y letras incrustadas, para leer su texto. */
const texto = html.replace(/data:[a-z/+0-9-]+;base64,[A-Za-z0-9+/=]+/g, 'DATOS')

test('es el V6 aprobado, byte por byte, y se cierra solo: sin red, sin enlaces y sin nada del autor', () => {
  assert.equal(createHash('sha256').update(html).digest('hex'), '3afcb00a8d6a59b614c5ab5b4dc2202c8750e3a528a21ffcc7f8eb2463db966f', 'si llega una edición nueva, cambia aquí su huella')
  assert.match(texto, new RegExp(`<title>${TITULO_MANUAL_CEREBRO}</title>`))
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(texto)?.[1] ?? ''
  for (const d of ["default-src 'none'", "connect-src 'none'", 'font-src data:', 'img-src data:']) assert.ok(csp.includes(d), d)
  assert.doesNotMatch(texto, /https?:\/\//)
  assert.doesNotMatch(texto, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/)
  assert.doesNotMatch(texto, /Daniel|Studio|\/Users\/|\/tmp\/|SaaS Factory|Morelia/i)
})

test('trae el capítulo de contexto: cuatro modelos, diez principios y su simulación honesta', () => {
  for (const m of ['Persona · ', 'Sistema · ', 'Realidad · ', 'Filosofía · ']) assert.ok(texto.includes(m), m)
  assert.equal([...texto.matchAll(/<summary>(\d\d) · [^<]+<\/summary>/g)].length, 10)
  assert.match(texto, /Falta verificar la agenda/)
  assert.match(texto, /Simulación\. No se reservó nada\./)
})

test('las tres puertas y Levy abren el mismo archivo, y el panel lo sabe pintar', () => {
  assert.equal(RUTA_MANUAL_CEREBRO, 'arbrain/cerebro/manuales/anatomia.html')
  assert.equal(tipoDocumento(RUTA_MANUAL_CEREBRO), 'html')
  assert.ok(guia.includes(`\`ruta: "${RUTA_MANUAL_CEREBRO}"\``), 'la guía de Levy usa la misma ruta')
  assert.ok(guia.includes(`\`titulo: "${TITULO_MANUAL_CEREBRO}"\``))
  // El recorrido: capítulo nuevo, así que a quien ya usaba Arbrain le llega una vez como «Novedades».
  const g = parsearGuion(GUION_INCORPORADO), cap = g.capitulos.find(c => c.id === 'anatomia')
  assert.equal(cap?.mostrar, 'manual')
  assert.ok(!g.conocidos.includes('anatomia'))
  assert.match(cap!.texto, /analiza cómo funciona mi cerebro artificial/)
  assert.match(leer('src/features/primer-arranque/lib/tour-mostrar.ts'), /que === 'manual'\) abrirManualCerebro\(\)/)
  // Nacida en una conversación nueva, la novedad llega a ella con su destino y ahí abre su panel (no tendría «Muéstramelo»).
  const recorrido = leer('src/features/primer-arranque/components/BarraTour.tsx')
  assert.match(recorrido, /window\.location\.replace\(`\/chat\?session=[^`]*`&mostrar=\$\{encodeURIComponent\(destino\)\}`/)
  assert.match(recorrido, /q\.get\('mostrar'\)[\s\S]{0,300}q\.delete\('mostrar'\)[\s\S]{0,400}trasPrimerContacto\(\)\.then\(\(\) => \{ mostrarDestino\(destino\) \}\)/)
  // El libro del pie de la barra: Ayuda para el alumno; la biblioteca del autor sigue sin viajar.
  const barra = leer('src/shared/components/AccionesBarra.tsx')
  assert.match(barra, /\{esEdicionCliente\(\) \? <button[\s\S]{0,400}data-ayuda-cerebro/)
  assert.match(barra, /abrirManualCerebro\(\)/)
  assert.match(barra, /@\[6rem\]:block" data-nombre-perfil/, 'con el libro, su nombre y «Ajustes» siguen a la vista en el ancho de fábrica')
  // Ajustes › Ayuda solo en su edición; «Que Levy me lo enseñe» deja el mensaje escrito y no lo envía.
  const secciones = leer('src/features/configuracion/secciones.ts')
  assert.match(secciones, /secciones: \['ayuda', 'modelo', 'panel', 'atajos', 'mejoras'\]/)
  assert.doesNotMatch(/GRUPOS_ORIGINAL[\s\S]*?\n\]/.exec(secciones)![0], /'ayuda'/)
  const ayuda = leer('src/features/configuracion/components/SeccionAyuda.tsx')
  assert.match(ayuda, /dejarEnElChat\(tr\('Analiza cómo funciona mi cerebro artificial'\)/)
  assert.doesNotMatch(ayuda, /fetch\(|api\/chat/)
})

test('su árbol de rutas dice la verdad: cada archivo viaja en la copia o nace al sembrarla', { skip: !COPIA && 'se comprueba dentro de la copia del alumno' }, () => {
  const rutas = JSON.parse(/const rutas=(\[.*?\]);/.exec(texto)![1]) as string[]
  assert.equal(rutas.length, 35)
  assert.deepEqual(rutas.filter(r => !existsSync(repo(`../${r}`)) && !existsSync(repo(`cerebro/semilla/${r}`))), [])
})

test('la guía del tutor: decisión real, ciclo completo, saltar, evidencia, permisos y nada guardado sin su sí', () => {
  // Los diez principios y los cuatro modelos, con los nombres del manual.
  const nombres = [...texto.matchAll(/<summary>\d\d · ([^<]+)<\/summary>/g)].map(m => m[1])
  nombres.forEach((n, i) => assert.ok(guia.includes(`| ${i + 1} · ${n} |`), n))
  for (const m of ['Persona', 'Sistema', 'Realidad', 'Filosofía']) assert.ok(guia.includes(`| **${m}** |`), m)
  for (const v of ['1 · Objetivo', '2 · Observación y fuente', '3 · Diferencia', '4 · Decisión con permiso', '5 · Efecto', '6 · Corrección']) assert.ok(guia.includes(`| ${v} |`), v)
  for (const r of [/¿Qué decisión tuya te gustaría que yo pudiera preparar o tomar por ti\?/, /\*\*una sola\*\*\s+pregunta/, /Saltar es una respuesta/, /Con dos seguidas dejas de preguntar/, /\*\*una\*\* condición/,
    /no da permisos, no enciende rutinas, no conecta cuentas y no crea tareas/, /Solo con su sí/, /Ni porcentajes/, /son inventados/, /Manda su forma de aprender/]) assert.match(guia, r)
})

test('la guía dice lo que de verdad pasa con lo que contesta (23 dic 2026)', () => {
  // La 0.2.35 prometía «no guarda respuestas»; quedan en el historial y en .claude/daily. Lo que sí cumple el programa: la
  // tarjeta (server/src/cliente/leccion.ts, política) y que la noche no las lee (memoria-noche.ts).
  const corrida = guia.replace(/\s*\n>?\s*/g, ' ')
  assert.match(corrida, /queda en tu historial y en la copia diaria de tus conversaciones \(`\.claude\/daily\/`\)/)
  assert.match(corrida, /una tarjeta con el texto exacto, y tu memoria de la noche no lee lo que contestas ahí/)
  assert.match(corrida, /Si dice que no, o no contesta,\*\* no la guardas/)
  assert.doesNotMatch(corrida, /no guarda respuestas|no entra a tu memoria si no/)
})

test('la guía inglesa tiene la misma forma', { skip: COPIA && 'la copia trae un solo idioma' }, () => {
  const en = leer('empaquetado/plantillas-en/cerebro/manuales/anatomia.md')
  const forma = (t: string) => ({ titulos: [...t.matchAll(/^#{1,3} /gm)].length, filas: [...t.matchAll(/^\|/gm)].length, listas: [...t.matchAll(/^(?:-|\d\.) /gm)].length })
  assert.deepEqual(forma(en), forma(guia))
  assert.ok(en.includes(`\`ruta: "${RUTA_MANUAL_CEREBRO}"\``))
  assert.match(en, /analyze how my artificial brain works/)
})
