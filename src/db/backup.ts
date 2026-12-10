/**
 * M9 — copia de seguridad cifrada de toda la base local.
 *
 * El backup es el ÚNICO artefacto donde viajan los campos sensibles (`apoyos`,
 * `notasPrivadas`, `nivelMotriz`): va cifrado de extremo a extremo con una
 * passphrase que solo conoce el usuario, y su destino es su propio dispositivo.
 * Los informes exportables siguen sin incluirlos (§1.6).
 */

import { db, ESQUEMA_ACTUAL, nuevoId } from './db'
import { guardarConfig } from './config'
import type { Config } from './types'
import { DURACION_SESION_MIN, sumarMinutos } from '../lib/horas'
import { crearFilasDeColumnas, migrarColumnas, migrarUnidades } from '../lib/migracion15'
import { numerosFaltantesPorGrupo } from '../lib/numeroLista'
import { normalizarColor } from '../lib/paleta'
import {
  abrir,
  empaquetar,
  ErrorBackup,
  leerCabecera,
  nombreFicheroBackup,
  type CabeceraBackup,
  type Tablas,
} from '../lib/backup'

export { ErrorBackup, leerCabecera, nombreFicheroBackup, type CabeceraBackup }

/** Aviso de M9: si la última copia tiene más días que esto, se avisa. */
export const DIAS_AVISO_BACKUP = 7

// ——————————————————————————— migraciones ———————————————————————————

/**
 * Migraciones del CONTENIDO de un backup, espejo de los `upgrade()` de
 * `db.ts`. Hacen falta aparte porque los de Dexie solo se disparan al abrir la
 * base con una versión mayor, y aquí lo que llega es un JSON suelto.
 *
 * Solo aparecen las versiones que tocan datos: las que únicamente añaden
 * tablas o índices no necesitan nada (las tablas ausentes se rellenan vacías).
 */
interface Migracion {
  /** Versión a la que deja los datos. */
  hasta: number
  aplicar: (t: Tablas) => void
}

type Fila = Record<string, unknown>

const filas = (t: Tablas, nombre: string): Fila[] => (t[nombre] ?? []) as Fila[]

export const MIGRACIONES: Migracion[] = [
  {
    // Espejo de db.ts v2: trimestres/festivos en el curso, y la franja horaria
    // pasa de `hora` suelta a `horaInicio` + `horaFin`.
    hasta: 2,
    aplicar: (t) => {
      for (const c of filas(t, 'cursos')) {
        c.trimestres ??= []
        c.festivos ??= []
      }
      for (const g of filas(t, 'grupos')) {
        if (!Array.isArray(g.horario)) {
          g.horario = []
          continue
        }
        g.horario = (g.horario as Fila[]).map((f) => {
          if (typeof f.hora !== 'string') return f
          const { hora, ...resto } = f
          return { ...resto, horaInicio: hora, horaFin: sumarMinutos(hora, DURACION_SESION_MIN) }
        })
      }
    },
  },
  {
    // Espejo de db.ts v3.
    hasta: 3,
    aplicar: (t) => {
      for (const s of filas(t, 'sesiones')) {
        s.recursos ??= []
        s.juegos ??= []
      }
    },
  },
  {
    // Espejo de db.ts v4: límites del curso deducidos del nombre.
    hasta: 4,
    aplicar: (t) => {
      for (const c of filas(t, 'cursos')) {
        const anio = Number(String(c.nombre).split('-')[0])
        if (Number.isFinite(anio)) {
          c.inicio ??= `${anio}-09-01`
          c.fin ??= `${anio + 1}-06-30`
        }
      }
    },
  },
  {
    // Espejo de db.ts v7+v8: la clave primaria de `criterios` cambió de `codigo`
    // a un id compuesto. La tabla nunca llegó a tener datos reales y los
    // criterios se resiembran solos al arrancar, así que se descarta.
    hasta: 8,
    aplicar: (t) => {
      if (t.criterios) t.criterios = []
    },
  },
  {
    // Espejo de db.ts v11: el PIN dejó de guardarse en claro.
    hasta: 11,
    aplicar: (t) => {
      for (const c of filas(t, 'config')) if (typeof c.pin === 'string') delete c.pin
    },
  },
  {
    // Espejo de db.ts v15: pesos por unidad e instrumento, y la tabla `filas`.
    // Es la primera migración que CREA registros: sin sus filas, los
    // instrumentos de una copia antigua se restaurarían sin evidencia y toda
    // nota saldría vacía.
    hasta: 15,
    aplicar: (t) => {
      migrarUnidades(filas(t, 'unidades'))
      migrarColumnas(filas(t, 'columnas'))
      t.filas = crearFilasDeColumnas(
        filas(t, 'columnas'),
        filas(t, 'grupos'),
        filas(t, 'rubricas'),
        nuevoId,
      )
    },
  },
  {
    // Espejo de db.ts v16: periodos no lectivos con nombre en el curso. No se
    // precarga el calendario CAM aquí —eso solo pasa al crear un curso nuevo o
    // al abrir la base con Dexie— para no pisar lo que el usuario ya tuviera.
    hasta: 16,
    aplicar: (t) => {
      for (const c of filas(t, 'cursos')) c.periodosNoLectivos ??= []
    },
  },
  {
    // Espejo de db.ts v19: `etapa` en la unidad. Toda unidad de una copia
    // anterior es de Primaria por construcción —hasta la v19 no se podían crear
    // desde Infantil—, y sin este espejo se restaurarían sin etapa: quedarían
    // fuera de `[etapa+nivel]` y desaparecerían de todas las consultas.
    hasta: 19,
    aplicar: (t) => {
      for (const u of filas(t, 'unidades')) u.etapa ??= 'primaria'
    },
  },
  {
    // Espejo de db.ts v20: la unidad pasa de un curso a una lista de cursos, y
    // la sesión del plan gana el suyo. Sin este espejo, una copia anterior
    // restauraría unidades sin `niveles`: quedarían fuera del índice multiEntry
    // y desaparecerían de todas las consultas, igual que pasaba con `etapa`.
    hasta: 20,
    aplicar: (t) => {
      for (const u of filas(t, 'unidades')) {
        const nivel = typeof u.nivel === 'number' ? u.nivel : 0
        u.niveles ??= [nivel]
        if (u.etapa === 'primaria')
          u.pesosPorNivel ??= {
            [nivel]: typeof u.pesoTrimestre === 'number' ? u.pesoTrimestre : 0,
          }
        if (Array.isArray(u.sesiones))
          for (const s of u.sesiones as Fila[]) s.nivel ??= nivel
        delete u.nivel
        delete u.pesoTrimestre
      }
    },
  },
  {
    // Espejo de db.ts v21: el color elegido pasa a guardarse como identificador
    // de `lib/paleta.ts`. Sin este espejo, una copia anterior restauraría grupos
    // sin `colorId` y todos se pintarían con el color por defecto.
    hasta: 21,
    aplicar: (t) => {
      for (const g of filas(t, 'grupos')) g.colorId ??= normalizarColor(g.color as string)
      for (const c of filas(t, 'config'))
        if (Array.isArray(c.coloresPetos))
          c.coloresPetosIds ??= (c.coloresPetos as string[]).map(normalizarColor)
    },
  },
  {
    // Espejo de db.ts v24: cada sesión pasa a llevar la franja del horario que
    // ocupa. Sin este espejo, restaurar una copia anterior dejaría todas las
    // sesiones sin franja y las dos clases de un mismo día volverían a
    // colapsar en una. La asistencia NO se toca a propósito: «sin franja» ya
    // significa «la primera del día».
    hasta: 24,
    aplicar: (t) => {
      const horarios = new Map<string, string[][]>()
      for (const g of filas(t, 'grupos')) {
        const porDia: string[][] = [[], [], [], [], [], [], [], []]
        for (const f of (g.horario ?? []) as { diaSemana: number; horaInicio: string }[])
          porDia[f.diaSemana]?.push(f.horaInicio)
        for (const lista of porDia) lista.sort((a, b) => a.localeCompare(b))
        horarios.set(g.id as string, porDia)
      }
      for (const s of filas(t, 'sesiones')) {
        if (s.franjaInicio !== undefined) continue
        const dia = diaDeLaSemanaISO(s.fecha as string)
        const primera = horarios.get(s.grupoId as string)?.[dia]?.[0]
        if (primera) s.franjaInicio = primera
      }
    },
  },
  {
    // Espejo de db.ts v29: número de lista por apellidos para quien no lo
    // tenga. Sin él, restaurar o bajar por sincronización una copia anterior
    // dejaría a todo el alumnado sin número.
    hasta: 29,
    aplicar: (t) => {
      const alumnos = filas(t, 'alumnos') as unknown as Parameters<typeof numerosFaltantesPorGrupo>[0]
      const nuevos = numerosFaltantesPorGrupo(alumnos)
      for (const a of alumnos) {
        const n = nuevos.get(a.id)
        if (n !== undefined) a.numeroLista = n
      }
    },
  },
]

/** 1..7 (lunes..domingo) de un 'YYYY-MM-DD', en UTC: sin depender de la zona. */
function diaDeLaSemanaISO(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return dow === 0 ? 7 : dow
}

/** Aplica en orden las migraciones pendientes entre `desde` y ESQUEMA_ACTUAL. */
export function migrarTablas(tablas: Tablas, desde: number): Tablas {
  const migradas: Tablas = { ...tablas }
  for (const m of MIGRACIONES) if (desde < m.hasta) m.aplicar(migradas)
  return migradas
}

// ——————————————————————————— exportación ———————————————————————————

function nombresDeTablas(): string[] {
  return db.tables.map((t) => t.name)
}

/** Volcado completo, tabla a tabla, sin filtrar ningún campo. */
export async function volcarTablas(): Promise<Tablas> {
  const tablas: Tablas = {}
  for (const tabla of db.tables) tablas[tabla.name] = await tabla.toArray()
  return tablas
}

export async function contarRegistros(): Promise<Record<string, number>> {
  const conteo: Record<string, number> = {}
  for (const tabla of db.tables) conteo[tabla.name] = await tabla.count()
  return conteo
}

export interface BackupGenerado {
  fichero: Uint8Array<ArrayBuffer>
  nombre: string
  cabecera: CabeceraBackup
}

export async function exportarBackup(
  passphrase: string,
  ahora: Date = new Date(),
): Promise<BackupGenerado> {
  const tablas = await volcarTablas()
  const { fichero, cabecera } = await empaquetar(tablas, passphrase, {
    esquema: ESQUEMA_ACTUAL,
    creado: ahora,
  })
  return { fichero, nombre: nombreFicheroBackup(ahora), cabecera }
}

/** Se llama cuando el fichero ya está en manos del usuario, no antes. */
export async function registrarBackupHecho(cuando: Date = new Date()): Promise<void> {
  await guardarConfig({ ultimoBackup: cuando.toISOString() })
}

/** Días transcurridos desde la última copia; `null` si nunca se hizo ninguna. */
export function diasDesdeBackup(ultimoBackup: string | undefined, ahora = new Date()): number | null {
  if (!ultimoBackup) return null
  const fecha = new Date(ultimoBackup)
  if (Number.isNaN(fecha.getTime())) return null
  return Math.floor((ahora.getTime() - fecha.getTime()) / 86_400_000)
}

export function tocaAvisarDeBackup(ultimoBackup: string | undefined, ahora = new Date()): boolean {
  const dias = diasDesdeBackup(ultimoBackup, ahora)
  return dias === null || dias >= DIAS_AVISO_BACKUP
}

// ——————————————————————————— importación ———————————————————————————

export interface Cotejo {
  cabecera: CabeceraBackup
  /** Registros por tabla en la copia, ya migrados al esquema actual. */
  copia: Record<string, number>
  /** Registros por tabla ahora mismo en el dispositivo. */
  actual: Record<string, number>
  /** Versión del esquema de la copia frente a la de la app. */
  migra: boolean
}

/**
 * Lee la cabecera sin descifrar y la coteja con lo que hay en el dispositivo,
 * para que la pantalla pueda pedir confirmación con datos reales delante.
 */
export async function inspeccionarBackup(fichero: Uint8Array<ArrayBuffer>): Promise<Cotejo> {
  const cabecera = leerCabecera(fichero)
  comprobarEsquema(cabecera)
  return {
    cabecera,
    copia: cabecera.registros ?? {},
    actual: await contarRegistros(),
    migra: cabecera.esquema < ESQUEMA_ACTUAL,
  }
}

function comprobarEsquema(cabecera: CabeceraBackup): void {
  if (cabecera.esquema > ESQUEMA_ACTUAL)
    throw new ErrorBackup(
      'esquema_futuro',
      `La copia se hizo con una versión más nueva de la app (esquema ${cabecera.esquema}; esta entiende hasta el ${ESQUEMA_ACTUAL}). Actualiza la app antes de restaurarla.`,
    )
}

export interface ResultadoImport {
  cabecera: CabeceraBackup
  /** Registros escritos por tabla. */
  escritos: Record<string, number>
  migrado: boolean
}

export interface OpcionesRestaurar {
  /**
   * Campos de `Config` que sobreviven a la restauración con el valor de ESTE
   * dispositivo, en vez del que traiga la copia.
   *
   * La restauración manual no usa esto: quien elige un fichero a mano quiere
   * exactamente lo que hay dentro. Lo usa la sincronización automática, donde
   * importar la copia del móvil no puede dejarte sin PIN, sin clave de la API y
   * —lo peor— sin el identificador de sincronización, que además cortaría la
   * sincronización en seco justo después de aplicarla.
   */
  conservar?: (keyof Config)[]
}

/**
 * Restaura una copia. O entra entera o no entra nada: el borrado y la escritura
 * van en una única transacción Dexie, así que un fallo a mitad deja la base
 * exactamente como estaba.
 */
export async function restaurarBackup(
  fichero: Uint8Array<ArrayBuffer>,
  passphrase: string,
  opciones: OpcionesRestaurar = {},
): Promise<ResultadoImport> {
  // 1. Descifrar. Si la passphrase falla o el fichero está tocado, se sale aquí
  //    sin haber mirado siquiera la base local.
  const { cabecera, tablas } = await abrir(fichero, passphrase)

  // 2. Versión. Posterior a la de la app → se rechaza; anterior → se migra.
  comprobarEsquema(cabecera)
  const migrado = cabecera.esquema < ESQUEMA_ACTUAL
  const migradas = migrarTablas(tablas, cabecera.esquema)

  // 3. Toda tabla de la copia debe existir aquí. Si no, algo no cuadra y es
  //    mejor no escribir nada que perder datos a medias.
  const conocidas = new Set(nombresDeTablas())
  for (const nombre of Object.keys(migradas))
    if (!conocidas.has(nombre))
      throw new ErrorBackup(
        'tabla_desconocida',
        `La copia contiene la tabla «${nombre}», que esta versión de la app no reconoce.`,
      )

  // 4. Sustitución atómica.
  const escritos: Record<string, number> = {}
  await db.transaction('rw', db.tables, async () => {
    // Dentro de la transacción y ANTES del borrado: si algo falla después, la
    // config local se revierte con todo lo demás.
    if (opciones.conservar?.length) conservarDeConfig(migradas, await db.config.get('config'), opciones.conservar)

    for (const tabla of db.tables) await tabla.clear()
    for (const tabla of db.tables) {
      const filas = migradas[tabla.name]
      if (!filas?.length) {
        escritos[tabla.name] = 0
        continue
      }
      // `bulkAdd` sin `allKeys`: cualquier fila inválida (sin clave primaria,
      // por ejemplo) lanza y Dexie revierte la transacción entera.
      await tabla.bulkAdd(filas as never[])
      escritos[tabla.name] = filas.length
    }
  })

  return { cabecera, escritos, migrado }
}

/**
 * Pisa en la config que entra los campos que deben seguir siendo los de este
 * dispositivo. Muta `tablas` porque se llama justo antes de escribirlas.
 *
 * Si la copia no traía config, se crea la fila con lo conservado: perder el PIN
 * porque el otro dispositivo aún no tenía ninguno sería absurdo.
 */
function conservarDeConfig(
  tablas: Tablas,
  local: Config | undefined,
  campos: (keyof Config)[],
): void {
  if (!local) return
  const importada = ((tablas.config ?? []) as Config[])[0]
  const base = importada ?? ({ id: 'config' } as Config)
  for (const campo of campos) {
    if (local[campo] === undefined) delete base[campo]
    else Object.assign(base, { [campo]: local[campo] })
  }
  tablas.config = [base]
}
