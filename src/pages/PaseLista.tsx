import { useLiveQuery } from 'dexie-react-hooks'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cross,
  Eye,
  EyeOff,
  FileCheck2,
  Shirt,
  Undo2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { AccionCabecera, Cabecera } from '../components/Cabecera'
import { CampoArea } from '../components/Campo'
import { EstadoVacio } from '../components/EstadoVacio'
import { Hoja } from '../components/Hoja'
import { SelectorGrupo } from '../components/SelectorGrupo'
import { variablesColor } from '../components/SelectorColor'
import {
  alternarChandal,
  ciclarEstado,
  leerAsistenciaGrupo,
  marcarTodosPresentes,
  resumirAsistencia,
  type FranjaAsistencia,
} from '../db/asistencia'
import { db } from '../db/db'
import { gruposVisibles } from '../db/grupos'
import {
  ETIQUETA_LESIONADO,
  etiquetasDe,
  etiquetasPuestasDe,
  etiquetas as leerEtiquetas,
  tieneEtiqueta,
} from '../db/etiquetasAlumno'
import type { Alumno, Asistencia, EstadoAsistencia, EtiquetaAlumno } from '../db/types'
import { usePulsacionLarga } from '../lib/pulsacionLarga'
import { aISO, diaLectivo, etiquetaDia, sumarDias } from '../lib/fechas'
import { iconoDe } from '../lib/iconosEtiqueta'
import { navegar, reemplazarRuta, useRuta } from '../lib/router'
import { rutaEnOtroGrupo } from '../lib/rutaGrupo'
import { useEtiquetasVisibles } from '../store/etiquetasVisibles'
import { useFechaActiva } from '../store/fechaActiva'
import { useUI } from '../store/ui'
import { ordenarPorLista } from '../lib/numeroLista'

/** Aspecto de cada estado. Solo tokens: nada de hex sueltos (§3.1). */
const ESTADOS: Record<
  EstadoAsistencia,
  { etiqueta: string; Icono: typeof Check; tarjeta: string; punto: string }
> = {
  presente: {
    etiqueta: 'Presente',
    Icono: Check,
    tarjeta: 'border-lima bg-lima/15 dark:bg-lima/20',
    punto: 'bg-lima-oscuro text-white',
  },
  falta: {
    etiqueta: 'Falta',
    Icono: X,
    tarjeta: 'border-acento bg-acento/10 dark:bg-acento/20',
    punto: 'bg-acento text-white',
  },
  retraso: {
    etiqueta: 'Retraso',
    Icono: Clock,
    tarjeta: 'border-aviso bg-aviso/10 dark:bg-aviso/20',
    punto: 'bg-aviso text-white',
  },
  justificada: {
    etiqueta: 'Justificada',
    Icono: FileCheck2,
    tarjeta: 'border-agua bg-agua/25 dark:bg-agua/15',
    punto: 'bg-primario text-white',
  },
}

export function PaseLista({
  grupoId,
  fecha: fechaSemilla,
  franja: franjaSemilla,
}: {
  grupoId: string
  fecha?: string
  franja?: string
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const dia = useFechaActiva((s) => s.fecha)
  const fijarFecha = useFechaActiva((s) => s.fijarFecha)
  // Semilla de la ruta #/asistencia/:grupoId/:fecha (router.ts): solo se aplica
  // una vez al montar, para que el enlace directo abra en esa fecha sin que
  // luego pelee con el store compartido con «Hoy».
  useEffect(() => {
    if (fechaSemilla) fijarFecha(fechaSemilla)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cambiar de grupo desde el desplegable NO desmonta la pantalla: solo cambia
  // la prop. Así que lo que era del grupo anterior hay que soltarlo a mano —el
  // alumno abierto en el detalle y la pila de deshacer son suyos, no de este—.
  useEffect(() => {
    setDetalle(null)
    setPila([])
    setElegida(undefined)
    setSoloLesionados(false)
  }, [grupoId])

  // Pila local de deshacer: un snackbar por cada toque sería insoportable con
  // 25 alumnos, así que el botón «Deshacer» de la cabecera va vaciando la pila.
  const [pila, setPila] = useState<(() => Promise<void>)[]>([])
  const [detalle, setDetalle] = useState<Alumno | null>(null)
  /** Filtro rápido: solo quienes llevan la etiqueta «Lesionado». */
  const [soloLesionados, setSoloLesionados] = useState(false)

  const etiquetasVisibles = useEtiquetasVisibles((e) => e.visibles)
  const alternarEtiquetas = useEtiquetasVisibles((e) => e.alternar)
  const catalogoEtiquetas = useLiveQuery(() => leerEtiquetas(), []) ?? []

  const ruta = useRuta()
  const grupo = useLiveQuery(() => db.grupos.get(grupoId), [grupoId])
  const grupos = useLiveQuery(() => gruposVisibles(), []) ?? []
  const alumnos = useLiveQuery(async () => {
    const lista = await db.alumnos.where('grupoId').equals(grupoId).toArray()
    return ordenarPorLista(lista.filter((a) => a.activo))
  }, [grupoId])

  /**
   * Las clases del grupo ese día, en orden. Casi siempre una; cuando son dos en
   * franjas separadas hay que elegir, porque cada una tiene su propia lista:
   * antes ambas escribían sobre el mismo registro y la segunda machacaba la
   * primera.
   */
  const franjasDelDia = (() => {
    const dow = diaLectivo(dia)
    if (!grupo || dow === null) return []
    return grupo.horario
      .filter((f) => f.diaSemana === dow)
      .map((f) => f.horaInicio)
      .sort((a, b) => a.localeCompare(b))
  })()

  // La franja elegida a mano manda; si no, la de la ruta; si no, la primera.
  const [elegida, setElegida] = useState<string | undefined>(franjaSemilla)
  const inicio = elegida && franjasDelDia.includes(elegida) ? elegida : franjasDelDia[0]
  const franja: FranjaAsistencia = { inicio, primera: inicio === franjasDelDia[0] }

  const registros = useLiveQuery(
    async () => leerAsistenciaGrupo((alumnos ?? []).map((a) => a.id), dia, franja),
    [alumnos, dia, franja.inicio, franja.primera],
  )

  if (grupo === undefined || alumnos === undefined) {
    return (
      <>
        <Cabecera titulo="Pase de lista" />
        <div className="space-y-2 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-xl2 bg-agua-claro dark:bg-noche-elevada"
            />
          ))}
        </div>
      </>
    )
  }
  if (grupo === null) {
    return (
      <>
        <Cabecera titulo="Grupo no encontrado" atras />
        <div className="p-4">
          <button className="btn-suave w-full" onClick={() => navegar('/grupos')}>
            Volver a Grupos
          </button>
        </div>
      </>
    )
  }

  /**
   * Quiénes llevan la etiqueta «Lesionado», para comprobarlo de un vistazo
   * antes de montar la sesión. Es un filtro de la VISTA: no toca la asistencia
   * de nadie, y con él puesto se sigue pudiendo marcar.
   */
  const lesionados = alumnos.filter((a) => tieneEtiqueta(a, ETIQUETA_LESIONADO))
  const visibles = soloLesionados ? lesionados : alumnos

  const porAlumno = registros ?? new Map<string, Asistencia>()
  const resumen = resumirAsistencia([...porAlumno.values()])
  const sinRegistrar = alumnos.length - porAlumno.size

  function apilar(deshacer: () => Promise<void>) {
    setPila((p) => [...p, deshacer])
  }

  async function deshacer() {
    const ultima = pila[pila.length - 1]
    if (!ultima) return
    setPila((p) => p.slice(0, -1))
    await ultima()
  }

  async function todosPresentes() {
    const deshacerBulk = await marcarTodosPresentes(alumnos!, dia, franja)
    apilar(deshacerBulk)
    mostrarAviso(`${alumnos!.length} presentes`, async () => {
      await deshacerBulk()
      setPila((p) => p.filter((f) => f !== deshacerBulk))
    })
  }

  const irA = (delta: number) => fijarFecha(sumarDias(dia, delta))

  return (
    <>
      <Cabecera
        titulo={grupo.nombre}
        atras
        /* Pasar lista de dos grupos seguidos es lo más normal del mundo: el
           desplegable ahorra salir y volver a entrar. Se reemplaza la ruta —no
           se apila— y se cae en la fecha de hoy del grupo nuevo, porque la
           fecha y la franja de la que se venía son de OTRO horario
           (`lib/rutaGrupo.ts`). */
        tituloSlot={
          grupos.length > 1 ? (
            <SelectorGrupo
              grupos={grupos}
              valor={grupo.id}
              tono="cabecera"
              onCambio={(id) => {
                const destino = grupos.find((g) => g.id === id)
                if (destino) reemplazarRuta(rutaEnOtroGrupo(ruta, destino))
              }}
            />
          ) : undefined
        }
        subtitulo={
          <span className="flex items-center gap-2">
            <span>{etiquetaDia(dia)}</span>
            {porAlumno.size > 0 && (
              <span className="cifra">
                · {resumen.presentes + resumen.retrasos}/{alumnos.length} en clase
              </span>
            )}
          </span>
        }
        acciones={
          <>
            {/* El interruptor está aquí y no solo en el Cuaderno porque es en
                el pase de lista donde el alumnado se arremolina alrededor del
                móvil. Es el mismo de toda la app: apagarlo aquí lo apaga en
                todas las vistas (`store/etiquetasVisibles.ts`). */}
            <AccionCabecera onClick={alternarEtiquetas}>
              {etiquetasVisibles ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              <span className="sr-only">
                {etiquetasVisibles ? 'Ocultar etiquetas' : 'Mostrar etiquetas'}
              </span>
            </AccionCabecera>
            {pila.length > 0 && (
              <AccionCabecera onClick={deshacer}>
                <Undo2 size={18} aria-hidden />
                <span className="ml-1.5">
                  Deshacer{pila.length > 1 ? ` (${pila.length})` : ''}
                </span>
              </AccionCabecera>
            )}
          </>
        }
      />

      <div className="space-y-4 p-4">
        <BarraFecha dia={dia} onIr={irA} />

        {franjasDelDia.length > 1 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold texto-suave">
              Este grupo tiene {franjasDelDia.length} clases hoy · cada una lleva su propia lista
            </p>
            <div
              role="tablist"
              aria-label="Clase del día"
              className="flex gap-2 overflow-x-auto pb-0.5"
            >
              {franjasDelDia.map((hora, i) => (
                <button
                  key={hora}
                  role="tab"
                  aria-selected={hora === inicio}
                  onClick={() => setElegida(hora)}
                  className={
                    'min-h-touch shrink-0 rounded-xl border px-4 text-sm font-semibold tabular-nums ' +
                    (hora === inicio
                      ? 'border-primario bg-primario text-white'
                      : 'border-agua bg-superficie text-tinta dark:bg-noche-elevada dark:text-crema')
                  }
                >
                  {i + 1}ª · {hora}
                </button>
              ))}
            </div>
          </div>
        )}

        {alumnos.length === 0 ? (
          <EstadoVacio
            titulo="Grupo sin alumnado"
            descripcion="Importa el listado de clase antes de pasar lista."
            accion={
              <button
                className="btn-primario w-full"
                onClick={() => navegar(`/grupos/${grupoId}`)}
              >
                Ir al grupo
              </button>
            }
          />
        ) : (
          <>
            {sinRegistrar > 0 && (
              <button className="btn-primario w-full" onClick={todosPresentes}>
                <Check size={20} aria-hidden />
                Todos presentes
              </button>
            )}

            {porAlumno.size > 0 && <Resumen resumen={resumen} sinRegistrar={sinRegistrar} />}

            {/* Solo aparece si hay alguno: un filtro que nunca filtra nada es
                ruido en la pantalla que más se usa de pie y con prisa. */}
            {lesionados.length > 0 && (
              <button
                onClick={() => setSoloLesionados((v) => !v)}
                aria-pressed={soloLesionados}
                className={
                  'flex min-h-tap w-full items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition ' +
                  (soloLesionados
                    ? 'border-acento bg-acento text-white'
                    : 'border-borde dark:border-noche-borde')
                }
              >
                <Cross size={18} strokeWidth={2.5} aria-hidden />
                {soloLesionados
                  ? `Viendo solo ${lesionados.length} lesionado${lesionados.length === 1 ? '' : 's'} · ver todos`
                  : `Ver los ${lesionados.length} lesionado${lesionados.length === 1 ? '' : 's'}`}
              </button>
            )}

            {/* Girado caben cuatro tarjetas por fila: un grupo de 22 pasa de
                11 filas a 6, o sea casi toda la clase sin desplazar en una
                pantalla donde lo que falta es alto. */}
            <ul className="grid grid-cols-2 gap-2 apaisado:grid-cols-4">
              {visibles.map((a) => (
                <TarjetaAlumno
                  key={a.id}
                  alumno={a}
                  catalogoEtiquetas={etiquetasVisibles ? catalogoEtiquetas : undefined}
                  registro={porAlumno.get(a.id)}
                  onTocar={async () => apilar(await ciclarEstado(a.id, dia, franja))}
                  onChandal={async () => apilar(await alternarChandal(a.id, dia, franja))}
                  onDetalle={() => setDetalle(a)}
                />
              ))}
            </ul>

            <p className="text-center text-xs texto-suave">
              Toca para cambiar el estado · mantén pulsado para el detalle
            </p>
          </>
        )}
      </div>

      <HojaDetalle
        alumno={detalle}
        registro={detalle ? porAlumno.get(detalle.id) : undefined}
        fecha={dia}
        franja={franja}
        onCerrar={() => setDetalle(null)}
      />
    </>
  )
}

function BarraFecha({ dia, onIr }: { dia: string; onIr: (delta: number) => void }) {
  const hoy = aISO()
  return (
    <div className="flex items-center gap-2">
      <button className="btn-suave px-3" onClick={() => onIr(-1)} aria-label="Día anterior">
        <ChevronLeft size={20} aria-hidden />
      </button>
      <span className="cifra flex-1 text-center text-sm font-bold">{etiquetaDia(dia)}</span>
      <button
        className="btn-suave px-3"
        onClick={() => onIr(1)}
        aria-label="Día siguiente"
        disabled={dia >= hoy}
      >
        <ChevronRight size={20} aria-hidden />
      </button>
    </div>
  )
}

function Resumen({
  resumen,
  sinRegistrar,
}: {
  resumen: ReturnType<typeof resumirAsistencia>
  sinRegistrar: number
}) {
  const datos = [
    { etiqueta: 'Presentes', valor: resumen.presentes, clase: 'text-lima-oscuro' },
    { etiqueta: 'Faltas', valor: resumen.faltas, clase: 'text-acento' },
    { etiqueta: 'Retrasos', valor: resumen.retrasos, clase: 'text-aviso-oscuro' },
    { etiqueta: 'Sin chándal', valor: resumen.sinChandal, clase: 'text-primario' },
  ]
  return (
    <div className="tarjeta py-3">
      <dl className="grid grid-cols-4 gap-1 text-center">
        {datos.map((d) => (
          <div key={d.etiqueta}>
            <dd className={`cifra text-xl font-bold ${d.clase} dark:text-noche-texto`}>
              {d.valor}
            </dd>
            <dt className="text-xs texto-suave">{d.etiqueta}</dt>
          </div>
        ))}
      </dl>
      {sinRegistrar > 0 && (
        <p className="mt-2 text-center text-xs texto-suave">
          {sinRegistrar} sin registrar todavía
        </p>
      )}
    </div>
  )
}

/**
 * El punto de color y la abreviatura de las etiquetas de un alumno.
 *
 * VIVE AQUÍ DENTRO A PROPÓSITO, y no en `src/components/`: las etiquetas de
 * alumnado solo se pintan en las vistas de gestión del maestro —nunca en el
 * generador de equipos, ni en el sorteo de alumno, ni en el marcador, ni en
 * nada que pueda acabar proyectado en la PDI—, y esa condición tiene que ser
 * física, no una prop opcional que otra vista pueda activar por descuido.
 * `lib/etiquetasAlumno.test.ts` comprueba quién puede mencionarlo.
 *
 * Aquí, a diferencia del Cuaderno y de la ficha del grupo, NO es interactivo:
 * vive dentro del botón que cicla el estado de asistencia, y un botón dentro de
 * otro no es HTML válido. El nombre completo va en `title`; el detalle sale con
 * la pulsación larga, como todo lo demás de la tarjeta.
 */
function PuntoEtiquetas({ alumno, catalogo }: { alumno: Alumno; catalogo: EtiquetaAlumno[] }) {
  const puestas = etiquetasPuestasDe(alumno, catalogo)
  if (puestas.length === 0) return null

  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      {puestas.map(({ etiqueta: e, caducada }) => {
        const Icono = iconoDe(e.icono)
        return (
          <span
            key={e.id}
            title={caducada ? `${e.nombre} (caducada)` : e.nombre}
            style={variablesColor(e.colorId)}
            className={
              'flex shrink-0 items-center gap-1 rounded-full border border-borde px-1.5 py-0.5 text-xs font-semibold leading-none dark:border-noche-borde ' +
              // Caducada: atenuada Y tachada. Al sol la opacidad sola no se ve.
              (caducada ? 'opacity-50 line-through' : '')
            }
          >
            {Icono ? (
              <span
                className="color-dato flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full"
                aria-hidden
              >
                <Icono size={9} strokeWidth={3} className="color-dato-marca" />
              </span>
            ) : (
              <span className="color-dato h-2 w-2 shrink-0 rounded-full" aria-hidden />
            )}
            {e.abreviatura}
          </span>
        )
      })}
    </span>
  )
}

function TarjetaAlumno({
  alumno,
  catalogoEtiquetas,
  registro,
  onTocar,
  onChandal,
  onDetalle,
}: {
  alumno: Alumno
  /** Sin catálogo no se pinta ninguna: es lo que hace el interruptor. */
  catalogoEtiquetas?: EtiquetaAlumno[]
  registro?: Asistencia
  onTocar: () => void
  onChandal: () => void
  onDetalle: () => void
}) {
  const estado = registro?.estado
  const aspecto = estado ? ESTADOS[estado] : null
  // El `aria-label` del botón tapa lo que lleve dentro, así que las etiquetas
  // se nombran aquí o no se leen.
  const puestas = catalogoEtiquetas ? etiquetasDe(alumno, catalogoEtiquetas) : []
  const sufijoEtiquetas = puestas.length > 0 ? ` · ${puestas.map((e) => e.nombre).join(', ')}` : ''

  // Pulsación larga para el detalle; el toque normal cicla el estado.
  const larga = usePulsacionLarga(onDetalle)

  return (
    <li>
      <div
        className={
          'relative flex min-h-[76px] w-full flex-col justify-center rounded-xl2 border-2 p-2 pr-10 transition ' +
          (aspecto
            ? aspecto.tarjeta
            : 'border-borde bg-superficie dark:border-noche-borde dark:bg-noche-superficie')
        }
      >
        <button
          className="min-h-11 text-left"
          {...larga.props}
          onClick={() => {
            // Tras una pulsación larga el click también dispara: se ignora para
            // no cambiar el estado sin querer al abrir el detalle.
            if (larga.fueLargo.current) return
            onTocar()
          }}
          aria-label={`${alumno.alias || alumno.nombre}: ${aspecto?.etiqueta ?? 'sin registrar'}${sufijoEtiquetas}`}
        >
          <span className="block truncate text-base font-bold leading-tight">
            {alumno.numeroLista !== undefined && (
              <span className="cifra mr-1.5 font-semibold texto-suave">{alumno.numeroLista}</span>
            )}
            {alumno.alias || alumno.nombre}
          </span>
          <span className="mt-1 flex items-center gap-1 text-xs font-semibold texto-suave">
            {aspecto ? (
              <>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full ${aspecto.punto}`}
                >
                  <aspecto.Icono size={13} strokeWidth={3} aria-hidden />
                </span>
                {aspecto.etiqueta}
              </>
            ) : (
              'Sin registrar'
            )}
          </span>
          {catalogoEtiquetas && <PuntoEtiquetas alumno={alumno} catalogo={catalogoEtiquetas} />}
        </button>

        <button
          onClick={onChandal}
          className={
            'tap-44 absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-xl transition ' +
            'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primario/40 ' +
            (registro && !registro.chandal
              ? 'bg-acento text-white'
              : registro?.chandal
                ? 'text-lima-oscuro dark:text-lima'
                : 'text-tinta-tenue')
          }
          aria-label={
            registro?.chandal === false
              ? `${alumno.alias || alumno.nombre}: sin chándal`
              : `${alumno.alias || alumno.nombre}: con chándal`
          }
          aria-pressed={registro?.chandal === false}
        >
          <Shirt size={20} aria-hidden />
        </button>
      </div>
    </li>
  )
}

/** Detalle de un alumno en esa fecha: estado explícito y observación del día. */
function HojaDetalle({
  alumno,
  registro,
  fecha,
  franja,
  onCerrar,
}: {
  alumno: Alumno | null
  registro?: Asistencia
  fecha: string
  franja: FranjaAsistencia
  onCerrar: () => void
}) {
  if (!alumno) return null

  async function fijarEstado(estado: EstadoAsistencia) {
    if (registro) {
      await db.asistencias.update(registro.id, { estado })
    } else {
      await db.asistencias.add({
        id: crypto.randomUUID(),
        alumnoId: alumno!.id,
        fecha,
        franjaInicio: franja.inicio,
        estado,
        chandal: true,
      })
    }
  }

  return (
    <Hoja abierta={!!alumno} titulo={alumno.alias || alumno.nombre} onCerrar={onCerrar}>
      <div className="space-y-4">
        <div>
          <span className="etiqueta">Estado</span>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(ESTADOS) as EstadoAsistencia[]).map((e) => {
              const { etiqueta, Icono } = ESTADOS[e]
              const activo = registro?.estado === e
              return (
                <button
                  key={e}
                  className={activo ? 'btn-primario' : 'btn-suave'}
                  onClick={() => void fijarEstado(e)}
                >
                  <Icono size={18} aria-hidden />
                  {etiqueta}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="etiqueta">Chándal</span>
          <button
            className={registro?.chandal === false ? 'btn-acento w-full' : 'btn-suave w-full'}
            onClick={() => void alternarChandal(alumno!.id, fecha, franja)}
          >
            <Shirt size={18} aria-hidden />
            {registro?.chandal === false ? 'Sin chándal' : 'Con chándal'}
          </button>
        </div>

        <div>
          <label className="etiqueta" htmlFor="obs-dia">
            Observación del día
          </label>
          <CampoArea
            id="obs-dia"
            className="campo h-20 resize-none py-2"
            valor={registro?.observacion ?? ''}
            disabled={!registro}
            placeholder={registro ? 'Se encontró mal, avisa la familia…' : 'Marca antes un estado'}
            onValor={(v) => {
              if (registro) void db.asistencias.update(registro.id, { observacion: v })
            }}
          />
        </div>

        <button
          className="btn-suave w-full"
          onClick={() => {
            onCerrar()
            navegar(`/alumnos/${alumno!.id}`)
          }}
        >
          Ver ficha completa
        </button>
      </div>
    </Hoja>
  )
}
