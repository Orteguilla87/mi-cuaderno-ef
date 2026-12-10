import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Copy,
  Folder,
  FolderInput,
  FolderPlus,
  ListChecks,
  MinusCircle,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Cabecera } from '../components/Cabecera'
import { Campo, CampoArea } from '../components/Campo'
import { Hoja } from '../components/Hoja'
import { HojaImportarRubrica, type PlanRubrica } from '../components/HojaImportarRubrica'
import { TituloSeccion } from '../components/TituloSeccion'
import {
  crearCarpetaRubrica,
  eliminarCarpetaRubrica,
  fijarCicloRubrica,
  listarCarpetasRubrica,
  moverCarpetaRubrica,
  moverRubricasACarpeta,
  nombreRepetido,
  renombrarCarpetaRubrica,
  rubricasEnCarpeta,
} from '../db/carpetasRubrica'
import { crearRubrica, duplicarRubrica } from '../db/cuaderno'
import { db, nuevoId } from '../db/db'
import type { CarpetaRubrica, CriterioRubrica, NivelRubrica, Rubrica } from '../db/types'
import {
  CICLOS,
  cicloEfectivo,
  cursosDeCiclo,
  normalizarBusqueda,
  pasaFiltroCarpeta,
  pasaFiltroCiclo,
  textoCicloRubrica,
  type Ciclo,
  type CicloRubrica,
  type FiltroCarpeta,
  type FiltroCiclo,
} from '../lib/cicloRubrica'
import { DISPOSICION } from '../lib/disposicion'
import { navegar } from '../lib/router'
import { useCiclosRubricas } from '../lib/useCiclosRubricas'
import { useUI } from '../store/ui'

export function Rubricas() {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [editando, setEditando] = useState<string | null>(null)
  const [titulo, setTitulo] = useState('')
  const [importando, setImportando] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [filtroCiclo, setFiltroCiclo] = useState<FiltroCiclo>('todos')
  const [filtroCarpeta, setFiltroCarpeta] = useState<FiltroCarpeta>('todas')
  const [seleccionando, setSeleccionando] = useState(false)
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  /** Rúbricas a mover (una desde su menú, o la selección múltiple). */
  const [moviendo, setMoviendo] = useState<Rubrica[] | null>(null)
  const [nombrandoCarpeta, setNombrandoCarpeta] = useState<CarpetaRubrica | 'nueva' | null>(null)
  const [accionesCarpeta, setAccionesCarpeta] = useState<CarpetaRubrica | null>(null)

  const rubricas = useLiveQuery(async () => {
    const lista = await db.rubricas.toArray()
    return lista.sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'))
  }, [])
  const carpetas = useLiveQuery(() => listarCarpetasRubrica(), []) ?? []
  const ciclos = useCiclosRubricas()

  const existentes = new Set(carpetas.map((c) => c.id))
  const q = normalizarBusqueda(busqueda)
  const visibles = (rubricas ?? []).filter(
    (r) =>
      (!q || normalizarBusqueda(r.titulo).includes(q)) &&
      pasaFiltroCiclo(ciclos?.get(r.id) ?? cicloEfectivo(r, []), filtroCiclo) &&
      pasaFiltroCarpeta(r, filtroCarpeta, existentes),
  )

  // Agrupación por carpeta, en su orden; «Sin carpeta» al final. Con un filtro
  // de carpeta puesto solo sale esa. Las carpetas vacías se enseñan si no hay
  // filtros: es donde se ve que existen y se pueden gestionar.
  const hayFiltro = !!q || filtroCiclo !== 'todos' || filtroCarpeta !== 'todas'
  const secciones: { carpeta: CarpetaRubrica | null; lista: Rubrica[] }[] = [
    ...carpetas.map((c) => ({ carpeta: c, lista: visibles.filter((r) => r.carpetaId === c.id) })),
    {
      carpeta: null,
      lista: visibles.filter((r) => !r.carpetaId || !existentes.has(r.carpetaId)),
    },
  ].filter(
    (s) =>
      s.lista.length > 0 ||
      (!hayFiltro && s.carpeta !== null) ||
      (filtroCarpeta !== 'todas' && (s.carpeta?.id ?? 'sin') === filtroCarpeta),
  )

  async function crear() {
    const id = await crearRubrica(titulo || 'Rúbrica sin título')
    setTitulo('')
    setEditando(id)
  }

  async function crearDesdeTabla(plan: PlanRubrica) {
    // Una sola transacción: o entra la rúbrica entera con sus niveles y sus
    // indicadores, o no entra ninguna. Una rúbrica a medias no es recuperable
    // desde la UI y el usuario no tendría forma de saber por dónde se cortó.
    const id = await db.transaction('rw', db.rubricas, async () => {
      const id = await crearRubrica(titulo || 'Rúbrica sin título')
      await aplicarPlan(id, plan)
      return id
    })
    setTitulo('')
    setImportando(false)
    setEditando(id)
  }

  async function eliminar(r: Rubrica) {
    // Recorrido en memoria y no `where('rubricaId')`: ese campo NO está indexado
    // en el store de columnas, así que la consulta lanzaba SchemaError y el
    // borrado fallaba en silencio. Son decenas de columnas: no compensa una
    // migración de esquema para esto.
    const columnas = await db.columnas.toArray()
    const enUso = columnas.filter((c) => c.rubricaId === r.id).length
    if (enUso > 0) {
      mostrarAviso(`«${r.titulo}» se usa en ${enUso} columnas: quítala de ellas primero`)
      return
    }
    await db.rubricas.delete(r.id)
    mostrarAviso(`«${r.titulo}» eliminada`, async () => {
      await db.rubricas.add(r)
    })
  }

  function alternar(id: string) {
    setSeleccion((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  function salirDeSeleccion() {
    setSeleccionando(false)
    setSeleccion(new Set())
  }

  const seleccionadas = (rubricas ?? []).filter((r) => seleccion.has(r.id))

  return (
    <>
      <Cabecera
        titulo="Rúbricas"
        atras
        subtitulo={rubricas ? `${rubricas.length} en el banco` : undefined}
      />

      <div className={'p-4 ' + DISPOSICION.rubricas.cuerpo}>
        <aside className={DISPOSICION.rubricas.filtros} aria-label="Crear y filtrar">
          <div className="flex gap-2">
            <Campo
              className="campo min-w-0 flex-1"
              valor={titulo}
              onValor={setTitulo}
              onKeyDown={(e) => e.key === 'Enter' && void crear()}
              placeholder="Nombre de la rúbrica"
              aria-label="Nombre de la nueva rúbrica"
            />
            <button
              className="btn-primario shrink-0 px-4"
              onClick={() => void crear()}
              aria-label="Crear rúbrica"
            >
              <Plus size={20} aria-hidden />
            </button>
          </div>

          <button className="btn-suave w-full" onClick={() => setImportando(true)}>
            <ClipboardPaste size={18} aria-hidden />
            Importar tabla (CSV o pegado de Excel)
          </button>

          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-tinta-tenue"
              aria-hidden
            />
            <Campo
              className="campo pl-10"
              type="search"
              valor={busqueda}
              onValor={setBusqueda}
              placeholder="Buscar por título"
              aria-label="Buscar rúbricas por título"
            />
          </div>

          <div>
            <span className="etiqueta">Ciclo</span>
            <div role="group" aria-label="Filtrar por ciclo" className="flex flex-wrap gap-2">
              {FILTROS_CICLO.map((f) => (
                <button
                  key={String(f.valor)}
                  onClick={() => setFiltroCiclo(f.valor)}
                  aria-pressed={filtroCiclo === f.valor}
                  className={
                    (filtroCiclo === f.valor ? 'btn-primario' : 'btn-suave') +
                    ' min-w-[4.5rem] flex-1 px-2 text-sm'
                  }
                >
                  {f.etiqueta}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="etiqueta" htmlFor="filtro-carpeta">
              Carpeta
            </label>
            <select
              id="filtro-carpeta"
              className="campo"
              value={filtroCarpeta}
              onChange={(e) => setFiltroCarpeta(e.target.value)}
            >
              <option value="todas">Todas las carpetas</option>
              {carpetas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
              <option value="sin">Sin carpeta</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button className="btn-suave px-2 text-sm" onClick={() => setNombrandoCarpeta('nueva')}>
              <FolderPlus size={18} aria-hidden />
              Nueva carpeta
            </button>
            <button
              className={(seleccionando ? 'btn-primario' : 'btn-suave') + ' px-2 text-sm'}
              aria-pressed={seleccionando}
              onClick={() => (seleccionando ? salirDeSeleccion() : setSeleccionando(true))}
            >
              <ListChecks size={18} aria-hidden />
              {seleccionando ? 'Terminar' : 'Seleccionar'}
            </button>
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          {rubricas?.length === 0 && (
            <div className="tarjeta text-center">
              <p className="text-base font-semibold">Sin rúbricas todavía</p>
              <p className="mt-1 text-sm texto-suave">
                Crea una y úsala como columna en el cuaderno de cualquier grupo.
              </p>
            </div>
          )}

          {!!rubricas?.length && visibles.length === 0 && (
            <p className="tarjeta text-center text-sm texto-suave">
              Ninguna rúbrica cumple el filtro.
            </p>
          )}

          {secciones.map(({ carpeta, lista }) => (
            <section key={carpeta?.id ?? 'sin'} aria-label={carpeta?.nombre ?? 'Sin carpeta'}>
              <div className="mb-2 flex items-center gap-2">
                {carpeta ? (
                  <Folder size={18} className="shrink-0 text-primario dark:text-agua" aria-hidden />
                ) : (
                  <MinusCircle size={18} className="shrink-0 text-tinta-tenue" aria-hidden />
                )}
                <h2 className="min-w-0 flex-1 truncate text-base font-semibold">
                  {carpeta?.nombre ?? 'Sin carpeta'}{' '}
                  <span className="cifra font-normal texto-suave">({lista.length})</span>
                </h2>
                {carpeta && (
                  <button
                    className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-tinta-tenue"
                    onClick={() => setAccionesCarpeta(carpeta)}
                    aria-label={`Opciones de la carpeta ${carpeta.nombre}`}
                  >
                    <MoreVertical size={20} aria-hidden />
                  </button>
                )}
              </div>

              {lista.length === 0 ? (
                <p className="px-1 text-sm texto-suave">
                  Carpeta vacía. Mete rúbricas aquí con el botón de carpeta de cada una.
                </p>
              ) : (
                <ul className={DISPOSICION.rubricas.rejilla}>
                  {lista.map((r) => (
                    <TarjetaRubrica
                      key={r.id}
                      rubrica={r}
                      ciclo={ciclos?.get(r.id) ?? cicloEfectivo(r, [])}
                      seleccionando={seleccionando}
                      seleccionada={seleccion.has(r.id)}
                      onAlternar={() => alternar(r.id)}
                      onEditar={() => setEditando(r.id)}
                      onMover={() => setMoviendo([r])}
                      onDuplicar={() => void duplicarRubrica(r.id)}
                      onEliminar={() => void eliminar(r)}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}

          {seleccionando && (
            <div className="sticky bottom-[calc(var(--alto-nav,0px)+1rem)] z-10 flex items-center gap-2 rounded-xl2 border border-borde bg-superficie p-3 shadow-sm dark:border-noche-borde dark:bg-noche-superficie">
              <span className="cifra min-w-0 flex-1 text-sm font-semibold">
                {seleccion.size} seleccionadas
              </span>
              <button
                className="btn-primario shrink-0 px-3 text-sm"
                disabled={seleccion.size === 0}
                onClick={() => setMoviendo(seleccionadas)}
              >
                <FolderInput size={18} aria-hidden />
                Mover a carpeta
              </button>
            </div>
          )}

          <button className="btn-suave w-full" onClick={() => navegar('/cuaderno')}>
            Ir al cuaderno
          </button>
        </div>
      </div>

      <HojaEditarRubrica rubricaId={editando} onCerrar={() => setEditando(null)} />

      <HojaImportarRubrica
        abierta={importando}
        onCerrar={() => setImportando(false)}
        onImportar={crearDesdeTabla}
      />

      <HojaMoverRubricas
        rubricas={moviendo}
        carpetas={carpetas}
        onCerrar={() => setMoviendo(null)}
        onHecho={salirDeSeleccion}
      />
      <HojaNombreCarpetaRubrica
        destino={nombrandoCarpeta}
        onCerrar={() => setNombrandoCarpeta(null)}
      />
      <HojaAccionesCarpetaRubrica
        carpeta={accionesCarpeta}
        onCerrar={() => setAccionesCarpeta(null)}
        onRenombrar={(c) => setNombrandoCarpeta(c)}
      />
    </>
  )
}

const FILTROS_CICLO: { valor: FiltroCiclo; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Todos' },
  ...CICLOS.map((c) => ({ valor: c as FiltroCiclo, etiqueta: cursosDeCiclo(c) })),
  { valor: 'sin', etiqueta: 'Sin ciclo' },
]

/** Ciclo como texto (nunca solo color) e icono de aviso si es incoherente. */
function PildoraCiclo({ ciclo }: { ciclo: CicloRubrica }) {
  if (ciclo.incoherente)
    return (
      <span className="pildora gap-1 bg-acento/10 text-acento">
        <AlertTriangle size={12} aria-hidden />
        {textoCicloRubrica(ciclo)}
      </span>
    )
  return (
    <span
      className={
        'pildora ' +
        (ciclo.ciclo
          ? 'bg-agua-claro text-primario-oscuro dark:bg-noche-elevada dark:text-agua'
          : 'border border-borde texto-suave dark:border-noche-borde')
      }
    >
      {textoCicloRubrica(ciclo)}
    </span>
  )
}

function TarjetaRubrica({
  rubrica: r,
  ciclo,
  seleccionando,
  seleccionada,
  onAlternar,
  onEditar,
  onMover,
  onDuplicar,
  onEliminar,
}: {
  rubrica: Rubrica
  ciclo: CicloRubrica
  seleccionando: boolean
  seleccionada: boolean
  onAlternar: () => void
  onEditar: () => void
  onMover: () => void
  onDuplicar: () => void
  onEliminar: () => void
}) {
  const cuerpo = (
    <>
      <span className="block truncate text-base font-bold">{r.titulo}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <PildoraCiclo ciclo={ciclo} />
        <span className="cifra text-sm texto-suave">
          {r.criterios.length} criterios · {r.niveles.length} niveles
        </span>
      </span>
    </>
  )

  if (seleccionando)
    return (
      <li className="tarjeta py-3">
        <label className="flex min-h-tap cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="h-6 w-6 shrink-0 accent-primario"
            checked={seleccionada}
            onChange={onAlternar}
          />
          <span className="min-w-0 flex-1">{cuerpo}</span>
        </label>
      </li>
    )

  return (
    <li className="tarjeta py-3">
      <div className="flex items-center gap-1">
        <button className="min-w-0 flex-1 text-left" onClick={onEditar}>
          {cuerpo}
        </button>
        <button
          onClick={onMover}
          className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-tinta-tenue"
          aria-label={`Mover ${r.titulo} a una carpeta`}
        >
          <FolderInput size={18} aria-hidden />
        </button>
        <button
          onClick={onDuplicar}
          className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-tinta-tenue"
          aria-label={`Duplicar ${r.titulo}`}
        >
          <Copy size={18} aria-hidden />
        </button>
        <button
          onClick={onEliminar}
          className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-tinta-tenue"
          aria-label={`Eliminar ${r.titulo}`}
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </div>
    </li>
  )
}

/** Mover una o varias rúbricas a una carpeta (o sacarlas). Con deshacer. */
function HojaMoverRubricas({
  rubricas,
  carpetas,
  onCerrar,
  onHecho,
}: {
  rubricas: Rubrica[] | null
  carpetas: CarpetaRubrica[]
  onCerrar: () => void
  onHecho: () => void
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [nueva, setNueva] = useState('')
  const unica = rubricas?.length === 1 ? rubricas[0] : null
  const que = unica ? `«${unica.titulo}»` : `${rubricas?.length ?? 0} rúbricas`

  useEffect(() => {
    if (rubricas) setNueva('')
  }, [rubricas])

  async function mover(carpetaId: string | null, nombre: string) {
    if (!rubricas) return
    try {
      const deshacer = await moverRubricasACarpeta(
        rubricas.map((r) => r.id),
        carpetaId,
      )
      onCerrar()
      onHecho()
      mostrarAviso(carpetaId ? `${que} en «${nombre}»` : `${que} sin carpeta`, deshacer)
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'No se han podido mover')
    }
  }

  async function crearYMover() {
    if (!rubricas) return
    try {
      const { id, repetido, deshacer: quitarCarpeta } = await crearCarpetaRubrica(nueva)
      const sacar = await moverRubricasACarpeta(
        rubricas.map((r) => r.id),
        id,
      )
      onCerrar()
      onHecho()
      mostrarAviso(
        `${que} en «${nueva.trim()}»` + (repetido ? ' (ojo: ya había una carpeta con ese nombre)' : ''),
        async () => {
          await sacar()
          await quitarCarpeta()
        },
      )
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'No se ha podido crear la carpeta')
    }
  }

  return (
    <Hoja abierta={!!rubricas} titulo={`Mover ${que}`} onCerrar={onCerrar}>
      <div className="space-y-2">
        {carpetas.map((c) => {
          const actual = !!unica && unica.carpetaId === c.id
          return (
            <button
              key={c.id}
              className={(actual ? 'btn-primario' : 'btn-suave') + ' w-full justify-start'}
              aria-pressed={actual}
              onClick={() => void mover(c.id, c.nombre)}
            >
              <Folder size={20} aria-hidden />
              <span className="truncate">{c.nombre}</span>
            </button>
          )
        })}
        <button
          className={
            (unica && !unica.carpetaId ? 'btn-primario' : 'btn-suave') + ' w-full justify-start'
          }
          aria-pressed={!!unica && !unica.carpetaId}
          onClick={() => void mover(null, '')}
        >
          <MinusCircle size={20} aria-hidden />
          Sin carpeta
        </button>

        <div className="pt-2">
          <label className="etiqueta" htmlFor="carpeta-rubrica-nueva">
            O en una carpeta nueva
          </label>
          <div className="flex gap-2">
            <Campo
              id="carpeta-rubrica-nueva"
              className="campo min-w-0 flex-1"
              valor={nueva}
              onValor={setNueva}
              placeholder="Atletismo"
            />
            <button
              className="btn-primario shrink-0 px-4"
              onClick={() => void crearYMover()}
              disabled={!nueva.trim()}
            >
              <FolderPlus size={18} aria-hidden />
              Crear
            </button>
          </div>
        </div>
      </div>
    </Hoja>
  )
}

/** Crear una carpeta o renombrarla. Un nombre repetido se avisa, no se impide. */
function HojaNombreCarpetaRubrica({
  destino,
  onCerrar,
}: {
  destino: CarpetaRubrica | 'nueva' | null
  onCerrar: () => void
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [nombre, setNombre] = useState('')
  const renombrando = destino !== null && destino !== 'nueva'
  const repetido = useLiveQuery(
    async () => (nombre.trim() ? nombreRepetido(nombre, renombrando ? destino.id : undefined) : false),
    [nombre, renombrando ? destino.id : null],
  )

  useEffect(() => {
    if (destino) setNombre(destino === 'nueva' ? '' : destino.nombre)
  }, [destino])

  async function guardar() {
    try {
      if (destino === 'nueva') {
        const { deshacer } = await crearCarpetaRubrica(nombre)
        onCerrar()
        mostrarAviso(`Carpeta «${nombre.trim()}» creada`, deshacer)
      } else if (destino) {
        const { deshacer } = await renombrarCarpetaRubrica(destino.id, nombre)
        onCerrar()
        mostrarAviso(`Carpeta renombrada a «${nombre.trim()}»`, deshacer)
      }
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'No se ha podido guardar la carpeta')
    }
  }

  return (
    <Hoja
      abierta={destino !== null}
      titulo={renombrando ? 'Renombrar carpeta' : 'Nueva carpeta'}
      onCerrar={onCerrar}
    >
      <div className="space-y-4">
        <div>
          <label className="etiqueta" htmlFor="carpeta-rubrica-nombre">
            Nombre
          </label>
          <Campo
            id="carpeta-rubrica-nombre"
            className="campo"
            valor={nombre}
            onValor={setNombre}
            onKeyDown={(e) => e.key === 'Enter' && nombre.trim() && void guardar()}
            placeholder="Atletismo"
            autoFocus
          />
        </div>
        {repetido && (
          <p className="aviso" role="status">
            Ya hay una carpeta con ese nombre. Puedes crearla igual, pero en el banco se verán dos
            iguales.
          </p>
        )}
        <button
          className="btn-primario w-full"
          onClick={() => void guardar()}
          disabled={!nombre.trim()}
        >
          {renombrando ? 'Guardar cambios' : 'Crear carpeta'}
        </button>
      </div>
    </Hoja>
  )
}

/**
 * Lo que se hace con una carpeta. Eliminar pasa por una previa que dice qué
 * rúbricas quedarán «Sin carpeta» (nunca se borran) y se puede deshacer.
 */
function HojaAccionesCarpetaRubrica({
  carpeta,
  onCerrar,
  onRenombrar,
}: {
  carpeta: CarpetaRubrica | null
  onCerrar: () => void
  onRenombrar: (c: CarpetaRubrica) => void
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [confirmando, setConfirmando] = useState(false)
  const dentro = useLiveQuery(
    async () => (carpeta ? rubricasEnCarpeta(carpeta.id) : []),
    [carpeta?.id],
  )

  useEffect(() => {
    setConfirmando(false)
  }, [carpeta])

  async function mover(delta: 1 | -1) {
    if (!carpeta) return
    const deshacer = await moverCarpetaRubrica(carpeta.id, delta)
    onCerrar()
    if (deshacer) mostrarAviso(`«${carpeta.nombre}» movida`, deshacer)
  }

  async function eliminar() {
    if (!carpeta) return
    const { rubricas, deshacer } = await eliminarCarpetaRubrica(carpeta.id)
    onCerrar()
    mostrarAviso(
      rubricas
        ? `Carpeta «${carpeta.nombre}» eliminada; ${rubricas === 1 ? 'su rúbrica queda' : `sus ${rubricas} rúbricas quedan`} sin carpeta`
        : `Carpeta «${carpeta.nombre}» eliminada`,
      deshacer,
    )
  }

  return (
    <Hoja abierta={!!carpeta} titulo={carpeta?.nombre ?? ''} onCerrar={onCerrar}>
      {confirmando ? (
        <div className="space-y-3">
          <p className="text-base font-semibold">¿Eliminar la carpeta «{carpeta?.nombre}»?</p>
          {dentro?.length ? (
            <>
              <p className="text-sm">
                Estas <span className="cifra">{dentro.length}</span> rúbricas no se borran: pasan a
                «Sin carpeta».
              </p>
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-borde p-2 text-sm dark:border-noche-borde">
                {dentro.map((r) => (
                  <li key={r.id} className="truncate">
                    {r.titulo}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm texto-suave">Está vacía.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-suave" onClick={() => setConfirmando(false)}>
              Volver
            </button>
            <button className="btn-peligro" onClick={() => void eliminar()}>
              <Trash2 size={18} aria-hidden />
              Eliminar
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <button
            className="btn-suave w-full justify-start"
            onClick={() => {
              if (carpeta) onRenombrar(carpeta)
              onCerrar()
            }}
          >
            <Pencil size={20} aria-hidden />
            Renombrar
          </button>
          <button className="btn-suave w-full justify-start" onClick={() => void mover(-1)}>
            <ArrowUp size={20} aria-hidden />
            Subir en la lista
          </button>
          <button className="btn-suave w-full justify-start" onClick={() => void mover(1)}>
            <ArrowDown size={20} aria-hidden />
            Bajar en la lista
          </button>
          <button className="btn-peligro w-full justify-start" onClick={() => setConfirmando(true)}>
            <Trash2 size={20} aria-hidden />
            Eliminar carpeta
          </button>
          <p className="px-1 text-xs texto-suave">
            Las rúbricas que tenga dentro no se borran: quedan sin carpeta.
          </p>
        </div>
      )}
    </Hoja>
  )
}

/** Ciclo y carpeta de la rúbrica, dentro del editor. */
function CicloYCarpeta({ rubrica }: { rubrica: Rubrica }) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const ciclos = useCiclosRubricas()
  const carpetas = useLiveQuery(() => listarCarpetasRubrica(), []) ?? []
  const info = ciclos?.get(rubrica.id) ?? cicloEfectivo(rubrica, [])

  async function fijar(c: Ciclo | undefined) {
    const deshacer = await fijarCicloRubrica(rubrica.id, c)
    mostrarAviso(c ? `Ciclo ${cursosDeCiclo(c)}` : 'Sin ciclo', deshacer)
  }

  async function aCarpeta(id: string) {
    const deshacer = await moverRubricasACarpeta([rubrica.id], id || null)
    mostrarAviso(id ? 'Rúbrica movida de carpeta' : 'Rúbrica sin carpeta', deshacer)
  }

  return (
    <section className="space-y-3">
      <TituloSeccion>Ciclo y carpeta</TituloSeccion>

      {info.origen === 'criterios' ? (
        info.incoherente ? (
          <p className="aviso-fuerte flex gap-2" role="status">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
            <span>
              Sus columnas la vinculan a criterios de varios ciclos (
              {info.ciclosVinculados.map(cursosDeCiclo).join(' y ')}). Se puede seguir usando, pero
              revisa los criterios de esas columnas.
            </span>
          </p>
        ) : (
          <p className="text-sm">
            <span className="font-semibold">{textoCicloRubrica(info)}</span>{' '}
            <span className="texto-suave">
              — sale de los criterios vinculados en sus columnas; no se cambia a mano.
            </span>
          </p>
        )
      ) : rubrica.etapa === 'infantil' ? (
        <p className="text-sm texto-suave">Rúbrica de Infantil: sin ciclo de Primaria.</p>
      ) : (
        <div>
          <span className="etiqueta">Ciclo (sin criterios vinculados, se fija a mano)</span>
          <div role="group" aria-label="Ciclo de la rúbrica" className="flex flex-wrap gap-2">
            {[undefined, ...CICLOS].map((c) => (
              <button
                key={String(c)}
                onClick={() => void fijar(c)}
                aria-pressed={rubrica.ciclo === c}
                className={
                  (rubrica.ciclo === c ? 'btn-primario' : 'btn-suave') +
                  ' min-w-[4.5rem] flex-1 px-2 text-sm'
                }
              >
                {c ? cursosDeCiclo(c) : 'Sin ciclo'}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <label className="etiqueta" htmlFor={`carpeta-de-${rubrica.id}`}>
          Carpeta
        </label>
        <select
          id={`carpeta-de-${rubrica.id}`}
          className="campo"
          value={rubrica.carpetaId && carpetas.some((c) => c.id === rubrica.carpetaId) ? rubrica.carpetaId : ''}
          onChange={(e) => void aCarpeta(e.target.value)}
        >
          <option value="">Sin carpeta</option>
          {carpetas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}

/**
 * Vuelca el plan confirmado en el preview sobre una rúbrica recién creada.
 *
 * Un peso sin reconocer entra como 0, que en el editor y en `filasIniciales`
 * significa «reparto equitativo con sus hermanas», no «esta fila no cuenta».
 * Los descriptores vacíos —los de relleno ya vaciados por el parser— no se
 * guardan: la vista de calificación solo enseña la descripción si existe.
 */
async function aplicarPlan(rubricaId: string, plan: PlanRubrica) {
  const niveles: NivelRubrica[] = plan.niveles.map((n) => ({
    id: nuevoId(),
    etiqueta: n.etiqueta,
    valor: n.valor,
  }))
  const criterios: CriterioRubrica[] = plan.filas.map((f) => ({
    id: nuevoId(),
    titulo: f.titulo,
    pesoPct: f.pesoPct ?? 0,
    codigo: f.codigo,
    letra: f.letra,
    descripciones: Object.fromEntries(
      f.descripciones.map((texto, i) => [niveles[i]?.id, texto]).filter(([, t]) => t),
    ),
  }))
  await db.rubricas.update(rubricaId, { niveles, criterios })
}

/**
 * Editor de la rúbrica en LISTA VERTICAL: los niveles una sola vez arriba
 * (son comunes a todos los criterios) y debajo un bloque por criterio, uno tras
 * otro, con scroll hacia abajo.
 *
 * No es una tabla a propósito: editar descriptores largos en celdas de una
 * rejilla con scroll horizontal es inviable con el pulgar, que es como se usa
 * esta app. La tabla se queda donde sí tiene sentido: al CALIFICAR
 * (`TablaRubrica`, alumno × criterio) y al importar por pegado.
 */
export function HojaEditarRubrica({
  rubricaId,
  onCerrar,
}: {
  rubricaId: string | null
  onCerrar: () => void
}) {
  const rubrica = useLiveQuery(
    async () => (rubricaId ? db.rubricas.get(rubricaId) : undefined),
    [rubricaId],
  )

  if (!rubricaId || !rubrica) return null

  const actualizar = (cambios: Partial<Rubrica>) => void db.rubricas.update(rubricaId, cambios)

  function anadirNivel() {
    actualizar({
      niveles: [
        ...rubrica!.niveles,
        {
          id: nuevoId(),
          etiqueta: 'Nuevo nivel',
          // Continúa la progresión existente en vez de empezar de cero.
          valor: Math.max(0, ...rubrica!.niveles.map((x) => x.valor)) + 2,
        },
      ],
    })
  }

  function anadirCriterio() {
    actualizar({
      criterios: [
        ...rubrica!.criterios,
        { id: nuevoId(), titulo: `Criterio ${rubrica!.criterios.length + 1}`, pesoPct: 0 },
      ],
    })
  }

  const sumaPesos = rubrica.criterios.reduce((n, c) => n + c.pesoPct, 0)

  return (
    <>
      <Hoja abierta={!!rubricaId} titulo="Editar rúbrica" onCerrar={onCerrar}>
        <div className="space-y-4">
          <div className="flex gap-2">
            <Campo
              className="campo flex-1"
              valor={rubrica.titulo}
              onValor={(v) => actualizar({ titulo: v })}
              aria-label="Título de la rúbrica"
            />
          </div>

          <CicloYCarpeta rubrica={rubrica} />

          {/* ——— Niveles: comunes a todos los criterios, así que van una vez ——— */}
          <section>
            <TituloSeccion>Niveles de logro</TituloSeccion>
            <p className="mb-2 text-xs texto-suave">
              El valor de cada nivel es su nota (2, 4, 6, 8, 10…): es lo que se ve siempre al
              evaluar y lo que se usa para promediar.
            </p>

            <ul className="space-y-2">
              {rubrica.niveles.map((n, i) => (
                <li key={n.id} className="flex items-center gap-2">
                  <Campo
                    className="campo flex-1"
                    valor={n.etiqueta}
                    onValor={(v) => {
                      const niveles = [...rubrica.niveles]
                      niveles[i] = { ...n, etiqueta: v }
                      actualizar({ niveles })
                    }}
                    aria-label={`Etiqueta del nivel ${i + 1}`}
                  />
                  <Campo
                    type="number"
                    className="campo cifra w-20 text-center font-bold"
                    valor={String(n.valor)}
                    onValor={(v) => {
                      const niveles = [...rubrica.niveles]
                      niveles[i] = { ...n, valor: Number(v) }
                      actualizar({ niveles })
                    }}
                    aria-label={`Valor (nota) del nivel ${i + 1}`}
                  />
                  <button
                    onClick={() =>
                      actualizar({ niveles: rubrica.niveles.filter((x) => x.id !== n.id) })
                    }
                    disabled={rubrica.niveles.length <= 2}
                    className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-tinta-tenue disabled:opacity-30"
                    aria-label={`Quitar nivel ${n.etiqueta}`}
                  >
                    <X size={18} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>

            <button className="btn-suave mt-2 w-full" onClick={anadirNivel}>
              <Plus size={18} aria-hidden />
              Añadir nivel
            </button>
          </section>

          {/* ——— Criterios: un bloque por criterio, apilados ——— */}
          <section>
            <TituloSeccion>Criterios</TituloSeccion>

            <div className="space-y-3">
              {rubrica.criterios.map((c, i) => (
                <article key={c.id} className="tarjeta space-y-3 py-3">
                  <div className="flex items-center gap-2">
                    <Campo
                      className="campo flex-1 font-semibold"
                      valor={c.titulo}
                      onValor={(v) => {
                        const criterios = [...rubrica.criterios]
                        criterios[i] = { ...c, titulo: v }
                        actualizar({ criterios })
                      }}
                      aria-label={`Título del criterio ${i + 1}`}
                    />
                    <button
                      onClick={() =>
                        actualizar({ criterios: rubrica.criterios.filter((x) => x.id !== c.id) })
                      }
                      disabled={rubrica.criterios.length <= 1}
                      className="flex min-h-tap min-w-tap shrink-0 items-center justify-center text-acento disabled:opacity-30"
                      aria-label={`Quitar criterio ${c.titulo}`}
                    >
                      <Trash2 size={18} aria-hidden />
                    </button>
                  </div>

                  <label className="flex items-center gap-2">
                    <span className="text-sm texto-suave">Peso</span>
                    <Campo
                      type="number"
                      className="campo cifra w-24 text-center"
                      valor={String(c.pesoPct)}
                      onValor={(v) => {
                        const criterios = [...rubrica.criterios]
                        criterios[i] = { ...c, pesoPct: Number(v) }
                        actualizar({ criterios })
                      }}
                      aria-label={`Peso del criterio ${i + 1} en porcentaje`}
                    />
                    <span className="text-sm texto-suave">%</span>
                  </label>

                  {/* Un descriptor por nivel, etiquetado: sin cabecera de tabla
                      que mirar, cada campo dice a qué nivel pertenece. */}
                  <div className="space-y-2">
                    {rubrica.niveles.map((n) => (
                      <div key={n.id}>
                        <label
                          className="mb-1 block text-xs font-bold text-primario dark:text-agua"
                          htmlFor={`desc-${c.id}-${n.id}`}
                        >
                          {n.etiqueta} <span className="cifra texto-suave">({n.valor})</span>
                        </label>
                        <CampoArea
                          id={`desc-${c.id}-${n.id}`}
                          className="campo h-16 resize-none py-2 text-sm"
                          valor={c.descripciones?.[n.id] ?? ''}
                          onValor={(v) => {
                            const criterios = [...rubrica.criterios]
                            criterios[i] = {
                              ...c,
                              descripciones: { ...c.descripciones, [n.id]: v },
                            }
                            actualizar({ criterios })
                          }}
                          placeholder="Qué hace el alumno en este nivel"
                        />
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>

            <button className="btn-suave mt-3 w-full" onClick={anadirCriterio}>
              <Plus size={18} aria-hidden />
              Añadir criterio
            </button>
          </section>

          <p className="text-xs texto-suave">
            Los pesos suman {sumaPesos}%.{' '}
            {sumaPesos === 0
              ? 'Con todos a 0, los criterios pesan por igual.'
              : sumaPesos !== 100 && 'No tienen por qué sumar 100: se reparten proporcionalmente.'}
          </p>

          <button className="btn-primario w-full" onClick={onCerrar}>
            Hecho
          </button>
        </div>
      </Hoja>
    </>
  )
}
