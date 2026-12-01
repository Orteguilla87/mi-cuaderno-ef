import { useLiveQuery } from 'dexie-react-hooks'
import { RotateCcw, Shuffle, TableProperties, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { estadoCiclo, reiniciarCiclo, siguienteAleatorio, type EstadoSorteo } from '../db/aleatorio'
import { gruposVisibles } from '../db/grupos'
import { useCapaAbierta } from '../lib/capas'
import { verAlumnoEnCuaderno } from '../store/filaCuaderno'

/**
 * Sorteo «Alumno aleatorio» del Cuaderno (Bloque 4): a pantalla completa para
 * proyectar, con el mismo patrón que `Pizarra`. El ciclo vive en Dexie
 * (`db/aleatorio.ts`): sobrevive a recargas y a cerrar la app.
 */
export function SorteoAlumno({
  grupoId,
  alumnoInicial,
  onCerrar,
}: {
  grupoId: string
  /** El que estaba a la vista: se repone al volver del Cuaderno. */
  alumnoInicial?: string
  onCerrar: () => void
}) {
  const [estado, setEstado] = useState<EstadoSorteo | null>(null)
  const [soloPresentes, setSoloPresentes] = useState(false)
  // Sin un grupo del Cuaderno detrás no hay fila a la que ir.
  const enCuaderno = useLiveQuery(
    async () => (await gruposVisibles()).some((g) => g.id === grupoId),
    [grupoId],
  )
  useCapaAbierta(true)

  useEffect(() => {
    void estadoCiclo(grupoId, alumnoInicial).then(setEstado)
  }, [grupoId, alumnoInicial])

  async function sortear() {
    if (estado?.agotado) await reiniciarCiclo(grupoId)
    setEstado(await siguienteAleatorio(grupoId, { soloPresentes }))
  }

  /** Solo al pulsar: el sorteo nunca navega por su cuenta. */
  function irASuFila(alumnoId: string) {
    onCerrar()
    verAlumnoEnCuaderno(grupoId, alumnoId)
  }

  async function reiniciar() {
    await reiniciarCiclo(grupoId)
    setEstado(await estadoCiclo(grupoId))
  }

  return (
    <div className="fixed inset-0 z-modal flex flex-col bg-primario-oscuro p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-white dark:bg-noche-fondo">
      <button
        onClick={onCerrar}
        className="absolute right-4 top-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/10 transition
                   hover:bg-white/20 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
        aria-label="Cerrar sorteo"
      >
        <X size={24} aria-hidden />
      </button>

      {/* Pequeño, discreto y en la esquina contraria a «Sortear»: esta
          pantalla se proyecta, y el Cuaderno enseña a toda la clase. */}
      {estado?.elegido && enCuaderno && (
        <button
          onClick={() => irASuFila(estado.elegido!.id)}
          className="absolute left-4 top-4 flex min-h-[48px] items-center gap-2 rounded-xl border border-white/30 px-3 text-sm text-white/80 transition
                     hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
        >
          <TableProperties size={18} aria-hidden className="shrink-0" />
          Ir a su fila
        </button>
      )}

      <div className="mt-16 flex flex-1 flex-col items-center justify-center gap-6 text-center">
        {estado?.hayAsistenciaHoy && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={soloPresentes}
              onChange={(e) => setSoloPresentes(e.target.checked)}
              className="h-5 w-5"
            />
            Solo presentes hoy
          </label>
        )}

        {estado?.elegido ? (
          <p className="text-5xl font-bold">{estado.elegido.alias || estado.elegido.nombre}</p>
        ) : estado?.agotado ? null : (
          <p className="text-xl texto-suave">Toca «Sortear» para empezar.</p>
        )}

        {estado?.agotado && (
          <p className="text-2xl font-bold">
            Han salido todos ({estado.yaSalieron} de {estado.total})
          </p>
        )}

        {estado && estado.total > 0 && (
          <p className="cifra text-lg text-agua">
            {estado.yaSalieron} de {estado.total}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <button
          className="btn-primario flex w-full items-center justify-center gap-2 bg-white text-primario-oscuro"
          onClick={() => void sortear()}
          disabled={estado?.total === 0}
        >
          <Shuffle size={20} aria-hidden />
          {estado?.agotado ? 'Reiniciar y seguir' : 'Sortear'}
        </button>
        <button
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-3 font-semibold transition
                     hover:bg-white/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
          onClick={() => void reiniciar()}
        >
          <RotateCcw size={18} aria-hidden />
          Reiniciar ciclo aleatorio
        </button>
      </div>
    </div>
  )
}
