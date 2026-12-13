import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronDown,
  Clipboard,
  ClipboardCheck,
  ClipboardX,
  Columns3,
  Copy,
  Eye,
  EyeOff,
  Minus,
  Plus,
  Scale,
  Settings2,
  Shuffle,
  SlidersHorizontal,
  Table2,
  Users2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Cabecera } from '../components/Cabecera'
import { Celda, EditorColumna, HojaAplicarGrupo } from '../components/Celda'
import { EstadoVacio } from '../components/EstadoVacio'
import { Hoja } from '../components/Hoja'
import { HojaColumna } from '../components/HojaColumna'
import { HojaObservacion } from '../components/HojaObservacion'
import { HojaNotaCelda, MarcaNota, MenuNotaCelda, type CeldaNota } from '../components/NotaCelda'
import { HojaPesosTrimestre } from '../components/HojaPesosTrimestre'
import { SelectorGrupo } from '../components/SelectorGrupo'
import { ChipsGrupo } from '../components/ChipsGrupo'
import { useEsEscritorio } from '../lib/useEsEscritorio'
import { SorteoAlumno } from '../components/SorteoAlumno'
import { HojaEquipos } from '../components/HojaEquipos'
import { HojaNuevoGrupo } from './Grupos'
import { useHojaConAtras } from '../lib/useHojaConAtras'
import { TablaRubrica } from '../components/TablaRubrica'
import {
  agruparPorUnidad,
  calcularColumna,
  columnasDe,
  borrarValor,
  guardarValor,
  mediaDe,
  pegarColumnas,
  TIPOS_APLICABLES_GRUPO,
  validarPegado,
  valorNormalizado,
  valoresDe,
  type ResultadoCalculo,
  type ResultadoValidacionPegado,
} from '../db/cuaderno'
import { guardarConfig, useConfig } from '../db/config'
import { db } from '../db/db'
import { gruposVisibles } from '../db/grupos'
import { calificarGrupo } from '../db/notas'
import { filasPorColumna } from '../db/filas'
import { notaInstrumento, notaOficial, type MotivoExclusion, type ResultadoTrimestre } from '../lib/notas'
import type {
  Alumno,
  AnchoColumnaAlumno,
  BandaSobre,
  CalificacionOficial,
  Columna,
  EtiquetaAlumno,
  FilaInstrumento,
  FormatoNombre,
  Grupo,
  Rubrica,
  SignoObservacion,
  Trimestre,
  ValorCelda,
} from '../db/types'
import { contadoresPorAlumno, type ContadorSigno } from '../db/observaciones'
import { claveCelda, notasDeColumnas } from '../db/notasCelda'
import { crearGestoCelda } from '../lib/gestoCelda'
import { columnaVecina } from '../lib/entradaNota'
import { iconoDe } from '../lib/iconosEtiqueta'
import { formatearNombre } from '../lib/nombres'
import { usePulsacionLarga } from '../lib/pulsacionLarga'
import { navegar, reemplazarRuta } from '../lib/router'
import { useGrupoActivo } from '../store/grupoActivo'
import { usePortapapelesColumnas } from '../store/portapapelesColumnas'
import { variablesColor } from '../components/SelectorColor'
import { etiquetasPuestasDe, etiquetas as leerEtiquetas } from '../db/etiquetasAlumno'
import { useEtiquetasVisibles } from '../store/etiquetasVisibles'
import { decidirPeticion, resaltarDurante, useFilaCuaderno } from '../store/filaCuaderno'
import { useUI } from '../store/ui'
import { ordenarPorLista } from '../lib/numeroLista'
import { DISPOSICION } from '../lib/disposicion'
import { etiquetaNivelMotriz } from '../lib/nivelMotriz'

/**
 * Ancho de la columna de alumnado congelada (§ Bloque 4), en px. Se aplica
 * por estilo en línea, no por clase de Tailwind: es una preferencia en
 * tiempo de ejecución, no un valor que el JIT pueda ver en el código fuente.
 */
const ANCHO_COLUMNA_ALUMNO_PX: Record<AnchoColumnaAlumno, number> = {
  estrecha: 120,
  media: 156,
  ancha: 196,
}

/** `grupoId`: llegada directa desde otra pantalla (p. ej. el icono de grupo en Hoy). */
export function Cuaderno({ grupoId: grupoIdInicial }: { grupoId?: string } = {}) {
  // Preferencia de este dispositivo, fuera de la sincronización: un toque para
  // que los puntos de etiqueta y el nivel motriz desaparezcan si alguien se
  // acerca a la pantalla.
  const etiquetasVisibles = useEtiquetasVisibles((e) => e.visibles)
  const alternarEtiquetas = useEtiquetasVisibles((e) => e.alternar)
  const esEscritorio = useEsEscritorio()
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const copiadas = usePortapapelesColumnas((s) => s.copiadas)
  const copiarColumnas = usePortapapelesColumnas((s) => s.copiar)
  const limpiarPortapapelesColumnas = usePortapapelesColumnas((s) => s.limpiar)

  // Grupo activo compartido con el Planificador (§ Bloque 6.3): la llegada
  // directa desde otra pantalla (`grupoIdInicial`, p. ej. desde Hoy) manda y
  // además deja fijado ese grupo para la próxima vez.
  const grupoIdGuardado = useGrupoActivo((s) => s.grupoId)
  const fijarGrupoActivo = useGrupoActivo((s) => s.fijarGrupo)
  useEffect(() => {
    if (grupoIdInicial) fijarGrupoActivo(grupoIdInicial)
  }, [grupoIdInicial, fijarGrupoActivo])
  const grupoId = grupoIdInicial ?? grupoIdGuardado

  /**
   * Cambiar de grupo desde el selector. Llegando por `/cuaderno/:grupoId` la
   * ruta manda sobre el grupo activo, así que hay que moverla también o el
   * selector no haría nada. Se REEMPLAZA la entrada del historial: «Atrás»
   * sigue devolviendo al origen (Hoy o la ficha del grupo), no al grupo que se
   * estaba mirando hace un momento.
   */
  function cambiarDeGrupo(id: string) {
    fijarGrupoActivo(id)
    if (grupoIdInicial) reemplazarRuta(`/cuaderno/${id}`)
  }

  // El alta de grupo es la de «Grupos», abierta aquí: cancelar, «Atrás» o
  // guardar dejan en el Cuaderno; al guardar, con el grupo nuevo elegido.
  const nuevoGrupo = useHojaConAtras<string>(cambiarDeGrupo)

  const [trimestre, setTrimestre] = useState<Trimestre>(1)
  const [configurando, setConfigurando] = useState<Columna | 'nueva' | null>(null)
  const [evaluando, setEvaluando] = useState<{ columna: Columna; indice: number } | null>(null)
  const [tablaRubrica, setTablaRubrica] = useState<{ columna: Columna; alumnoId?: string } | null>(
    null,
  )
  const [aplicando, setAplicando] = useState<Columna | null>(null)
  const [sorteando, setSorteando] = useState(false)
  const [pegando, setPegando] = useState(false)
  const [repartiendo, setRepartiendo] = useState(false)
  const [vistaAbierta, setVistaAbierta] = useState(false)
  const [viendoEquipos, setViendoEquipos] = useState(false)

  const grupos = useLiveQuery(async () => {
    return gruposVisibles()
  }, [])

  const grupo = grupos?.find((g) => g.id === grupoId) ?? grupos?.[0] ?? null
  const idEfectivo = grupo?.id ?? null

  // El id guardado puede haber quedado obsoleto (grupo borrado, u orfandad del
  // localStorage persistido): se corrige al primero por orden, sin esperar a
  // que el usuario lo note. No corre si llega un `grupoIdInicial` explícito.
  useEffect(() => {
    if (grupoIdInicial) return
    if (grupos && grupos.length > 0 && !grupos.some((g) => g.id === grupoIdGuardado)) {
      // La lista puede ir un paso por detrás de un grupo recién creado: antes
      // de pisar la elección se mira en la base que de verdad no esté.
      void db.grupos.get(grupoIdGuardado ?? '').then((existe) => {
        if (!existe) fijarGrupoActivo(grupos[0].id)
      })
    }
  }, [grupoIdInicial, grupos, grupoIdGuardado, fijarGrupoActivo])

  const alumnos = useLiveQuery(async () => {
    if (!idEfectivo) return []
    const lista = await db.alumnos.where('grupoId').equals(idEfectivo).toArray()
    return ordenarPorLista(lista.filter((a) => a.activo))
  }, [idEfectivo])

  const columnas = useLiveQuery(
    async () => (idEfectivo ? columnasDe(idEfectivo, trimestre) : []),
    [idEfectivo, trimestre],
  )

  const valores = useLiveQuery(
    async () => valoresDe((columnas ?? []).map((c) => c.id)),
    [columnas],
  )

  const rubricas = useLiveQuery(async () => {
    const lista = await db.rubricas.toArray()
    return new Map(lista.map((r) => [r.id, r]))
  }, [])

  // De la etapa del grupo: `nivel` solo no distingue los 3 años de 3.º.
  const unidades = useLiveQuery(
    async () => (grupo ? db.unidades.where('etapa').equals(grupo.etapa).toArray() : []),
    [grupo?.etapa],
  )

  const contadoresObs = useLiveQuery(
    async () => (idEfectivo ? contadoresPorAlumno(idEfectivo) : new Map<string, ContadorSigno>()),
    [idEfectivo],
  )

  const columnasPorId = useMemo(
    () => new Map((columnas ?? []).map((c) => [c.id, c] as const)),
    [columnas],
  )

  const idsColumnasRubrica = useMemo(
    () => (columnas ?? []).filter((c) => c.tipo === 'rubrica').map((c) => c.id),
    [columnas],
  )
  const filasRubrica = useLiveQuery(
    async () => filasPorColumna(idsColumnasRubrica),
    [idsColumnasRubrica],
  )

  /**
   * Resultado de cada columna de cálculo por alumno, en un solo pase.
   *
   * Recalcula solo cuando cambian columnas, notas o rúbricas —y `valores` viene
   * de `useLiveQuery`, así que Dexie lo reemite al escribir una nota: el
   * recálculo es automático—. El memo se comparte por alumno para que encadenar
   * cálculos no recompute los componentes. Con ~25 alumnos son unos cientos de
   * operaciones: no necesita más.
   */
  const calculos = useMemo(() => {
    const res = new Map<string, ResultadoCalculo>()
    const calcCols = (columnas ?? []).filter((c) => c.tipo === 'calculo')
    if (calcCols.length === 0) return res
    const vals = valores ?? new Map<string, ValorCelda>()
    const rubs = rubricas ?? new Map<string, Rubrica>()
    for (const a of alumnos ?? []) {
      const memo = new Map<string, ResultadoCalculo>()
      for (const c of calcCols) {
        res.set(`${c.id}|${a.id}`, calcularColumna(c, columnasPorId, vals, a.id, rubs, memo))
      }
    }
    return res
  }, [columnas, alumnos, valores, rubricas, columnasPorId])

  /**
   * Nota ponderada de cada columna de rúbrica por alumno (§ Bloque 2.1): el
   * MISMO motor que certifica el trimestre (`notaInstrumento`), no un
   * recuento aparte. `contadas`/`total` alimentan el aviso de nota parcial,
   * igual que en las columnas de cálculo.
   */
  const notasRubrica = useMemo(() => {
    const res = new Map<string, ResultadoCalculo>()
    const colsRubrica = (columnas ?? []).filter((c) => c.tipo === 'rubrica')
    if (colsRubrica.length === 0) return res
    const vals = valores ?? new Map<string, ValorCelda>()
    const rubs = rubricas ?? new Map<string, Rubrica>()
    const filasPorCol = filasRubrica ?? new Map<string, FilaInstrumento[]>()
    for (const c of colsRubrica) {
      const filas = filasPorCol.get(c.id) ?? []
      const rubrica = c.rubricaId ? rubs.get(c.rubricaId) : undefined
      for (const a of alumnos ?? []) {
        const valor = vals.get(`${c.id}|${a.id}`)
        const resultado = notaInstrumento({ columna: c, filas, rubrica }, valor, valorNormalizado)
        const contadas = filas.filter(
          (f) => f.criterioRubricaId && valor?.rubrica?.[f.criterioRubricaId],
        ).length
        res.set(`${c.id}|${a.id}`, { valor: resultado.valor, contadas, total: filas.length })
      }
    }
    return res
  }, [columnas, alumnos, valores, rubricas, filasRubrica])

  const visibles = columnas ?? []

  // «Ir a su fila» sin columnas en el trimestre: no hay rejilla que atienda la
  // petición. Se avisa en vez de no hacer nada. Se mira en la base porque la
  // lista en pantalla puede ser aún la del grupo anterior.
  const filaPedidaSinRejilla = useFilaCuaderno((s) => s.pendiente)
  useEffect(() => {
    if (!filaPedidaSinRejilla || !idEfectivo) return
    void columnasDe(idEfectivo, trimestre).then((lista) => {
      if (lista.length > 0 || !useFilaCuaderno.getState().pendiente) return
      useFilaCuaderno.getState().atendida()
      mostrarAviso(`Sin columnas en el ${trimestre}.º trimestre: no hay celda que calificar`)
    })
  }, [filaPedidaSinRejilla, idEfectivo, trimestre, mostrarAviso])

  /**
   * Rúbrica → tabla alumnado × criterio (§ Bloque 7, única vista de
   * calificación); número/texto → recorrido por alumno; el resto se edita
   * al toque.
   *
   * `indice` es la fila tocada: en el recorrido por alumno arranca en ESE
   * alumno, no en el primero de la clase. Empezar siempre por el 0 obligaba
   * a avanzar a mano hasta la fila que se acababa de tocar.
   */
  function abrirEditor(columna: Columna, indice: number) {
    if (columna.tipo === 'rubrica') setTablaRubrica({ columna, alumnoId: alumnos?.[indice]?.id })
    else setEvaluando({ columna, indice })
  }

  if (!grupos) {
    return (
      <>
        <Cabecera titulo="Cuaderno" />
        <div className="space-y-2 p-4">
          <div className="h-10 animate-pulse rounded-xl bg-agua-claro dark:bg-noche-elevada" />
          <div className="h-64 animate-pulse rounded-xl2 bg-agua-claro dark:bg-noche-elevada" />
        </div>
      </>
    )
  }
  const hojaNuevoGrupo = (
    <HojaNuevoGrupo
      abierta={nuevoGrupo.abierta}
      onCerrar={() => nuevoGrupo.cerrar()}
      onCreado={(g) => nuevoGrupo.cerrar(g.id)}
      orden={grupos.length}
    />
  )
  if (grupos.length === 0) {
    return (
      <>
        <Cabecera titulo="Cuaderno" />
        <div className="p-4">
          <EstadoVacio
            Icono={Table2}
            titulo="Todavía no hay grupos"
            descripcion="El cuaderno se organiza por grupo y trimestre."
            accion={
              <button className="btn-primario w-full" onClick={nuevoGrupo.abrir}>
                Crear grupo
              </button>
            }
          />
        </div>
        {hojaNuevoGrupo}
      </>
    )
  }

  const mapaRubricas = rubricas ?? new Map<string, Rubrica>()
  const mapaValores = valores ?? new Map()

  async function cambiar(
    columna: Columna,
    alumnoId: string,
    cambios: Parameters<typeof guardarValor>[2],
  ) {
    const deshacer = await guardarValor(columna.id, alumnoId, cambios)
    return deshacer
  }

  /**
   * Deja la celda sin registro. No es `cambiar({ contador: undefined })`: en un
   * contador, vacío y 0 son estados distintos y la fila tiene que desaparecer.
   */
  async function borrar(columna: Columna, alumnoId: string) {
    return borrarValor(columna.id, alumnoId)
  }

  // Bloque F3: en escritorio la página no se desplaza; solo la rejilla, que
  // ocupa todo el alto que queda (`.cuaderno-pagina`, index.css). Por eso ahí
  // los bloques que en móvil van debajo de la tabla se montan DENTRO de su
  // scroll, como pie. Decidirlo en JS evita pintarlos dos veces.
  const pieTrimestre = (
    <>
      {grupo?.etapa === 'primaria' && idEfectivo && (
        <NotaDelTrimestre
          grupoId={idEfectivo}
          trimestre={trimestre}
          alumnos={alumnos ?? []}
          onRepartir={() => setRepartiendo(true)}
        />
      )}

      <MediasPorUnidad
        columnas={columnas ?? []}
        alumnos={alumnos ?? []}
        valores={mapaValores}
        rubricas={mapaRubricas}
        unidades={unidades ?? []}
      />
    </>
  )
  const hayRejilla = !!alumnos?.length && visibles.length > 0
  const pieEnRejilla = esEscritorio && hayRejilla

  return (
    <div className="cuaderno-pagina">
      {/* Solo título + subtítulo en la cabecera (§ Bloque 5.1): con acciones
          dentro, a 360–390px el título quedaba tapado por los botones
          contiguos. Los botones bajan a su propia fila, bajo las pestañas de
          trimestre — jerárquicamente son suyas, no del título. */}
      {/* «Atrás» solo cuando se ha llegado por `/cuaderno/:grupoId`, es decir
          desde Hoy o desde la ficha del grupo: `volver()` es `history.back()`,
          así que devuelve al origen REAL de cada camino. Entrando por la
          pestaña del Cuaderno no hay origen que deshacer y no se pinta. */}
      <Cabecera
        titulo="Cuaderno"
        atras={!!grupoIdInicial}
        subtitulo={grupo ? `${grupo.nombre} · ${trimestre}.º trimestre` : undefined}
      />

      {sorteando && idEfectivo && (
        <SorteoAlumno grupoId={idEfectivo} onCerrar={() => setSorteando(false)} />
      )}

      <div className="space-y-3 p-4 pb-2">
        {/* Al llegar por `/cuaderno/:grupoId` la ruta manda sobre el grupo
            activo, así que cambiar de grupo aquí tiene que mover TAMBIÉN la
            ruta; se reemplaza, no se apila, para que «Atrás» siga devolviendo
            al origen desde el que se entró. */}
        <div className="lg:hidden">
          <SelectorGrupo
            grupos={grupos}
            valor={idEfectivo}
            onCambio={cambiarDeGrupo}
            onNuevo={nuevoGrupo.abrir}
            onCrearEquipos={() => navegar(`/equipos/${idEfectivo}`)}
          />
        </div>
        {/* Escritorio (Bloque F3): chips a la vista, como en Informes. Va DESPUÉS
            del desplegable para que en móvil el `space-y` no cambie. */}
        <ChipsGrupo
          grupos={grupos}
          valor={idEfectivo ?? undefined}
          onCambio={cambiarDeGrupo}
          onNuevo={nuevoGrupo.abrir}
          className="hidden lg:!mt-0 lg:flex"
        />

        <div role="tablist" aria-label="Trimestre" className="pestanas">
          {([1, 2, 3] as const).map((t) => (
            <button
              key={t}
              role="tab"
              onClick={() => setTrimestre(t)}
              aria-selected={trimestre === t}
              className="pestana"
            >
              {t}.º trimestre
            </button>
          ))}
        </div>

        {/* Fila de acciones del trimestre (§ Bloque 5.1/5.2): pertenecen al
            trimestre que se está viendo, no al título. Pasar lista y Alumno
            aleatorio son las de cada clase, así que quedan siempre a la
            vista; el resto (crear columna, copiar estructura, pesos, vista
            de la rejilla) son de configuración y se apilan en «Acciones»
            para no saturar la fila. */}
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {idEfectivo && (
            <button
              className="btn-suave w-11 shrink-0 px-0"
              onClick={() => navegar(`/asistencia/${idEfectivo}`)}
              title="Pasar lista"
              aria-label="Pasar lista"
            >
              <ClipboardCheck size={18} aria-hidden />
            </button>
          )}
          {idEfectivo && (
            <button
              className="btn-suave w-11 shrink-0 px-0"
              onClick={() => setSorteando(true)}
              title="Alumno aleatorio"
              aria-label="Alumno aleatorio"
            >
              <Shuffle size={18} aria-hidden />
            </button>
          )}
          {/* Con texto: un icono suelto no dice que aquí están los equipos. */}
          {idEfectivo && (
            <button className="btn-suave shrink-0 px-2.5 sm:px-4" onClick={() => setViendoEquipos(true)}>
              <Users2 size={18} className="hidden sm:block" aria-hidden />
              Equipos
            </button>
          )}
          <MenuAcciones
            acciones={[
              { etiqueta: 'Nueva columna', Icono: Plus, onClick: () => setConfigurando('nueva') },
              ...(idEfectivo && grupo && visibles.length > 0
                ? [
                    {
                      etiqueta: 'Copiar estructura del grupo',
                      Icono: Copy,
                      onClick: () => {
                        copiarColumnas({
                          columnas: visibles,
                          etapaOrigen: grupo.etapa,
                          origenResumen: `${visibles.length} ${visibles.length === 1 ? 'columna' : 'columnas'} de ${grupo.nombre}`,
                        })
                        mostrarAviso(`Estructura de ${grupo.nombre} copiada`)
                      },
                    },
                  ]
                : []),
              // Pesos: solo Primaria, en Infantil no hay notas que repartir (§6).
              ...(grupo?.etapa === 'primaria'
                ? [
                    {
                      etiqueta: 'Pesos de las unidades en el trimestre',
                      Icono: Scale,
                      onClick: () => setRepartiendo(true),
                    },
                  ]
                : []),
              { etiqueta: 'Vista de la rejilla', Icono: Columns3, onClick: () => setVistaAbierta(true) },
              {
                etiqueta: etiquetasVisibles ? 'Ocultar etiquetas y nivel' : 'Mostrar etiquetas y nivel',
                Icono: etiquetasVisibles ? EyeOff : Eye,
                onClick: alternarEtiquetas,
              },
            ]}
          />
        </div>

        {copiadas && (
          <div className="panel-agua flex items-center gap-2 text-sm">
            <Clipboard size={16} className="shrink-0 text-primario dark:text-agua" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              Copiado: <strong>{copiadas.origenResumen}</strong>
            </span>
            {idEfectivo && (
              <button
                onClick={() => setPegando(true)}
                className="flex min-h-tap min-w-tap items-center justify-center text-primario dark:text-agua"
                aria-label="Pegar aquí"
                title="Pegar aquí"
              >
                <Clipboard size={18} aria-hidden />
              </button>
            )}
            <button
              onClick={limpiarPortapapelesColumnas}
              className="flex min-h-tap min-w-tap items-center justify-center text-tinta-tenue"
              aria-label="Descartar lo copiado"
              title="Descartar lo copiado"
            >
              <ClipboardX size={18} aria-hidden />
            </button>
          </div>
        )}
      </div>

      {alumnos?.length === 0 ? (
        <div className="p-4">
          <EstadoVacio
            titulo={`${grupo?.nombre} no tiene alumnado`}
            accion={
              <button
                className="btn-primario w-full"
                onClick={() => navegar(`/grupos/${idEfectivo}`)}
              >
                Importar listado
              </button>
            }
          />
        </div>
      ) : visibles.length === 0 ? (
        <div className="p-4">
          <EstadoVacio
            Icono={Table2}
            titulo="Sin columnas en este trimestre"
            descripcion="Añade la primera: número, positivos y negativos, caritas, lista de control, rúbrica o texto."
            accion={
              <button className="btn-primario w-full" onClick={() => setConfigurando('nueva')}>
                <Plus size={18} aria-hidden />
                Nueva columna
              </button>
            }
          />
        </div>
      ) : (
        <Rejilla
          alumnos={alumnos ?? []}
          visibles={visibles}
          valores={mapaValores}
          calculos={calculos}
          notasRubrica={notasRubrica}
          contadoresObs={contadoresObs ?? new Map()}
          grupoId={idEfectivo!}
          onConfigurar={setConfigurando}
          onEvaluar={abrirEditor}
          onAplicarGrupo={setAplicando}
          onCambiar={cambiar}
          onBorrar={borrar}
          pie={pieEnRejilla ? pieTrimestre : undefined}
        />
      )}

      {!pieEnRejilla && pieTrimestre}

      {hojaNuevoGrupo}

      {idEfectivo && (
        <HojaEquipos
          abierta={viendoEquipos}
          grupoId={idEfectivo}
          hayAlumnado={!!alumnos?.length}
          onCerrar={() => setViendoEquipos(false)}
        />
      )}

      <HojaPesosTrimestre
        abierta={repartiendo}
        grupo={grupo}
        trimestre={trimestre}
        onCerrar={() => setRepartiendo(false)}
      />

      <HojaVistaRejilla abierta={vistaAbierta} onCerrar={() => setVistaAbierta(false)} />

      <HojaColumna
        estado={configurando}
        grupo={grupo}
        trimestre={trimestre}
        onCerrar={() => setConfigurando(null)}
        onAplicarGrupo={(c) => {
          setConfigurando(null)
          setAplicando(c)
        }}
      />

      <HojaAplicarGrupo
        columna={aplicando}
        alumnos={alumnos ?? []}
        valores={mapaValores}
        onCerrar={() => setAplicando(null)}
      />

      {evaluando && (
        <EditorColumna
          columna={evaluando.columna}
          alumnos={alumnos ?? []}
          indice={evaluando.indice}
          valores={mapaValores}
          onIndice={(indice) => setEvaluando({ ...evaluando, indice })}
          onColumna={(delta) => {
            const vecina = columnaVecina(visibles, evaluando.columna.id, delta)
            if (vecina) setEvaluando({ columna: vecina, indice: evaluando.indice })
            return !!vecina
          }}
          onCerrar={() => setEvaluando(null)}
        />
      )}

      {tablaRubrica && (
        <TablaRubrica
          columna={tablaRubrica.columna}
          rubrica={
            tablaRubrica.columna.rubricaId
              ? mapaRubricas.get(tablaRubrica.columna.rubricaId)
              : undefined
          }
          filas={filasRubrica?.get(tablaRubrica.columna.id) ?? []}
          alumnoInicial={tablaRubrica.alumnoId}
          alumnos={alumnos ?? []}
          valores={mapaValores}
          onCambiar={cambiar}
          onCerrar={() => setTablaRubrica(null)}
        />
      )}

      {pegando && idEfectivo && grupo && copiadas && (
        <HojaPegarColumnas
          copiadas={copiadas}
          grupo={grupo}
          trimestre={trimestre}
          onCerrar={() => setPegando(false)}
        />
      )}
    </div>
  )
}

/**
 * Menú desplegable de acciones de configuración del Cuaderno (crear columna,
 * copiar estructura, pesos, vista de la rejilla): apiladas aparte de Pasar
 * lista y Alumno aleatorio, que son de cada clase y quedan siempre a la
 * vista. Mismo patrón de desplegable anclado que `SelectorGrupo`.
 */
function MenuAcciones({
  acciones,
}: {
  acciones: { etiqueta: string; Icono: typeof Plus; onClick: () => void }[]
}) {
  const [abierto, setAbierto] = useState(false)
  const contenedorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    const alPulsarFuera = (e: MouseEvent) => {
      if (!contenedorRef.current?.contains(e.target as Node)) setAbierto(false)
    }
    const alPulsarTecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false)
    window.addEventListener('mousedown', alPulsarFuera)
    window.addEventListener('keydown', alPulsarTecla)
    return () => {
      window.removeEventListener('mousedown', alPulsarFuera)
      window.removeEventListener('keydown', alPulsarTecla)
    }
  }, [abierto])

  return (
    <div ref={contenedorRef} className="relative shrink-0">
      <button
        type="button"
        className="btn-suave shrink-0 px-3 sm:px-4"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierto}
      >
        <SlidersHorizontal size={18} aria-hidden />
        Acciones
        <ChevronDown
          size={16}
          className={'transition-transform ' + (abierto ? 'rotate-180' : '')}
          aria-hidden
        />
      </button>

      {abierto && (
        <ul
          role="menu"
          aria-label="Acciones del cuaderno"
          className="absolute left-0 top-full z-hoja mt-1 w-64 space-y-0.5 rounded-contenedor border border-borde bg-superficie p-1.5 shadow-xl dark:border-noche-borde dark:bg-noche-superficie"
        >
          {acciones.map(({ etiqueta, Icono, onClick }) => (
            <li key={etiqueta} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAbierto(false)
                  onClick()
                }}
                className="flex min-h-tap w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-semibold transition hover:bg-agua-claro dark:hover:bg-noche-elevada"
              >
                <Icono size={18} className="shrink-0 text-primario dark:text-agua" aria-hidden />
                {etiqueta}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * El punto de color de las etiquetas de un alumno.
 *
 * VIVE AQUÍ DENTRO A PROPÓSITO, y no en `src/components/`: la regla es que las
 * etiquetas de alumnado solo se pintan en las vistas de gestión del maestro
 * —nunca en el pase de lista, ni en las herramientas de aula, ni en nada
 * proyectable—, y esa condición tiene que ser física, no una prop opcional que
 * otra vista pueda activar por descuido. La ficha del grupo pinta el mismo
 * punto con su propia copia, por ese mismo motivo.
 * `lib/etiquetasAlumno.test.ts` comprueba quién puede mencionarlo.
 *
 * Punto de color MÁS abreviatura: el color no es nunca el único portador del
 * significado —dos colores parecidos se confunden de un vistazo, y por eso
 * `paleta.test.ts` verifica la paleta bajo protanopia y deuteranopia—. El
 * nombre completo va en `title` y en `aria-label`, y al pulsarlo sale en el
 * aviso de abajo.
 */
/**
 * Nivel motriz en la columna de nombres. Igual que el punto de etiquetas: vive
 * AQUÍ y no en `components/`, para que ninguna otra vista pueda montarlo por
 * descuido —el control compartido de `components/SelectorNivelMotriz` es el
 * EDITOR, que es otra cosa—. `lib/etiquetasAlumno.test.ts` vigila quién puede
 * nombrarlo, y las vistas proyectables no están en esa lista.
 *
 * Un tono neutro para los cinco niveles, no una escala de color: pintar el 1
 * en rojo y el 5 en verde es poner una nota a un niño en la pantalla. El
 * número dice poco por sí solo, así que el rótulo en llano va en `title`, en
 * `aria-label` y en el aviso al pulsarlo.
 *
 * Sin valorar no pinta nada: la ausencia es un estado real, no un cero.
 */
function NivelMotrizDelAlumno({ alumno }: { alumno: Alumno }) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const nivel = alumno.nivelMotriz
  if (!nivel) return null

  const rotulo = etiquetaNivelMotriz(nivel)
  return (
    <button
      type="button"
      onClick={() => mostrarAviso(`Nivel motriz ${nivel}: ${rotulo}`)}
      title={`Nivel motriz ${nivel}: ${rotulo}`}
      aria-label={`Nivel motriz ${nivel}: ${rotulo}`}
      // Exenta de los 44 px: insignia de 18 px pegada al nombre; ampliarla
      // taparía el botón de la ficha, donde el nivel también se ve.
      data-tactil-exento="nivel motriz"
      // Escritorio: 12 px y tinta plena (AA); el móvil conserva su insignia.
      className="cifra flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-borde text-xs font-bold leading-none text-tinta dark:border-noche-borde dark:text-noche-texto lg:h-5 lg:w-5"
    >
      {nivel}
    </button>
  )
}

function PuntoEtiquetas({
  alumno,
  catalogo,
}: {
  alumno: Alumno
  catalogo: EtiquetaAlumno[]
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const puestas = etiquetasPuestasDe(alumno, catalogo)
  if (puestas.length === 0) return null

  return (
    <>
    <PuntosEtiquetasCompactos alumno={alumno} puestas={puestas} />
    {/* Escritorio: el formato de siempre. En móvil, los puntos compactos. */}
    <span className="hidden shrink-0 items-center gap-1 lg:flex">
      {puestas.map(({ etiqueta: e, caducada }) => {
        const Icono = iconoDe(e.icono)
        // El icono ya es un portador de significado que no es el color, así
        // que en la rejilla basta con él: la abreviatura al lado multiplicaba
        // el ancho de la columna de nombres, que aquí es espacio caro —es la
        // columna congelada, y lo que ocupa se lo quita a las notas—. El
        // nombre entero sigue en `title`, en `aria-label` y en el aviso al
        // pulsarlo, y las demás vistas la siguen pintando.
        const soloIcono = Icono && !caducada
        return (
          <button
            key={e.id}
            type="button"
            onClick={() => mostrarAviso(caducada ? `${e.nombre} · caducada` : e.nombre)}
            title={caducada ? `${e.nombre} (caducada)` : e.nombre}
            aria-label={`Etiqueta ${e.nombre}${caducada ? ', caducada' : ''}`}
            style={variablesColor(e.colorId)}
            className={
              'flex shrink-0 items-center gap-1 rounded-full leading-none ' +
              (soloIcono
                ? ''
                : 'border border-borde px-1.5 py-0.5 text-xs font-bold dark:border-noche-borde ') +
              // Caducada: atenuada Y tachada. La opacidad sola no se ve al sol.
              // Por eso una caducada NUNCA es solo icono: sin texto no hay qué
              // tachar, y la atenuación se quedaría sola.
              (caducada ? 'opacity-50 line-through' : '')
            }
          >
            {Icono ? (
              <span
                className={
                  'color-dato flex shrink-0 items-center justify-center rounded-full ' +
                  (soloIcono ? 'h-[18px] w-[18px]' : 'h-3.5 w-3.5')
                }
                aria-hidden
              >
                <Icono size={soloIcono ? 11 : 9} strokeWidth={3} className="color-dato-marca" />
              </span>
            ) : (
              <span className="color-dato h-2 w-2 shrink-0 rounded-full" aria-hidden />
            )}
            {!soloIcono && e.abreviatura}
          </button>
        )
      })}
    </span>
    </>
  )
}

/** Cuántas marcas caben apiladas en la altura de la fila sin estirarla. */
const MARCAS_VISIBLES = 2

/**
 * Etiquetas del Cuaderno en MÓVIL: solo marcas de color, apiladas en vertical
 * dentro de un ancho fijo, para que la columna congelada no se ensanche y le
 * quite sitio a las notas. Hasta dos marcas; con más, un guion mínimo debajo.
 * Una etiqueta con icono (Lesionado…) pinta el icono reducido en vez del punto.
 *
 * Sin texto, el color deja de ir acompañado a la vista, así que el nombre no
 * se puede quedar escondido: va en `aria-label` y, al pulsar, en una hoja con
 * la lista completa —sin salir del Cuaderno—.
 */
function PuntosEtiquetasCompactos({
  alumno,
  puestas,
}: {
  alumno: Alumno
  puestas: ReturnType<typeof etiquetasPuestasDe>
}) {
  const [abierta, setAbierta] = useState(false)
  const nombres = puestas
    .map(({ etiqueta: e, caducada }) => (caducada ? `${e.nombre} (caducada)` : e.nombre))
    .join(', ')

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierta(true)}
        aria-label={`Etiquetas: ${nombres}`}
        title={nombres}
        // FUERA DEL FLUJO, sobre el relleno izquierdo de la celda (`px-2`, 8 px):
        // en el flujo, por estrechas que fueran, las marcas sumaban su ancho al
        // del nombre más largo, y la columna —que en una tabla crece hasta su
        // contenido— se ensanchaba igual. La celda es `sticky`, así que es ella
        // el bloque contenedor. Alta como la fila entera: esa es la zona de toque.
        // Exento de los 44 px: es una tira de 8 px junto al nombre y ampliarla
        // taparía el botón de la ficha. Su información está también en la ficha.
        data-tactil-exento="puntos de etiqueta"
        className="absolute inset-y-0 left-0 flex w-2 flex-col items-center justify-center gap-0.5 lg:hidden"
      >
        {puestas.slice(0, MARCAS_VISIBLES).map(({ etiqueta: e, caducada }) => {
          const Icono = iconoDe(e.icono)
          return Icono ? (
            <span
              key={e.id}
              style={variablesColor(e.colorId)}
              className={
                'color-dato flex h-2 w-2 shrink-0 items-center justify-center rounded-full ' +
                (caducada ? 'opacity-50' : '')
              }
              aria-hidden
            >
              <Icono size={7} strokeWidth={3} className="color-dato-marca" />
            </span>
          ) : (
            <span
              key={e.id}
              style={variablesColor(e.colorId)}
              className={'color-dato h-2 w-2 shrink-0 rounded-full ' + (caducada ? 'opacity-50' : '')}
              aria-hidden
            />
          )
        })}
        {puestas.length > MARCAS_VISIBLES && (
          <span className="h-0.5 w-2 shrink-0 rounded-full bg-tinta-tenue dark:bg-noche-suave" aria-hidden />
        )}
      </button>

      <Hoja
        abierta={abierta}
        titulo={`Etiquetas de ${alumno.alias || alumno.nombre}`}
        onCerrar={() => setAbierta(false)}
      >
        <ul className="space-y-2">
          {puestas.map(({ etiqueta: e, caducada }) => {
            const Icono = iconoDe(e.icono)
            return (
              <li
                key={e.id}
                style={variablesColor(e.colorId)}
                className={'tarjeta flex items-center gap-3 py-2 ' + (caducada ? 'opacity-60' : '')}
              >
                <span
                  className="color-dato flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                  aria-hidden
                >
                  {Icono && <Icono size={14} strokeWidth={3} className="color-dato-marca" />}
                </span>
                <span className={'min-w-0 flex-1 font-semibold ' + (caducada ? 'line-through' : '')}>
                  {e.nombre}
                </span>
                <span className="shrink-0 rounded-full border border-borde px-2 py-0.5 text-xs font-bold dark:border-noche-borde">
                  {e.abreviatura}
                </span>
                {caducada && <span className="shrink-0 text-xs texto-suave">caducada</span>}
              </li>
            )
          })}
        </ul>
      </Hoja>
    </>
  )
}

/**
 * Cabecera de una columna. Toque → configurar; pulsación larga → aplicar un
 * valor a todo el grupo (solo en los tipos que lo admiten). Es su propio
 * componente porque la pulsación larga es un hook y no puede vivir en un `.map`.
 */
function CabeceraColumna({
  columna,
  onConfigurar,
  onAplicarGrupo,
}: {
  columna: Columna
  onConfigurar: (c: Columna) => void
  onAplicarGrupo: (c: Columna) => void
}) {
  const aplicable = TIPOS_APLICABLES_GRUPO.includes(columna.tipo)
  const larga = usePulsacionLarga(() => onAplicarGrupo(columna))

  return (
    <th
      scope="col"
      // En apaisado la columna baja a 64 px y el relleno se aprieta: son ~15 px
      // por columna, que en una pantalla girada es una columna entera más
      // visible sin tener que arrastrar la rejilla de lado.
      //
      // El contador va aún más estrecho: en su celda solo cabe —y solo hay que
      // leer— un número, así que robar ancho al resto de la rejilla no tiene
      // sentido.
      //
      // Escritorio (Bloque F3): mínimo por tipo, y lo que sobre se reparte
      // (la tabla llena el ancho). La rúbrica lleva más: su celda pinta nota y
      // recuento de criterios.
      className={
        (columna.tipo === 'contador'
          ? 'min-w-[52px] apaisado:min-w-[46px] lg:min-w-[72px] '
          : columna.tipo === 'positivo_negativo'
            ? 'min-w-[76px] apaisado:min-w-[64px] lg:min-w-[72px] '
            : columna.tipo === 'rubrica'
              ? 'min-w-[76px] apaisado:min-w-[64px] lg:min-w-[104px] '
              : 'min-w-[76px] apaisado:min-w-[64px] lg:min-w-[88px] ') +
        'border-b-2 border-r border-borde bg-agua-claro p-0 dark:border-noche-borde dark:bg-noche-elevada sticky top-0 z-[2]'
      }
    >
      <button
        className="flex h-full w-full flex-col items-center gap-0.5 px-2 py-2 apaisado:px-1 apaisado:py-1"
        {...(aplicable ? larga.props : {})}
        onClick={() => {
          // Tras la pulsación larga, el click también dispara: se ignora para no
          // abrir la configuración encima de la hoja de «aplicar a todo».
          if (aplicable && larga.fueLargo.current) return
          onConfigurar(columna)
        }}
        title={columna.titulo}
      >
        <span className="line-clamp-2 text-xs font-bold leading-tight text-primario-oscuro dark:text-agua">
          {columna.titulo}
        </span>
        <Settings2 size={12} className="text-tinta-suave" aria-hidden />
      </button>
    </th>
  )
}

/**
 * Rejilla táctil. La columna de alumnos va congelada a la izquierda con
 * `position: sticky`, que es lo que permite evaluar en el móvil sin perder de
 * vista de quién es cada fila.
 */
function Rejilla({
  alumnos,
  visibles,
  valores,
  calculos,
  notasRubrica,
  contadoresObs,
  grupoId,
  onConfigurar,
  onEvaluar,
  onAplicarGrupo,
  onCambiar,
  onBorrar,
  pie,
}: {
  /**
   * Escritorio (Bloque F3): lo que va bajo la tabla DENTRO de su scroll, que
   * ahí es el único de la vista. Fijado a la izquierda y con el ancho visible,
   * para que el scroll horizontal de la tabla no lo arrastre.
   */
  pie?: ReactNode
  alumnos: Alumno[]
  visibles: Columna[]
  valores: Map<string, import('../db/types').ValorCelda>
  calculos: Map<string, ResultadoCalculo>
  notasRubrica: Map<string, ResultadoCalculo>
  contadoresObs: Map<string, ContadorSigno>
  grupoId: string
  onConfigurar: (c: Columna) => void
  /** `indice` = fila tocada, para que el recorrido empiece en ese alumno. */
  onEvaluar: (c: Columna, indice: number) => void
  /** Long-press en la cabecera: aplicar un valor a toda la columna. */
  onAplicarGrupo: (c: Columna) => void
  onCambiar: (
    columna: Columna,
    alumnoId: string,
    cambios: Parameters<typeof guardarValor>[2],
  ) => Promise<() => Promise<void>>
  /** Borra la celda entera (vuelve a «sin registro»), no la pone a 0. */
  onBorrar: (columna: Columna, alumnoId: string) => Promise<() => Promise<void>>
}) {
  // Los botones +/− abren la hoja de observación (M4) con el signo ya elegido,
  // para poder escoger tipo y escribir el texto — no suman en el acto.
  const [observando, setObservando] = useState<{
    alumno: Alumno
    signo: SignoObservacion
  } | null>(null)
  const config = useConfig()
  const esEscritorio = useEsEscritorio()
  // En escritorio el nombre no baja de 180 px: hay sitio, y truncarlo obliga
  // a abrir la ficha para saber de quién es la fila.
  // Más lo que ocupa «Nº», propio de cada viewport: el nombre conserva su sitio.
  const anchoColumnaAlumno = esEscritorio
    ? Math.max(180, ANCHO_COLUMNA_ALUMNO_PX[config.anchoColumnaAlumno]) + DISPOSICION.cuadernoNumero.escritorioPx
    : ANCHO_COLUMNA_ALUMNO_PX[config.anchoColumnaAlumno] + DISPOSICION.cuadernoNumero.movilPx
  // El catálogo se lee aquí, no en la celda: son 25 filas y una consulta por
  // fila sobraría entera.
  const catalogoEtiquetas = useLiveQuery(() => leerEtiquetas(), []) ?? []
  const etiquetasVisibles = useEtiquetasVisibles((e) => e.visibles)

  // ——— «Ir a su fila» desde el sorteo (`store/filaCuaderno.ts`) ———
  // Sitúa la fila, la resalta unos segundos y deja el foco en su primera celda
  // editable. No abre nada: califica el maestro. Se atiende cuando la fila ya está pintada, así sirve igual
  // llegando desde otra pantalla que con el Cuaderno ya abierto.
  const filaPedida = useFilaCuaderno((s) => s.pendiente)
  const filaPedidaEn = useFilaCuaderno((s) => s.pedidaEn)
  const filaAtendida = useFilaCuaderno((s) => s.atendida)
  const [resaltada, setResaltada] = useState<string | null>(null)
  const contenedorRef = useRef<HTMLDivElement>(null)
  // El apagado del resaltado vive en un ref, NO en la limpieza del efecto: al
  // marcar la petición como atendida el efecto se vuelve a ejecutar, y esa
  // limpieza cancelaría el apagado y dejaría la fila marcada para siempre.
  // Ancho visible del contenedor (sin su relleno): el del pie fijado.
  const [anchoVisible, setAnchoVisible] = useState<number | null>(null)
  const hayPie = !!pie
  useEffect(() => {
    const cont = contenedorRef.current
    if (!hayPie || !cont) return
    const medir = () => {
      const cs = getComputedStyle(cont)
      setAnchoVisible(cont.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(cont)
    return () => ro.disconnect()
  }, [hayPie])
  const apagarResaltado = useRef<(() => void) | null>(null)
  useEffect(() => () => apagarResaltado.current?.(), [])
  useEffect(() => {
    const decision = decidirPeticion(filaPedida, filaPedidaEn, alumnos.map((a) => a.id))
    if (decision === 'descartar') filaAtendida()
    if (decision !== 'situar' || !filaPedida) return
    filaAtendida()
    const fila = contenedorRef.current?.querySelector<HTMLElement>(`tr[data-alumno="${filaPedida}"]`)
    const cont = contenedorRef.current
    if (fila && cont) {
      // Se mueve el eje vertical; el horizontal solo si la celda que recibe el
      // foco quedara fuera. `scrollIntoView` movería siempre los dos.
      const cabecera = cont.querySelector('thead')?.getBoundingClientRect().height ?? 0
      const f = fila.getBoundingClientRect()
      const c = cont.getBoundingClientRect()
      const fuera = f.top < c.top + cabecera || f.bottom > c.bottom
      if (fuera) {
        const hueco = c.height - cabecera - f.height
        // De golpe: un desplazamiento suave se interrumpe con el de la página.
        cont.scrollTo({ top: cont.scrollTop + (f.top - c.top) - cabecera - hueco / 2 })
      }
      // La página también: la rejilla cabe entera entre la Cabecera y la barra
      // inferior solo cuando su borde de arriba toca la Cabecera. Con menos,
      // las últimas filas quedan debajo de la barra.
      cont.scrollIntoView({ block: 'start' })
      // Las columnas de cálculo no tienen botón: no son editables.
      const celda = fila.querySelector<HTMLElement>('td[data-celda] button')
      if (celda) {
        celda.focus({ preventScroll: true })
        const fija = fila.querySelector('th')?.getBoundingClientRect().width ?? 0
        const x = celda.getBoundingClientRect()
        const izquierda = cont.getBoundingClientRect().left + fija
        if (x.left < izquierda || x.right > cont.getBoundingClientRect().right)
          cont.scrollLeft += x.left - izquierda
      }
    }
    apagarResaltado.current?.()
    apagarResaltado.current = resaltarDurante(filaPedida, setResaltada)
  }, [filaPedida, filaPedidaEn, alumnos, filaAtendida])

  // ——— Notas de celda (`NotaCelda`) ———
  // Una consulta para toda la rejilla, como los valores. Solo se pintan aquí.
  const idsVisibles = visibles.map((c) => c.id).join(',')
  const notasCelda =
    useLiveQuery(() => notasDeColumnas(idsVisibles ? idsVisibles.split(',') : []), [idsVisibles]) ??
    new Map()
  const [notaAbierta, setNotaAbierta] = useState<CeldaNota | null>(null)
  const [menuNota, setMenuNota] = useState<(CeldaNota & { x: number; y: number }) | null>(null)
  // Un solo controlador para toda la rejilla, por delegación: cada `<td>` de
  // celda lleva `data-celda` y se resuelve al vuelo.
  const gesto = useMemo(
    () =>
      crearGestoCelda<CeldaNota>({
        onNota: setNotaAbierta,
        onMenu: (celda, x, y) => setMenuNota({ ...celda, x, y }),
      }),
    [],
  )
  const celdaDe = (objetivo: EventTarget): CeldaNota | null => {
    const td = (objetivo as Element).closest?.('td[data-celda]')
    const [columnaId, alumnoId] = (td?.getAttribute('data-celda') ?? '').split('|')
    const columna = visibles.find((c) => c.id === columnaId)
    const alumno = alumnos.find((a) => a.id === alumnoId)
    return columna && alumno ? { columna, alumno } : null
  }

  return (
    // La rejilla hace scroll propio en los dos ejes y en todos los tamaños: un
    // `sticky` se pega al contenedor con scroll más cercano, y con
    // `overflow-x-auto` ese es este, no la página. Su alto (`rejilla-desplazable`)
    // cabe entero entre la Cabecera y la barra inferior, así la fila de títulos
    // nunca queda debajo de ninguna de las dos.
    <div ref={contenedorRef} className="carril-fab-derecha rejilla-desplazable">
      {/* Escritorio: si sobra ancho, la tabla lo llena y lo reparte entre
          columnas; si falta, su ancho mínimo manda y aparece el scroll. */}
      <table className="w-max border-separate border-spacing-0 lg:w-full lg:min-w-max">
        <caption className="sr-only">Cuaderno de notas: alumnos por columnas de evaluación</caption>
        <thead>
          <tr>
            <th
              // Esquina: fija en los dos ejes y por encima de títulos y nombres.
              className="sticky left-0 top-0 z-[3] border-b-2 border-r border-borde bg-agua-claro px-2 py-2 text-left text-xs font-bold text-primario-oscuro dark:border-noche-borde dark:bg-noche-elevada dark:text-agua"
              style={{ minWidth: anchoColumnaAlumno, width: anchoColumnaAlumno }}
              scope="col"
            >
              <span className="flex items-center gap-1">
                <span
                  className={`cifra shrink-0 text-center ${DISPOSICION.cuadernoNumero.movil} ${DISPOSICION.cuadernoNumero.escritorio}`}
                  aria-label="Número de lista"
                >
                  Nº
                </span>
                Alumno
              </span>
            </th>
            {visibles.map((columna) => (
              <CabeceraColumna
                key={columna.id}
                columna={columna}
                onConfigurar={onConfigurar}
                onAplicarGrupo={onAplicarGrupo}
              />
            ))}
          </tr>
        </thead>

        <tbody
          onPointerDown={(e) => {
            const celda = celdaDe(e.target)
            if (celda) gesto.abajo(celda, { pointerType: e.pointerType, button: e.button, x: e.clientX, y: e.clientY })
          }}
          onPointerMove={(e) => gesto.mover({ x: e.clientX, y: e.clientY })}
          onPointerUp={() => gesto.soltar()}
          onPointerCancel={() => gesto.soltar()}
          onContextMenu={(e) => {
            const celda = celdaDe(e.target)
            if (celda && gesto.menuContextual(celda, e.clientX, e.clientY)) e.preventDefault()
          }}
          onClickCapture={(e) => {
            if (gesto.click()) {
              e.preventDefault()
              e.stopPropagation()
            }
          }}
        >
          {alumnos.map((a, fila) => {
            const nombre = a.alias || a.nombre
            const contador = contadoresObs.get(a.id)
            return (
            <tr
              key={a.id}
              data-alumno={a.id}
              data-resaltada={resaltada === a.id || undefined}
              // El resaltado entra de golpe y se desvanece con la transición al
              // quitarse: localizarla de un vistazo, sin dejarla marcada.
              // `fila-obs`: con ratón, los +/− de observación salen al pasar
              // por la fila o al enfocarla (index.css).
              className={
                'fila-obs transition-colors duration-1000 ' +
                (resaltada === a.id
                  ? // El foco puesto por código no activa `focus-visible` tras un clic.
                    'bg-primario/15 [&_td_button:focus]:ring-4 [&_td_button:focus]:ring-inset [&_td_button:focus]:ring-primario/60'
                  : fila % 2 ? 'bg-agua-claro/30 dark:bg-noche-elevada/30' : '')
              }
            >
              <th
                scope="row"
                className={
                  'sticky left-0 z-[1] border-b border-r border-borde px-2 py-1.5 text-left text-sm font-semibold transition-colors duration-1000 dark:border-noche-borde ' +
                  (resaltada === a.id
                    ? // La columna fija tiene que ser opaca: superficie + una capa del acento.
                      'bg-superficie shadow-[inset_4px_0_0_rgb(var(--primary)),inset_0_0_0_999px_rgb(var(--primary)/0.15)] dark:bg-noche-superficie'
                    : fila % 2
                      ? 'bg-sup-fila'
                      : 'bg-superficie dark:bg-noche-superficie')
                }
                style={{ minWidth: anchoColumnaAlumno, width: anchoColumnaAlumno }}
                // Teclado: con el foco en la fila del nombre, «+» y «−» hacen
                // lo mismo que sus botones (abren la observación con el signo).
                onKeyDown={(e) => {
                  if (e.ctrlKey || e.metaKey || e.altKey) return
                  const signo = e.key === '+' ? '+' : e.key === '-' || e.key === '−' ? '-' : null
                  if (!signo) return
                  e.preventDefault()
                  setObservando({ alumno: a, signo })
                }}
              >
                {/* `w-0 min-w-full`: el contenido no aporta ancho mínimo a la
                    columna y luego llena la celda. Sin ello, en una tabla de
                    ancho automático el nombre largo empujaba la columna fija
                    más allá del ancho elegido (282 px en vez de 220 en móvil)
                    y el `truncate` del botón no llegaba a recortar nada. */}
                <div className="flex w-0 min-w-full items-center gap-1">
                  <span
                    className={`cifra shrink-0 text-center text-xs font-bold texto-suave ${DISPOSICION.cuadernoNumero.movil} ${DISPOSICION.cuadernoNumero.escritorio}`}
                  >
                    {a.numeroLista ?? ''}
                  </span>
                  {etiquetasVisibles && <NivelMotrizDelAlumno alumno={a} />}
                  {etiquetasVisibles && <PuntoEtiquetas alumno={a} catalogo={catalogoEtiquetas} />}
                  <button
                    className={
                      'min-h-11 min-w-0 flex-1 truncate text-left underline-offset-2 active:underline' +
                      (resaltada === a.id ? ' font-extrabold' : '')
                    }
                    onClick={() => navegar(`/alumnos/${a.id}`)}
                    aria-label={`Abrir ficha de ${formatearNombre(a, config.formatoNombre)}`}
                  >
                    {formatearNombre(a, config.formatoNombre)}
                  </button>
                  <button
                    onClick={() => setObservando({ alumno: a, signo: '+' })}
                    className="tap-44 boton-obs flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-lima/20 text-lima-oscuro transition active:scale-95 dark:text-lima"
                    aria-label={`Observación positiva para ${nombre}`}
                  >
                    <Plus size={16} strokeWidth={3} aria-hidden />
                  </button>
                  <button
                    onClick={() => setObservando({ alumno: a, signo: '-' })}
                    className="tap-44 boton-obs flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-acento/15 text-acento transition active:scale-95"
                    aria-label={`Observación negativa para ${nombre}`}
                  >
                    <Minus size={16} strokeWidth={3} aria-hidden />
                  </button>
                </div>
                {contador && (contador.positivos > 0 || contador.negativos > 0) && (
                  <div className="cifra mt-0.5 flex items-center gap-1.5 text-xs font-bold">
                    {contador.positivos > 0 && (
                      <span className="text-lima-oscuro dark:text-lima">+{contador.positivos}</span>
                    )}
                    {contador.negativos > 0 && (
                      <span className="text-acento lg:dark:text-acento-claro">−{contador.negativos}</span>
                    )}
                  </div>
                )}
              </th>

              {visibles.map((columna) => (
                <td
                  key={`${columna.id}-${a.id}`}
                  data-celda={claveCelda(columna.id, a.id)}
                  // `relative` solo para anclar la marca de nota; la pulsación
                  // larga no debe abrir la lupa ni seleccionar texto en iOS/Android.
                  className="relative select-none border-b border-r border-borde p-0 dark:border-noche-borde"
                  style={{ WebkitTouchCallout: 'none' }}
                >
                  {notasCelda.has(claveCelda(columna.id, a.id)) && <MarcaNota />}
                  <Celda
                    columna={columna}
                    alumno={a}
                    valor={valores.get(`${columna.id}|${a.id}`)}
                    calculado={
                      columna.tipo === 'calculo'
                        ? calculos.get(`${columna.id}|${a.id}`)
                        : columna.tipo === 'rubrica'
                          ? notasRubrica.get(`${columna.id}|${a.id}`)
                          : undefined
                    }
                    // Escritura optimista sin aviso (§7): un toque suelto no
                    // necesita confirmación, igual que en el pase de lista.
                    onCambiar={(cambios) => void onCambiar(columna, a.id, cambios)}
                    onBorrar={() => void onBorrar(columna, a.id)}
                    onAbrirEditor={() => onEvaluar(columna, fila)}
                  />
                </td>
              ))}
            </tr>
            )
          })}
        </tbody>
      </table>

      {pie && (
        <div className="sticky left-0" style={{ width: anchoVisible ?? undefined }}>
          {pie}
        </div>
      )}

      <HojaObservacion
        abierta={!!observando}
        grupoId={grupoId}
        alumno={observando?.alumno}
        signoInicial={observando?.signo}
        onCerrar={() => setObservando(null)}
      />

      <HojaNotaCelda celda={notaAbierta} onCerrar={() => setNotaAbierta(null)} />
      <MenuNotaCelda
        menu={menuNota}
        tieneNota={!!menuNota && notasCelda.has(claveCelda(menuNota.columna.id, menuNota.alumno.id))}
        onEditar={setNotaAbierta}
        onCerrar={() => setMenuNota(null)}
      />
    </div>
  )
}

const OPCIONES_FORMATO_NOMBRE: { valor: FormatoNombre; etiqueta: string }[] = [
  { valor: 'apellidos-nombre', etiqueta: 'Apellidos, Nombre' },
  { valor: 'nombre-apellidos', etiqueta: 'Nombre Apellidos' },
  { valor: 'solo-nombre', etiqueta: 'Solo Nombre' },
]

const OPCIONES_ANCHO_COLUMNA: { valor: AnchoColumnaAlumno; etiqueta: string }[] = [
  { valor: 'estrecha', etiqueta: 'Estrecha' },
  { valor: 'media', etiqueta: 'Media' },
  { valor: 'ancha', etiqueta: 'Ancha' },
]

/** Preferencias de la rejilla (§ Bloque 4): formato del nombre y ancho de la columna congelada. */
function HojaVistaRejilla({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  const config = useConfig()

  return (
    <Hoja abierta={abierta} titulo="Vista de la rejilla" onCerrar={onCerrar}>
      <div className="space-y-4">
        <div>
          <span className="etiqueta">Nombre del alumnado</span>
          <div className="space-y-2">
            {OPCIONES_FORMATO_NOMBRE.map((o) => (
              <button
                key={o.valor}
                onClick={() => void guardarConfig({ formatoNombre: o.valor })}
                className={
                  'w-full rounded-xl border p-3 text-left ' +
                  (config.formatoNombre === o.valor
                    ? 'border-primario bg-primario/10'
                    : 'border-borde dark:border-noche-borde')
                }
              >
                {o.etiqueta}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="etiqueta">Ancho de la columna de alumnado</span>
          <div className="grid grid-cols-3 gap-2">
            {OPCIONES_ANCHO_COLUMNA.map((o) => (
              <button
                key={o.valor}
                onClick={() => void guardarConfig({ anchoColumnaAlumno: o.valor })}
                className={(config.anchoColumnaAlumno === o.valor ? 'btn-primario' : 'btn-suave') + ' px-0'}
              >
                {o.etiqueta}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Hoja>
  )
}

/** Motivos del log del motor, en español y en una línea. */
const EXPLICACION: Record<MotivoExclusion, string> = {
  sin_unidad: 'sin unidad asignada',
  tipo_no_califica: 'no da nota',
  es_calculo: 'es una columna de cálculo',
  unidad_no_computa: 'la unidad no cuenta para la nota',
  unidad_sin_trimestre: 'la unidad no tiene trimestre',
  unidad_sin_instrumentos: 'la unidad no tiene ningún instrumento que dé nota',
  sin_evidencia: 'sin evaluar',
  renormalizado: 'pesos reajustados por lo que falta',
  sin_pesos: 'faltan los pesos',
}

/**
 * Nota del trimestre según la Orden 130/2023: instrumento → unidad → trimestre,
 * con su conversión oficial.
 *
 * Es la nota buena, la que se traslada a Raíces, y por eso enseña también el
 * porqué: qué unidad ha aportado cuánto y qué se ha quedado fuera. Una nota que
 * sale de descartar cosas sin evidencia tiene que poder explicarse delante de
 * quien pregunte.
 */
function NotaDelTrimestre({
  grupoId,
  trimestre,
  alumnos,
  onRepartir,
}: {
  grupoId: string
  trimestre: Trimestre
  alumnos: Alumno[]
  onRepartir: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [detalle, setDetalle] = useState<string | null>(null)
  const config = useConfig()

  // Depende de columnas, filas, valores y unidades: se observan las cuatro
  // tablas para que la nota se rehaga sola al tocar cualquier cosa.
  const notas = useLiveQuery(async () => {
    await Promise.all([db.columnas.count(), db.filas.count(), db.valores.count(), db.unidades.count()])
    return calificarGrupo(grupoId, trimestre)
  }, [grupoId, trimestre])

  if (!notas || alumnos.length === 0) return null
  const hayAlguna = [...notas.values()].some((r) => r.nota !== null)

  return (
    <div className="mt-4 px-4 pb-2">
      <button className="desplegable w-full" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        <span className="flex-1 text-left text-sm font-bold">
          Nota del {trimestre}.º trimestre
        </span>
        <ChevronDown
          size={18}
          className={'shrink-0 transition-transform ' + (abierto ? 'rotate-180' : '')}
          aria-hidden
        />
      </button>

      {abierto && (
        <div className="tarjeta mt-3 py-3">
          <h3 className="text-base font-bold">Nota del {trimestre}.º trimestre</h3>
          <div className="linea-pista mb-2 mt-1.5" aria-hidden />

          {!hayAlguna && (
            <div className="panel-agua mb-2 text-sm">
              Todavía no sale ninguna nota. Hace falta que las unidades tengan peso en el trimestre
              y que sus instrumentos tengan peso dentro de la unidad.
              <button className="btn-suave mt-2 w-full" onClick={onRepartir}>
                Repartir pesos del trimestre
              </button>
            </div>
          )}

          <ul className="space-y-1">
            {alumnos.map((a) => {
              const res = notas.get(a.id)
              const oficial = res?.nota != null ? notaOficial(res.nota, config.bandaSobre) : null
              const abiertoEste = detalle === a.id
              return (
                <li key={a.id}>
                  <button
                    className="flex w-full items-center gap-2 py-1 text-left text-sm"
                    onClick={() => setDetalle(abiertoEste ? null : a.id)}
                    aria-expanded={abiertoEste}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {formatearNombre(a, config.formatoNombre)}
                    </span>
                    {/* Real → redondeada (oficial), siempre juntas: el decimal
                        real queda trazable para una reclamación (Orden 130,
                        art. 20), sea cual sea el modo de redondeo elegido. */}
                    <span className="cifra text-xs texto-suave">
                      {oficial == null ? '—' : `${oficial.real.toFixed(2)} → ${oficial.redondeada}`}
                    </span>
                    <span className="pildora w-12 justify-center bg-agua-claro px-0 py-0.5 text-xs font-bold text-primario-oscuro dark:bg-noche-elevada dark:text-agua">
                      {oficial?.oficial ?? '—'}
                    </span>
                  </button>

                  {abiertoEste && res && (
                    <div className="mb-1 ml-2 border-l-2 border-agua pl-3 text-xs">
                      {res.porUnidad.map((u) => (
                        <p key={u.udId} className="cifra">
                          {u.titulo}: <strong>{u.nota.toFixed(2)}</strong> × {u.peso} %
                        </p>
                      ))}
                      {res.log.length > 0 && (
                        <ul className="mt-1 texto-suave">
                          {res.log.map((l, i) => (
                            <li key={i}>
                              {l.referencia}: {EXPLICACION[l.motivo]}
                              {l.detalle ? ` (${l.detalle})` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          <ResumenDistribucion
            trimestre={trimestre}
            alumnos={alumnos}
            notas={notas}
            bandaSobre={config.bandaSobre}
          />

          <p className="mt-2 text-xs texto-suave">
            Orden 130/2023: cada instrumento pesa dentro de su unidad y cada unidad dentro del
            trimestre. Lo que no está evaluado se excluye y el resto se reajusta; toca un alumno
            para ver el desglose.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * Recuento del trimestre por banda oficial (§ Bloque 3.3): absoluto y
 * porcentaje. Quien no tiene nota calculable va aparte, en «Sin datos» —
 * nunca como IN, que acusaría de suspenso a quien simplemente no tiene
 * evidencia todavía.
 */
function ResumenDistribucion({
  trimestre,
  alumnos,
  notas,
  bandaSobre,
}: {
  trimestre: Trimestre
  alumnos: Alumno[]
  notas: Map<string, ResultadoTrimestre>
  bandaSobre: BandaSobre
}) {
  const recuento: Record<CalificacionOficial | 'SIN_DATOS', number> = {
    IN: 0,
    SU: 0,
    BI: 0,
    NT: 0,
    SB: 0,
    SIN_DATOS: 0,
  }
  for (const a of alumnos) {
    const res = notas.get(a.id)
    if (res?.nota == null) recuento.SIN_DATOS++
    else recuento[notaOficial(res.nota, bandaSobre).oficial]++
  }

  const total = alumnos.length
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100))

  const bandas: { clave: CalificacionOficial; clase: string }[] = [
    { clave: 'IN', clase: 'bg-acento/15 text-acento' },
    {
      clave: 'SU',
      clase: 'bg-agua-claro text-primario-oscuro dark:bg-noche-elevada dark:text-agua',
    },
    {
      clave: 'BI',
      clase: 'bg-agua-claro text-primario-oscuro dark:bg-noche-elevada dark:text-agua',
    },
    {
      clave: 'NT',
      clase: 'bg-agua-claro text-primario-oscuro dark:bg-noche-elevada dark:text-agua',
    },
    { clave: 'SB', clase: 'bg-lima/20 text-lima-oscuro dark:text-lima' },
  ]

  return (
    <div className="mt-3">
      <p className="etiqueta mb-2">
        Distribución del {trimestre}.º trimestre
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {bandas.map(({ clave, clase }) => (
          <div key={clave} className={'rounded-xl2 p-2.5 text-center ' + clase}>
            <p className="cifra text-xl font-bold">{recuento[clave]}</p>
            <p className="text-xs font-bold">{clave}</p>
            <p className="cifra text-xs">{pct(recuento[clave])}%</p>
          </div>
        ))}
        <div className="rounded-xl2 bg-white p-2.5 text-center text-tinta-tenue dark:bg-noche-superficie">
          <p className="cifra text-xl font-bold">{recuento.SIN_DATOS}</p>
          <p className="text-xs font-bold">Sin datos</p>
          <p className="cifra text-xs">{pct(recuento.SIN_DATOS)}%</p>
        </div>
      </div>
    </div>
  )
}

/**
 * Media simple por unidad, informativa. NO es la nota oficial —esa la calcula
 * `NotaDelTrimestre` con los pesos de la Orden 130— sino el vistazo rápido de
 * «cómo va esta unidad», con todas las columnas valiendo igual.
 */
function MediasPorUnidad({
  columnas,
  alumnos,
  valores,
  rubricas,
  unidades,
}: {
  columnas: Columna[]
  alumnos: Alumno[]
  valores: Map<string, import('../db/types').ValorCelda>
  rubricas: Map<string, Rubrica>
  unidades: import('../db/types').UnidadDidactica[]
}) {
  const [abierto, setAbierto] = useState(false)
  const config = useConfig()
  const grupos = useMemo(() => agruparPorUnidad(columnas), [columnas])

  const conUnidad = [...grupos.entries()].filter(([udId]) => udId !== null)
  if (conUnidad.length === 0 || alumnos.length === 0) return null

  return (
    <div className="mt-2 p-4">
      <button className="desplegable w-full" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        <span className="flex-1 text-left text-sm font-bold">Medias por unidad</span>
        <ChevronDown
          size={18}
          className={'shrink-0 transition-transform ' + (abierto ? 'rotate-180' : '')}
          aria-hidden
        />
      </button>

      {abierto && (
        <div className="mt-3 space-y-3">
          {conUnidad.map(([udId, cols]) => {
            const unidad = unidades.find((u) => u.id === udId)
            return (
              <section key={udId} className="tarjeta py-3">
                <h3 className="text-base font-bold">{unidad?.titulo ?? 'Unidad'}</h3>
                <div className="linea-pista mb-2 mt-1.5" aria-hidden />
                <ul className="space-y-1">
                  {alumnos.map((a) => {
                    const { media, contadas } = mediaDe(cols, valores, a.id, rubricas)
                    return (
                      <li key={a.id} className="flex items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">
                          {formatearNombre(a, config.formatoNombre)}
                        </span>
                        <span className="cifra font-bold">
                          {media == null ? '—' : media.toFixed(1)}
                        </span>
                        <span className="cifra w-16 text-right text-xs texto-suave">
                          {contadas}/{cols.length}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <p className="mt-2 text-xs texto-suave">
                  Media simple sobre 10, con todas las columnas valiendo igual. Es un vistazo, no
                  la nota oficial: esa lleva los pesos de la Orden 130.
                </p>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * Confirmación de pegado de columnas (Bloque 3): valida antes de escribir
 * (etapa compatible + criterios del ciclo destino) y solo entonces muestra el
 * resumen «Se crearán N columnas». Nunca toca `db.valores`: solo estructura.
 */
function HojaPegarColumnas({
  copiadas,
  grupo,
  trimestre,
  onCerrar,
}: {
  copiadas: import('../store/portapapelesColumnas').ColumnasCopiadas
  grupo: Grupo
  trimestre: Trimestre
  onCerrar: () => void
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [validacion, setValidacion] = useState<ResultadoValidacionPegado | null>(null)

  useEffect(() => {
    let cancelado = false
    setValidacion(null)
    void validarPegado(copiadas.columnas, copiadas.etapaOrigen, grupo.etapa, grupo.nivel).then(
      (r) => {
        if (!cancelado) setValidacion(r)
      },
    )
    return () => {
      cancelado = true
    }
  }, [copiadas, grupo.etapa, grupo.nivel])

  async function pegar() {
    const resultado = await pegarColumnas(
      grupo.id,
      trimestre,
      copiadas.columnas,
      copiadas.etapaOrigen,
      grupo.etapa,
      grupo.nivel,
    )
    onCerrar()
    if (resultado.creadas > 0) {
      mostrarAviso(
        `${resultado.creadas} ${resultado.creadas === 1 ? 'columna creada' : 'columnas creadas'}`,
        resultado.deshacer,
      )
    }
  }

  return (
    <Hoja abierta titulo="Pegar columnas" onCerrar={onCerrar}>
      <div className="space-y-4">
        {!validacion ? (
          <p className="text-sm texto-suave">Comprobando…</p>
        ) : !validacion.permitido ? (
          <>
            <p className="text-sm text-acento">{validacion.motivo}</p>
            <button className="btn-suave w-full" onClick={onCerrar}>
              Entendido
            </button>
          </>
        ) : (
          <>
            <div className="panel-agua text-sm">
              {validacion.aPegar.length === 0
                ? 'No queda ninguna columna que se pueda pegar aquí.'
                : `Se ${validacion.aPegar.length === 1 ? 'creará' : 'crearán'} ${validacion.aPegar.length} ${validacion.aPegar.length === 1 ? 'columna' : 'columnas'} en ${grupo.nombre} · ${trimestre}.º trimestre.`}
            </div>

            {validacion.criteriosNoEncajan.length > 0 && (
              <div className="rounded-xl2 border border-acento/30 bg-acento/5 p-3 text-sm">
                <p className="font-bold text-acento">
                  {validacion.criteriosNoEncajan.length === 1
                    ? 'No encaja en el ciclo destino:'
                    : 'No encajan en el ciclo destino:'}
                </p>
                <ul className="mt-1 list-disc pl-4">
                  {validacion.criteriosNoEncajan.map((titulo) => (
                    <li key={titulo}>{titulo}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs texto-suave">
                  Su criterio no existe en {grupo.nombre}; se pegará el resto.
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button className="btn-suave" onClick={onCerrar}>
                Cancelar
              </button>
              <button
                className="btn-primario"
                onClick={() => void pegar()}
                disabled={validacion.aPegar.length === 0}
              >
                Pegar
              </button>
            </div>
          </>
        )}
      </div>
    </Hoja>
  )
}
