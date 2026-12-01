import { useLiveQuery } from 'dexie-react-hooks'
import { Grid2x2, Trash2, Users2 } from 'lucide-react'
import { useState } from 'react'
import { db } from '../db/db'
import { eliminarEquipoGuardado, equiposGuardados } from '../db/equipos'
import type { Equipo } from '../db/types'
import { navegar } from '../lib/router'
import { useUI } from '../store/ui'
import { Hoja } from './Hoja'
import { Pizarra } from './Pizarra'
import { variablesColor } from './SelectorColor'
import { TituloSeccion } from './TituloSeccion'

/** Equipos dentro de la ficha del grupo: crearlos y ver los guardados. */
export function EquiposDelGrupo({ grupoId, hayAlumnado }: { grupoId: string; hayAlumnado: boolean }) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [viendoId, setViendoId] = useState<string | null>(null)
  const [pizarra, setPizarra] = useState(false)

  const guardados = useLiveQuery(() => equiposGuardados(grupoId), [grupoId])
  // Con los inactivos: un equipo antiguo conserva el nombre de quien ya no está.
  const nombres = useLiveQuery(async () => {
    const lista = await db.alumnos.where('grupoId').equals(grupoId).toArray()
    return new Map(lista.map((a) => [a.id, a.alias || a.nombre]))
  }, [grupoId])

  // Se busca en la lista del grupo actual: al cambiar de grupo la hoja se cierra sola.
  const viendo = guardados?.find((e) => e.id === viendoId)
  const nombreDe = (id: string) => nombres?.get(id) ?? '—'

  async function eliminar(equipo: Equipo) {
    const deshacer = await eliminarEquipoGuardado(equipo.id)
    setViendoId(null)
    mostrarAviso(`«${equipo.nombre}» eliminado`, deshacer)
  }

  return (
    <section aria-label="Equipos" className="space-y-2">
      <TituloSeccion>Equipos</TituloSeccion>

      <button
        className="btn-primario w-full"
        onClick={() => navegar(`/equipos/${grupoId}`)}
        disabled={!hayAlumnado}
      >
        <Users2 size={20} aria-hidden />
        Crear equipos
      </button>
      {!hayAlumnado && (
        <p className="text-sm texto-suave">Añade alumnado al grupo para crear equipos.</p>
      )}

      {guardados?.length === 0 && hayAlumnado && (
        <p className="text-sm texto-suave">Todavía no hay equipos guardados.</p>
      )}
      {guardados && guardados.length > 0 && (
        <>
          <h3 className="etiqueta">Equipos guardados ({guardados.length})</h3>
          <ul className="space-y-2">
            {guardados.map((e) => (
              <li key={e.id}>
                <button
                  className="tarjeta-pulsable flex w-full items-center justify-between gap-2 text-left"
                  onClick={() => setViendoId(e.id)}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{e.nombre}</span>
                    <span className="cifra block text-xs texto-suave">
                      {e.fecha.split('-').reverse().join('/')} · {e.equipos.length}{' '}
                      {e.equipos.length === 1 ? 'equipo' : 'equipos'}
                    </span>
                  </span>
                  <span className="text-sm font-bold text-primario dark:text-agua">Ver</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Hoja
        abierta={!!viendo && !pizarra}
        titulo={viendo?.nombre ?? ''}
        onCerrar={() => setViendoId(null)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {viendo?.equipos.map((e, i) => (
              <div
                key={i}
                className="tarjeta color-dato-borde py-3"
                style={{ ...variablesColor(e.colorId ?? e.color), borderTopWidth: 4 }}
              >
                <p
                  className="color-dato-texto mb-2 text-sm font-bold"
                  style={variablesColor(e.colorId ?? e.color)}
                >
                  {e.nombre}
                </p>
                <ul className="space-y-1 text-sm">
                  {e.miembros.map((id) => (
                    <li key={id} className="truncate">
                      {nombreDe(id)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <button className="btn-primario w-full" onClick={() => setPizarra(true)}>
            <Grid2x2 size={18} aria-hidden />
            Modo pizarra
          </button>
          <button className="btn-peligro w-full" onClick={() => viendo && void eliminar(viendo)}>
            <Trash2 size={18} aria-hidden />
            Eliminar
          </button>
        </div>
      </Hoja>

      {pizarra && viendo && (
        <Pizarra
          equipos={viendo.equipos.map((e) => ({
            nombre: e.nombre,
            color: e.color,
            miembros: e.miembros.map(nombreDe),
          }))}
          onCerrar={() => setPizarra(false)}
        />
      )}
    </section>
  )
}
