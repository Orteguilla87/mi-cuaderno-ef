import { useEffect, useRef, useState } from 'react'

/**
 * Hoja que «Atrás» cierra sin salir de la pantalla: al abrirse apila una
 * entrada con la misma URL, y cerrarla —por la X, al guardar o con el botón del
 * sistema— es deshacer esa entrada. Así el historial anterior queda intacto.
 *
 * `cerrar(resultado)` entrega el resultado a `alCerrar` DESPUÉS de volver, para
 * que lo que este haga con la ruta caiga sobre la entrada de la pantalla y no
 * sobre la de la hoja.
 */
export function useHojaConAtras<R>(alCerrar: (resultado: R) => void) {
  const [abierta, setAbierta] = useState(false)
  const resultado = useRef<R | undefined>(undefined)
  const alCerrarRef = useRef(alCerrar)
  alCerrarRef.current = alCerrar

  useEffect(() => {
    if (!abierta) return
    const alVolver = () => {
      setAbierta(false)
      const r = resultado.current
      resultado.current = undefined
      if (r !== undefined) alCerrarRef.current(r)
    }
    window.addEventListener('popstate', alVolver)
    return () => window.removeEventListener('popstate', alVolver)
  }, [abierta])

  return {
    abierta,
    abrir: () => {
      window.history.pushState({ ...window.history.state, hoja: true }, '')
      setAbierta(true)
    },
    cerrar: (r?: R) => {
      resultado.current = r
      window.history.back()
    },
  }
}
