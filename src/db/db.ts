import Dexie, { type EntityTable, type Table } from 'dexie'
import { CALENDARIO_CAM_2026_27 } from '../lib/calendarioEscolar'
import { DURACION_SESION_MIN, sumarMinutos } from '../lib/horas'
import { crearFilasDeColumnas, migrarColumnas, migrarUnidades } from '../lib/migracion15'
import { numerosFaltantesPorGrupo } from '../lib/numeroLista'
import { normalizarColor } from '../lib/paleta'
import type {
  CarpetaRubrica,
  CarpetaUnidades,
  ContenidoSinClase,
  AccionAgente,
  Alumno,
  Asistencia,
  Calificacion,
  CicloAleatorio,
  ClaseCancelada,
  Columna,
  Criterio,
  ComentarioBanco,
  Config,
  CursoEscolar,
  Equipo,
  EtiquetaAlumno,
  EtiquetaMaterial,
  EvalFinal,
  EvalTrimestral,
  FilaInstrumento,
  Grupo,
  InformeInfantil,
  InstrumentoEval,
  Juego,
  Material,
  Observacion,
  Plantilla,
  RegistroInfantil,
  Rubrica,
  Sesion,
  UnidadDidactica,
  ValorCelda,
  NotaCelda,
  Vinculo,
} from './types'

/**
 * Base local. Migraciones versionadas: NUNCA modificar un `version()` ya
 * publicado; añadir siempre uno nuevo con su `upgrade()` si hace falta.
 */
class CuadernoDB extends Dexie {
  cursos!: EntityTable<CursoEscolar, 'id'>
  grupos!: EntityTable<Grupo, 'id'>
  alumnos!: EntityTable<Alumno, 'id'>
  asistencias!: EntityTable<Asistencia, 'id'>
  sesiones!: EntityTable<Sesion, 'id'>
  observaciones!: EntityTable<Observacion, 'id'>
  /**
   * `Table` y no `EntityTable` como el resto: `UnidadDidactica` es una unión
   * discriminada por `etapa`, y el `InsertType` de `EntityTable` la aplasta
   * (`Omit` sobre una unión deja solo las claves comunes), con lo que escribir
   * `pesoTrimestre` en una unidad de Primaria dejaría de compilar. `Table.put`
   * recibe el tipo tal cual, así que la unión se comprueba entera.
   */
  unidades!: Table<UnidadDidactica, string>
  carpetas!: EntityTable<CarpetaUnidades, 'id'>
  carpetasRubrica!: EntityTable<CarpetaRubrica, 'id'>
  contenidoSinClase!: EntityTable<ContenidoSinClase, 'id'>
  instrumentos!: EntityTable<InstrumentoEval, 'id'>
  calificaciones!: EntityTable<Calificacion, 'id'>
  evalTrimestrales!: EntityTable<EvalTrimestral, 'id'>
  evalFinales!: EntityTable<EvalFinal, 'id'>
  registrosInfantil!: EntityTable<RegistroInfantil, 'id'>
  informesInfantil!: EntityTable<InformeInfantil, 'id'>
  comentarios!: EntityTable<ComentarioBanco, 'id'>
  juegos!: EntityTable<Juego, 'id'>
  plantillas!: EntityTable<Plantilla, 'id'>
  columnas!: EntityTable<Columna, 'id'>
  filas!: EntityTable<FilaInstrumento, 'id'>
  rubricas!: EntityTable<Rubrica, 'id'>
  valores!: EntityTable<ValorCelda, 'id'>
  /** Clave compuesta `[columnaId+alumnoId]`: una nota por celda (v26). */
  notasCelda!: Table<NotaCelda, [string, string]>
  criterios!: EntityTable<Criterio, 'id'>
  vinculos!: EntityTable<Vinculo, 'id'>
  equipos!: EntityTable<Equipo, 'id'>
  ciclosAleatorios!: EntityTable<CicloAleatorio, 'id'>
  materiales!: EntityTable<Material, 'id'>
  etiquetasMaterial!: EntityTable<EtiquetaMaterial, 'id'>
  etiquetasAlumno!: EntityTable<EtiquetaAlumno, 'id'>
  clasesCanceladas!: EntityTable<ClaseCancelada, 'id'>
  config!: EntityTable<Config, 'id'>
  accionesAgente!: EntityTable<AccionAgente, 'id'>

  constructor() {
    super('cuaderno-ef')

    this.version(1).stores({
      cursos: 'id, nombre, activo',
      grupos: 'id, cursoEscolarId, etapa, nivel, orden',
      alumnos: 'id, grupoId, apellidos, activo, [grupoId+activo]',
      asistencias: 'id, alumnoId, fecha, [alumnoId+fecha]',
      sesiones: 'id, grupoId, fecha, [grupoId+fecha]',
      observaciones: 'id, alumnoId, grupoId, fecha, tipo, [grupoId+fecha]',
      unidades: 'id, nivel, trimestre, [nivel+trimestre]',
      instrumentos: 'id, udId, tipo',
      calificaciones:
        'id, alumnoId, instrumentoId, itemId, trimestre, [alumnoId+trimestre], [alumnoId+itemId]',
      evalTrimestrales: 'id, alumnoId, trimestre, [alumnoId+trimestre]',
      evalFinales: 'id, alumnoId',
      registrosInfantil:
        'id, alumnoId, criterioCodigo, momento, [alumnoId+momento], [alumnoId+criterioCodigo+momento]',
      informesInfantil: 'id, alumnoId, trimestre, [alumnoId+trimestre]',
      comentarios: 'id, categoria, etapa',
      config: 'id',
      accionesAgente: 'id, timestamp, estado',
    })

    /**
     * v2 — alineación con §4 de CLAUDE.md antes de construir la Fase 2:
     *  · `CursoEscolar` gana `trimestres[]` y `festivos[]` (los necesita el pase
     *    de lista para saltar días sin clase y situar la nota en su trimestre).
     *  · `FranjaHorario.hora` → `horaInicio` + `horaFin`, porque «Hoy» debe saber
     *    qué grupo toca AHORA, y para eso hace falta el final de la franja.
     *
     * Los índices no cambian: ambos campos viven dentro de objetos no indexados,
     * así que basta con reescribir los registros.
     */
    this.version(2)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('cursos')
          .toCollection()
          .modify((c) => {
            c.trimestres ??= []
            c.festivos ??= []
          })

        await tx
          .table('grupos')
          .toCollection()
          .modify((g) => {
            if (!Array.isArray(g.horario)) {
              g.horario = []
              return
            }
            g.horario = g.horario.map((f: Record<string, unknown>) => {
              if (typeof f.hora !== 'string') return f
              // Una franja de EF dura una sesión lectiva: 45 min es el supuesto
              // razonable, y el usuario puede ajustarlo en la ficha del grupo.
              const { hora, ...resto } = f
              return {
                ...resto,
                horaInicio: hora,
                horaFin: sumarMinutos(hora, DURACION_SESION_MIN),
              }
            })
          })
      })

    /**
     * v3 — Fase 3. Tablas nuevas (banco de juegos y plantillas) y los campos de
     * §4 que faltaban en `Sesion` y `UnidadDidactica`.
     *
     * `recursos` se rellena a [] en las sesiones ya existentes: el código lo
     * recorre siempre, y un `undefined` reventaría el render.
     */
    this.version(3)
      .stores({
        juegos: 'id, nombre, *etiquetas',
        plantillas: 'id, tipo, etapa, [tipo+etapa]',
        // `udId` pasa a estar indexado: el planificador lista las sesiones de
        // una unidad, y sin índice sería un recorrido completo de la tabla.
        sesiones: 'id, grupoId, fecha, udId, [grupoId+fecha]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('sesiones')
          .toCollection()
          .modify((s) => {
            s.recursos ??= []
            s.juegos ??= []
          })
      })

    /**
     * v4 — límites del curso lectivo. El planificador los necesita para no
     * colocar sesiones en agosto; los cursos ya creados los reciben por defecto
     * (1 sept – 30 jun) deducidos de su propio nombre.
     */
    this.version(4)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('cursos')
          .toCollection()
          .modify((c) => {
            const anio = Number(String(c.nombre).split('-')[0])
            if (Number.isFinite(anio)) {
              c.inicio ??= `${anio}-09-01`
              c.fin ??= `${anio + 1}-06-30`
            }
          })
      })

    /**
     * v5 — Cuaderno con columnas flexibles.
     *
     * Sustituye en la práctica a `instrumentos`/`calificaciones`, que colgaban
     * de una unidad didáctica y solo admitían tres tipos fijos. Aquellas tablas
     * se conservan (aún vacías) para no romper nada; se retirarán cuando el
     * motor de evaluación de la fase 4 quede cerrado sobre el modelo nuevo.
     */
    this.version(5).stores({
      columnas: 'id, grupoId, trimestre, udId, orden, [grupoId+trimestre]',
      rubricas: 'id, titulo, etapa',
      valores: 'id, columnaId, alumnoId, [columnaId+alumnoId]',
    })

    /** v6 — primer intento de tabla de criterios, con el código como clave. */
    this.version(6).stores({
      criterios: 'codigo, etapa, areaCodigo, [etapa+areaCodigo]',
    })

    /**
     * v7 y v8 — corrección de la clave primaria de `criterios`.
     *
     * El código del decreto no es único: en Primaria «1.1» aparece en los tres
     * ciclos con textos distintos, así que la v6 habría fundido 46 criterios en
     * 17. Se pasa a una clave compuesta ('PRI:2:1.1').
     *
     * Cambiar la clave primaria de una tabla obliga a borrarla y recrearla, y
     * Dexie no permite ambas cosas en la misma versión: de ahí las dos. La
     * tabla nunca llegó a tener datos, así que no se pierde nada.
     */
    this.version(7).stores({ criterios: null })
    this.version(8).stores({
      criterios: 'id, etapa, ciclo, areaCodigo, [etapa+ciclo], [etapa+areaCodigo]',
    })

    /**
     * v9 — Generador de equipos: vínculos entre alumnos (separar/juntar) y
     * alineaciones guardadas. `genero`/`nivelMotriz` de Alumno son campos
     * nuevos sin índice, así que no necesitan `upgrade()`.
     */
    this.version(9).stores({
      vinculos: 'id, grupoId, alumnoA, alumnoB, [grupoId+alumnoA], [grupoId+alumnoB]',
      equipos: 'id, grupoId, fecha, udId',
    })

    /**
     * v10 — columnas calculadas. El campo `calculo` (componentes + pesos) vive
     * dentro de `Columna`, no indexado, así que basta con declarar la versión;
     * las columnas ya existentes lo tienen `undefined` y no son de tipo cálculo.
     */
    this.version(10).stores({})

    /**
     * v11 — M9. `Config.pin` pasa de ser el PIN en claro (`string`, nunca usado:
     * no había pantalla de bloqueo) a `{salt, hash, iteraciones}`. Se descarta
     * cualquier valor antiguo en vez de intentar convertirlo: guardar el PIN en
     * claro fue siempre un error, y no hay nada que conservar.
     */
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('config')
          .toCollection()
          .modify((c) => {
            if (typeof c.pin === 'string') delete c.pin
          })
      })

    /**
     * v12 — Bloque 1. `Config.webdav` (servidor propio al que subir el `.enc`)
     * vive dentro del singleton de config, sin índice: basta con declarar la
     * versión. Los datos existentes son válidos tal cual, así que no hay
     * `upgrade()` ni migración espejo en `db/backup.ts`.
     */
    this.version(12).stores({})

    /**
     * v13 — Bloque 4. Ciclo persistente del sorteo «Alumno aleatorio» del
     * Cuaderno: un registro vivo por grupo (`id` = `grupoId`), para que
     * sobreviva a recargas y a cerrar la app.
     */
    this.version(13).stores({
      ciclosAleatorios: 'id, grupoId',
    })

    /**
     * v14 — sincronización automática. `Config.sincro` (ID de la carpeta remota
     * y passphrase) vive dentro del singleton de config y sin índice, igual que
     * `webdav` en la v12: basta con declarar la versión. Los datos existentes
     * son válidos tal cual, así que no hay `upgrade()` ni migración espejo en
     * `db/backup.ts`.
     */
    this.version(14).stores({})

    /**
     * v15 — calificación por unidades didácticas (Orden 130/2023, art. 6).
     *
     * El peso pasa a vivir en la UD (dentro del trimestre) y en el instrumento
     * (dentro de la UD), y aparece `filas`: lo que de verdad se evalúa dentro
     * de un instrumento y lo único que se ata a un criterio del decreto. Los
     * criterios no reciben nota; son referente y trazabilidad.
     *
     * La migración es de datos, no solo de esquema: toda columna anterior
     * necesita su fila, o se quedaría sin evidencia de la que sacar nota. La
     * lógica está en `lib/migracion15.ts` porque `db/backup.ts` tiene que
     * aplicar exactamente la misma sobre las copias antiguas.
     */
    this.version(15)
      .stores({ filas: 'id, columnaId, criterioId, [columnaId+orden]' })
      .upgrade(async (tx) => {
        const unidades = await tx.table('unidades').toArray()
        migrarUnidades(unidades)
        await tx.table('unidades').bulkPut(unidades)

        const columnas = await tx.table('columnas').toArray()
        migrarColumnas(columnas)
        await tx.table('columnas').bulkPut(columnas)

        const grupos = await tx.table('grupos').toArray()
        const rubricas = await tx.table('rubricas').toArray()
        const filas = crearFilasDeColumnas(columnas, grupos, rubricas, nuevoId)
        if (filas.length) await tx.table('filas').bulkAdd(filas)
      })

    /**
     * v16 — Bloque 7. `CursoEscolar` gana `periodosNoLectivos` (rangos con
     * nombre: Navidad, Semana Santa…) y `calendarioPendienteConfirmar`.
     *
     * El curso «2026-2027» que todavía no tenga nada cargado (ni trimestres
     * ni festivos: sigue con los límites genéricos de `limitesPorDefecto`)
     * recibe el calendario oficial de la Comunidad de Madrid precargado y
     * marcado pendiente de confirmar — igual que hace `obtenerCursoActivo`
     * al crear un curso nuevo, para quien ya lo tenía creado antes de esta
     * versión. Cualquier otro curso solo gana el array vacío.
     */
    this.version(16)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('cursos')
          .toCollection()
          .modify((c) => {
            c.periodosNoLectivos ??= []
            if (
              c.nombre === '2026-2027' &&
              Array.isArray(c.trimestres) &&
              c.trimestres.length === 0 &&
              Array.isArray(c.festivos) &&
              c.festivos.length === 0
            ) {
              c.inicio = CALENDARIO_CAM_2026_27.inicio
              c.fin = CALENDARIO_CAM_2026_27.fin
              c.trimestres = CALENDARIO_CAM_2026_27.trimestres
              c.festivos = CALENDARIO_CAM_2026_27.festivos
              c.periodosNoLectivos = CALENDARIO_CAM_2026_27.periodosNoLectivos
              c.calendarioPendienteConfirmar = true
            }
          })
      })

    /**
     * v17 — Bloque 4. `Config` gana `formatoNombre` y `anchoColumnaAlumno`
     * (columna de alumnado del Cuaderno). Igual que `webdav` en la v12 y
     * `sincro` en la v14: viven en el singleton de config, sin índice, así
     * que basta con declarar la versión — `leerConfig`/`useConfig` ya
     * completan los valores por defecto en los registros existentes.
     */
    this.version(17).stores({})

    /**
     * v18 — Inventario de material. Dos tablas nuevas y nada más: no toca
     * ninguna tabla existente, así que la migración es puramente aditiva y no
     * necesita `upgrade()`.
     *
     * Tampoco necesita espejo en `MIGRACIONES` de `db/backup.ts`: aquello solo
     * hace falta cuando cambian los DATOS, y una copia anterior a la v18
     * simplemente no trae estas tablas — se restauran vacías, que es lo
     * correcto. `volcarTablas`/`restaurarBackup` recorren `db.tables`, así que
     * ambas entran solas en el `.enc` y en el ciclo de sincronización.
     *
     * `*etiquetaIds` es multiEntry: filtrar por etiqueta es la consulta
     * principal de la pantalla y sin él sería un recorrido completo.
     */
    this.version(18).stores({
      materiales: 'id, nombreNormalizado, estado, *etiquetaIds',
      etiquetasMaterial: 'id, nombreNormalizado, grupo',
    })

    /**
     * v19 — la unidad gana `etapa`, y con ella los índices compuestos que hacen
     * falta para no cruzar etapas.
     *
     * Sin `etapa`, `nivel` es ambiguo: los grupos de Infantil lo usan como edad
     * (3–5) y los de Primaria como curso (1–6), así que `where('nivel')` metería
     * las unidades de Primaria 3.º en un grupo de 3 años. Toda consulta de
     * unidades pasa a ir por `[etapa+nivel]` o `[etapa+trimestre]`.
     *
     * Las unidades existentes son de Primaria por construcción: hasta ahora no
     * había forma de crear una desde Infantil.
     */
    this.version(19)
      .stores({
        unidades: 'id, nivel, trimestre, [nivel+trimestre], etapa, [etapa+nivel], [etapa+trimestre]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('unidades')
          .toCollection()
          .modify((u) => {
            u.etapa ??= 'primaria'
          })
      })

    /**
     * v20 — la unidad pasa de UN curso a una lista de cursos, y la sesión del
     * plan gana el curso al que pertenece.
     *
     * La misma programación se usa en varios cursos del mismo ciclo, y hasta
     * ahora eso obligaba a duplicar la unidad: dos fichas con el mismo título y
     * los mismos criterios que se desincronizaban en cuanto se tocaba una.
     *
     * `niveles` es multiEntry (`*niveles`) para que una unidad de 3.º y 4.º
     * salga en las consultas de los dos. Un multiEntry no puede formar parte de
     * un índice compuesto, así que `[etapa+nivel]` desaparece y la etapa se
     * filtra en memoria: las unidades son decenas, no miles.
     *
     * `pesoTrimestre` pasa a `pesosPorNivel`: el reparto del trimestre es de
     * cada curso, y un peso único no significaría lo mismo en 3.º que en 4.º.
     *
     * Nada se pierde: los tres campos nuevos se derivan de lo que ya había, y
     * `??=` hace la migración idempotente. Una unidad de un solo curso queda
     * exactamente igual que antes.
     */
    this.version(20)
      .stores({
        unidades: 'id, trimestre, etapa, *niveles, [etapa+trimestre]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('unidades')
          .toCollection()
          .modify((u) => {
            const nivel = typeof u.nivel === 'number' ? u.nivel : 0
            u.niveles ??= [nivel]
            if (u.etapa === 'primaria')
              u.pesosPorNivel ??= { [nivel]: typeof u.pesoTrimestre === 'number' ? u.pesoTrimestre : 0 }
            if (Array.isArray(u.sesiones))
              for (const s of u.sesiones) s.nivel ??= nivel
            delete u.nivel
            delete u.pesoTrimestre
          })
      })

    /**
     * v21 — Bloque 2. El color que elige el usuario deja de guardarse como hex
     * y pasa a guardarse como IDENTIFICADOR de la paleta (`lib/paleta.ts`), para
     * poder reajustar un tono sin migrar un solo registro.
     *
     * El hex antiguo se conserva: `colorId` se AÑADE, no sustituye. Con `??=`
     * la migración es idempotente y no pisa una elección posterior, y
     * `normalizarColor` es determinista, así que dos ejecuciones dan lo mismo.
     */
    this.version(21).upgrade(async (tx) => {
      await tx
        .table('grupos')
        .toCollection()
        .modify((g) => {
          g.colorId ??= normalizarColor(g.color)
        })
      await tx
        .table('config')
        .toCollection()
        .modify((c) => {
          if (Array.isArray(c.coloresPetos)) c.coloresPetosIds ??= c.coloresPetos.map(normalizarColor)
        })
    })

    /**
     * v22 — Bloque 3. Etiquetas de alumnado (TDAH, ACNEE, lesionado…).
     *
     * Puramente aditiva: una tabla nueva y un índice multiEntry en `alumnos`
     * para poder preguntar por etiqueta. Ningún dato existente se transforma,
     * así que no necesita espejo en `backup.ts` (ver su cabecera).
     *
     * `Alumno.etiquetas` es opcional de verdad: un alumno sin etiquetas no
     * tiene el campo. IndexedDB no indexa los ausentes, que es justo lo que se
     * quiere —solo entran en el índice los que llevan alguna—.
     */
    this.version(22).stores({
      etiquetasAlumno: 'id, nombre',
      alumnos: 'id, grupoId, apellidos, activo, [grupoId+activo], *etiquetas',
    })

    /**
     * v23 — clases canceladas de un día suelto (`ClaseCancelada`).
     *
     * Aditiva y vacía al migrar: sin excepciones, `huecosDe` se comporta
     * exactamente igual que antes. No necesita espejo en `backup.ts`, que
     * recorre `db.tables` y por tanto ya la incluye en la copia cifrada y en
     * la sincronización.
     */
    this.version(23).stores({
      clasesCanceladas: 'id, grupoId, fecha, [grupoId+fecha]',
    })

    /**
     * v24 — un grupo puede tener DOS clases el mismo día en franjas separadas.
     *
     * Hasta aquí una sesión se identificaba por `grupoId+fecha`, así que las dos
     * franjas del día resolvían a la MISMA sesión y solo se veía una clase; y la
     * asistencia, por `alumnoId+fecha`, hacía que pasar lista en la segunda
     * sobrescribiera la primera. `Sesion.franjaInicio` y `Asistencia.franjaInicio`
     * (ver `types.ts`) añaden la franja a la identidad.
     *
     * La migración es ADITIVA e IDEMPOTENTE:
     *  - Cada sesión existente recibe la franja MÁS TEMPRANA de su grupo ese día
     *    de la semana, que es exactamente el hueco donde ya se pintaba. Una
     *    sesión cuyo grupo no tiene franja ese día se queda sin campo, igual que
     *    antes. Re-ejecutarla no cambia nada: solo escribe donde falta el campo.
     *  - La asistencia NO se toca. «Sin franja» ya significa «la primera del
     *    día», así que cero reescrituras y cero riesgo de reatribuir mal un
     *    registro histórico.
     *
     * El índice `[grupoId+fecha+franjaInicio]` no sustituye a `[grupoId+fecha]`:
     * IndexedDB no indexa las filas a las que les falta un componente, y las
     * sesiones fuera de horario siguen sin `franjaInicio` a propósito.
     */
    this.version(24)
      .stores({
        sesiones: 'id, grupoId, fecha, udId, [grupoId+fecha], [grupoId+fecha+franjaInicio]',
      })
      .upgrade(async (tx) => {
        const grupos = await tx.table('grupos').toArray()
        const horarios = new Map<string, { diaSemana: number; horaInicio: string }[]>(
          grupos.map((g) => [g.id as string, (g.horario ?? []) as { diaSemana: number; horaInicio: string }[]]),
        )
        await tx
          .table('sesiones')
          .toCollection()
          .modify((s) => {
            if (s.franjaInicio !== undefined) return
            const dow = diaDeLaSemana(s.fecha as string)
            const franjas = (horarios.get(s.grupoId as string) ?? [])
              .filter((f) => f.diaSemana === dow)
              .map((f) => f.horaInicio)
              .sort((a, b) => a.localeCompare(b))
            if (franjas.length > 0) s.franjaInicio = franjas[0]
          })
      })

    /**
     * v25 — `Alumno.personaId`: dos fichas del mismo niño en grupos distintos.
     *
     * El maestro da dos áreas al mismo grupo de personas y tiene dos grupos
     * independientes; `personaId` dice que dos fichas son la misma persona, y
     * lo que es de la persona —etiquetas y pautas de apoyo— se propaga entre
     * ellas al escribirlo (`db/personas.ts`). Lo del área no se comparte nunca.
     *
     * ADITIVA e IDEMPOTENTE, y sin `upgrade()`: no hay ningún dato que
     * transformar. Los alumnos existentes se quedan SIN el campo —ausencia
     * real, no una cadena vacía— y se comportan exactamente como antes hasta
     * que el usuario vincule a mano. El índice sirve para encontrar las
     * hermanas de una ficha sin recorrer la tabla; IndexedDB no indexa las
     * filas a las que les falta la clave, así que las no vinculadas ni
     * aparecen.
     *
     * No necesita espejo en `backup.ts`: no hay migración de datos que
     * reproducir, y `volcarTablas()` recorre `db.tables`, así que el campo
     * entra solo en la copia cifrada y en la sincronización.
     */
    this.version(25).stores({
      alumnos: 'id, grupoId, apellidos, activo, [grupoId+activo], *etiquetas, personaId',
    })

    /**
     * v26 — `notasCelda`: nota de texto por celda del Cuaderno (`NotaCelda`).
     *
     * ADITIVA e IDEMPOTENTE, sin `upgrade()`: es una tabla nueva y vacía; nada
     * de lo existente cambia. Los índices `columnaId` y `alumnoId` sirven para
     * cargar las de la rejilla y para borrarlas en cascada con su columna o su
     * grupo.
     *
     * Sin espejo en `backup.ts`: una copia anterior no trae la tabla y se
     * restaura vacía; `volcarTablas()` la mete sola en la copia cifrada.
     */
    this.version(26).stores({
      notasCelda: '[columnaId+alumnoId], columnaId, alumnoId',
    })

    /**
     * v27 — `carpetas`: carpetas del listado de unidades (`CarpetaUnidades`), y
     * `UnidadBase.carpetaId`, que NO se indexa (son decenas de unidades).
     *
     * ADITIVA, sin `upgrade()`: tabla nueva y vacía; una unidad sin `carpetaId`
     * es una unidad sin carpeta, que es lo que eran todas. Sin espejo en
     * `backup.ts`: una copia anterior se restaura sin carpetas, y
     * `volcarTablas()` mete la tabla sola en la copia cifrada.
     */
    this.version(27).stores({
      carpetas: 'id, orden',
    })

    /**
     * v28 — `contenidoSinClase`: la bandeja «Sin clase asignada» de cada grupo.
     * Recoge el contenido que «Pasar programación al siguiente día» no puede
     * colocar porque el curso se acaba antes: no se borra ni se crea una sesión
     * para él, se aparca aquí hasta que el maestro lo coloque o lo descarte.
     *
     * ADITIVA, sin `upgrade()`: tabla nueva y vacía. `volcarTablas()` la mete
     * sola en la copia cifrada y en la sincronización.
     */
    this.version(28).stores({
      contenidoSinClase: 'id, grupoId',
    })

    /**
     * v29 — `Alumno.numeroLista`: número de lista dentro del grupo.
     *
     * Sin índice nuevo (se ordena en memoria), pero con `upgrade()`: backfill
     * por apellidos y nombre, grupo a grupo, SOLO para quien no tiene número
     * (`numerosFaltantesPorGrupo`). Aditiva e idempotente: una segunda pasada
     * no cambia nada. Espejo en `backup.ts` para copias anteriores.
     */
    this.version(29)
      .stores({})
      .upgrade(async (tx) => {
        const tabla = tx.table('alumnos')
        const nuevos = numerosFaltantesPorGrupo(await tabla.toArray())
        if (nuevos.size === 0) return
        await tabla.toCollection().modify((a) => {
          const n = nuevos.get(a.id as string)
          if (n !== undefined) a.numeroLista = n
        })
      })

    /**
     * v30 — `carpetasRubrica`: carpetas del banco de rúbricas, y
     * `Rubrica.carpetaId?` / `Rubrica.ciclo?` (sin índice: se filtran en
     * memoria, son decenas).
     *
     * ADITIVA, sin `upgrade()`: tabla nueva y vacía, y los campos nuevos
     * nacen ausentes —toda rúbrica queda «Sin carpeta» y, si no tiene
     * criterios vinculados, «Sin ciclo»—. Idempotente por construcción.
     * `volcarTablas()`/`restaurarBackup()` recorren `db.tables`, así que la
     * tabla entra sola en la copia cifrada y en la sincronización.
     */
    this.version(30).stores({
      carpetasRubrica: 'id, orden',
    })
  }
}

/**
 * Día de la semana 1..7 de un ISO 'YYYY-MM-DD', sin pasar por `Date` en hora
 * local: la migración no puede depender de la zona horaria del dispositivo.
 * Duplica a propósito la aritmética de `lib/fechas.ts` para que una migración
 * ya aplicada en un dispositivo no cambie de resultado si aquel módulo cambia.
 */
function diaDeLaSemana(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 domingo
  return dow === 0 ? 7 : dow
}

/**
 * Versión del esquema con la que se sella cada backup. Debe coincidir SIEMPRE
 * con el último `version()` de arriba: al añadir uno nuevo, súbela y añade su
 * migración en `src/db/backup.ts` si el cambio afecta a los datos.
 */
export const ESQUEMA_ACTUAL = 30

export const db = new CuadernoDB()

/** Identificador local: no necesita ser global, solo único en el dispositivo. */
export function nuevoId(): string {
  return crypto.randomUUID()
}
