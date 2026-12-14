/** Contrato de proveedores del selector de modelos (11 dic 2026). Un proveedor = un arnés con una cuenta. */
export type Facturacion = 'suscripcion' | 'por-uso'
export interface ModeloProveedor {
  id: string
  nombre: string
  descripcion?: string
  esfuerzos: string[]
  esfuerzoDefault: string | null
  velocidades?: Array<{ id: string; nombre: string }>
  ventana?: number | null
}
export interface EstadoProveedor {
  conectado: boolean
  plan?: string | null
  detalle?: string | null
  accion?: { etiqueta: string; comando?: string } | null
}
export interface FuenteProveedor {
  id: string
  harness: string
  etiqueta: string
  cuenta?: string
  facturacion: Facturacion
  estado(): Promise<EstadoProveedor>
  modelos(): Promise<ModeloProveedor[]>
}
