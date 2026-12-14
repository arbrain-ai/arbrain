// El arnés como la copia del alumno: edición cliente (lo que `next.config.ts` hornea en NEXT_PUBLIC_ARBRAIN_EDICION).
;(globalThis as { process?: unknown }).process = { env: { NEXT_PUBLIC_ARBRAIN_EDICION: 'cliente', ARBRAIN_EDICION: 'cliente' } }
export {}
