import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type BigIntStats } from 'node:fs'
import { isAbsolute, join } from 'node:path'

const MAX = 128 * 1024
const confidencial = /(?:bearer\s|(?:sk|pk|rk|gh[pousr]|xox[bap])[-_]|eyJ[\w-]+\.|password|contraseña|secreto?|token\b|api[ _-]?key|clave\s*[:=]|authorization|cookie\s*[:=]|private key|\b(?:pass|pwd|pat)\s*[:=]|[\w+/-]{48,}|[\w.+-]+@[\w.-]+\.[a-z]+|\brazonamiento|pensamiento interno|reasoning|chain.of.thought|<\/?(?:analysis|think)|análisis interno|[\p{Cf}\p{Cc}])/iu

export function sensible(s: string) { return confidencial.test(s.normalize('NFKC')) }

// Una entrega sin archivo solo puede aportar una línea etiquetada. Ante trazas,
// secretos o un formato desconocido se conserva únicamente el estado.
export function extracto(s: string) {
  const linea = s.trim().normalize('NFKC')
  return /^(?:Resultado|Conclusión|Pregunta): [^<>]{1,240}$/iu.test(linea) && !sensible(linea) ? linea : null
}

interface Sello { raiz: string; padres: string[]; archivo?: string }
const identidad = (s: BigIntStats) => [s.dev,s.ino,s.birthtimeNs].join('-')
const huella = (s: BigIntStats) => s.isFile() && s.nlink === 1n && s.size <= BigInt(MAX)
  ? [identidad(s),s.size,s.mtimeNs,s.ctimeNs].join('-') : null

const conBarra = (nombre: string) => nombre.replace(/\\/g, '/')

/** En la reserva se fija la raíz y, si ya existe, el archivo. Al aviso se
 * fija la versión final. Un archivo ausente al aviso no se busca más tarde. */
export function sellar(cwd: string, pedido: string, previo?: Sello): Sello {
  const nombre = conBarra(pedido)
  if (!isAbsolute(cwd) || nombre !== nombre.normalize('NFKC') || nombre.includes('..') ||
      !/^[\p{L}\d_ -][\p{L}\d_. -]*(?:\/[\p{L}\d_ -][\p{L}\d_. -]*)*\.(txt|md|srt|vtt)$/iu.test(nombre))
    throw Error('Se requiere un archivo de texto relativo.')
  const raiz = realpathSync(cwd)
  const dir = lstatSync(raiz,{bigint:true})
  const sello = identidad(dir)
  if (!dir.isDirectory() || (previo && previo.raiz !== sello)) throw Error('Carpeta sustituida.')
  const padres: string[] = []
  let ruta = raiz
  for (const parte of nombre.split('/')) {
    ruta = join(ruta,parte)
    const s = lstatSync(ruta,{bigint:true,throwIfNoEntry:false})
    if (!s && !previo) return { raiz:sello,padres }
    if (!s || s.isSymbolicLink()) throw Error('Entrega no disponible.')
    if (s.isDirectory()) {
      const anterior = previo?.padres[padres.length]
      if (anterior && anterior !== identidad(s)) throw Error('Carpeta sustituida.')
      padres.push(identidad(s))
    }
  }
  const archivo = huella(lstatSync(ruta,{bigint:true}))
  if (!archivo || realpathSync(ruta) !== ruta || (previo?.archivo && previo.archivo !== archivo))
    throw Error('Entrega sustituida.')
  return { raiz:sello,padres,archivo }
}

export function leerEntrega(cwd: string, nombre: string, sello?: Sello) {
  if (!sello?.archivo) return null
  let fd: number | undefined
  try {
    sellar(cwd,nombre,sello)
    fd = openSync(join(cwd,conBarra(nombre)),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const verificar = () => {
      if (huella(fstatSync(fd!,{bigint:true})) !== sello.archivo) throw Error('Entrega sustituida.')
    }
    verificar()
    const bytes = Buffer.alloc(MAX+1)
    let n = 0
    while (n < bytes.length) {
      const leidos = readSync(fd,bytes,n,bytes.length-n,null)
      if (!leidos) break
      n += leidos
    }
    verificar()
    if (!n || n > MAX) return null
    const texto = new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n)).replace(/\r\n?/g,'\n').replace(/\t/g,' ')
    return texto.split('\n').some(sensible) ? null : texto
  } catch { return null }
  finally { if (fd !== undefined) closeSync(fd) }
}

// Solo se publica una conclusión breve. No reenviar la nota ni párrafos
// copiados del contexto privado, ni adjuntos o diagnósticos del proveedor.
export function conclusion(texto: string, contexto: string) {
  const t = texto.trim().normalize('NFKC')
  const fuente = contexto.toLowerCase()
  const visible = t.toLowerCase()
  // Cualquier pasaje de 48 caracteres contiene un bloque de 24 alineado.
  let copia = false
  for (let i=0; i+24<=visible.length && i<1600; i+=24) {
    if (fuente.includes(visible.slice(i,i+24))) { copia = true; break }
  }
  if (t.length > 1600 || copia || /(?:file:|attachment:|!\[|https?:\/\/)/i.test(t) || t.split('\n').some(sensible))
    return 'La entrega necesita revisión privada en el Taller.'
  return t
}
