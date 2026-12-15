/**
 * Dónde se conecta la web al motor de terminales, por sistema. En macOS y Linux, al socket Unix de `ARBRAIN_MOTOR_SOCK`.
 * En Windows el motor escucha en una tubería con nombre derivada de esa misma ruta (`motor/src/tuberia.rs › nombre`):
 * `\\.\pipe\arbrain-motor-<16 hex del sha256 de la ruta>`. Pura.
 */
import { createHash } from 'node:crypto'

const PREFIJO_TUBERIA = '\\\\.\\pipe\\'

export function rutaConexionMotor(sock: string, plataforma: string = process.platform): string {
  if (plataforma !== 'win32' || sock.startsWith(PREFIJO_TUBERIA)) return sock
  return `${PREFIJO_TUBERIA}arbrain-motor-${createHash('sha256').update(sock, 'utf8').digest('hex').slice(0, 16)}`
}
