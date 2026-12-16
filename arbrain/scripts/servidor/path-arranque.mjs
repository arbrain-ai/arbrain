import { posix, win32 } from 'node:path'

/**
 * PATH de la unidad de arranque automático. En Windows solo el Node que corre: `\usr\bin` y `\bin` cuelgan de la raíz del
 * disco, donde un usuario común puede crear carpetas, y un `git.exe` plantado ahí se ejecutaría al arrancar.
 */
export function pathDeArranque(plataforma, execPath) {
  const win = plataforma === 'win32'
  const dirs = [(win ? win32 : posix).dirname(execPath)]
  if (!win) dirs.push(...(plataforma === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []), '/usr/bin', '/bin', '/usr/sbin', '/sbin')
  return dirs.join(win ? ';' : ':')
}
