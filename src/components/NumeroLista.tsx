import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, ArrowRight, ListOrdered, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db } from '../db/db'
import {
  deshacerRenumeracion,
  fijarNumeroLista,
  leerFoto,
  previsualizarRenumeracion,
  renumerarGrupo,
  type FotoRenumeracion,
} from '../db/numeroLista'
import type { Alumno } from '../db/types'
import { incidenciasNumeracion, parsearNumeroLista, textoIncidencias } from '../lib/numeroLista'
import { useUI } from '../store/ui'
import { Campo } from './Campo'
import { Hoja } from './Hoja'

/**
 * Piezas de UI del número de lista (Bloque N): el aviso de duplicados y
 * huecos, el campo de edición y la hoja «Renumerar por apellidos».
 */

/** Aviso visible si hay números repetidos, huecos o fichas sin número. No bloquea nada. */
export function AvisoNumeracion({ alumnos }: { alumnos: Alumno[] }) {
  const texto = textoIncidencias(incidenciasNumeracion(alumnos))
  if (!texto) return null
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-xl border border-acento/40 bg-acento/10 p-3 text-sm text-acento"
    >
      <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        <span className="font-semibold">Números de lista: </span>
        <span className="cifra">{texto}</span>
      </span>
    </div>
  )
}

/**
 * Campo «Nº de lista» de una ficha. Guarda al confirmar (blur/Enter) con
 * deshacer en el aviso; un número que ya lleva otra ficha del grupo se avisa
 * en el acto pero se guarda igual.
 */
export function CampoNumeroLista({ alumno, id }: { alumno: Alumno; id: string }) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [texto, setTexto] = useState(alumno.numeroLista?.toString() ?? '')
  const companeros =
    useLiveQuery(
      () => db.alumnos.where('grupoId').equals(alumno.grupoId).toArray(),
      [alumno.grupoId],
    ) ?? []

  const valor = parsearNumeroLista(texto)
  const invalido = valor === null
  const coincide =
    typeof valor === 'number'
      ? companeros.find((c) => c.id !== alumno.id && c.activo && c.numeroLista === valor)
      : undefined

  async function confirmar(v: string) {
    const n = parsearNumeroLista(v)
    if (n === null || n === alumno.numeroLista) return
    const previo = await fijarNumeroLista(alumno.id, n)
    mostrarAviso(n === undefined ? 'Número de lista quitado' : `Número de lista: ${n}`, async () => {
      await fijarNumeroLista(alumno.id, previo)
    })
  }

  return (
    <div>
      <label className="etiqueta" htmlFor={id}>
        Nº de lista
      </label>
      <Campo
        id={id}
        className="campo cifra w-24"
        inputMode="numeric"
        valor={alumno.numeroLista?.toString() ?? ''}
        onValor={setTexto}
        alConfirmar={(v) => void confirmar(v)}
        aria-invalid={invalido || !!coincide}
        aria-describedby={`${id}-aviso`}
      />
      <p id={`${id}-aviso`} className="mt-1 text-sm" aria-live="polite">
        {invalido && <span className="text-acento">Escribe un número entero entre 1 y 999.</span>}
        {coincide && (
          <span className="text-acento">
            El {valor} ya lo lleva {coincide.apellidos ? `${coincide.apellidos}, ${coincide.nombre}` : coincide.nombre}. Se guarda igual.
          </span>
        )}
      </p>
    </div>
  )
}

/** Hoja corta para cambiar el número desde la lista del grupo. */
export function HojaNumeroLista({ alumno: elegido, onCerrar }: { alumno: Alumno | null; onCerrar: () => void }) {
  // Releída en vivo: tras guardar, el número de la hoja es el de la base.
  const vivo = useLiveQuery(
    () => (elegido ? db.alumnos.get(elegido.id) : undefined),
    [elegido?.id],
  )
  const alumno = elegido ? (vivo ?? elegido) : null
  return (
    <Hoja abierta={!!alumno} titulo="Número de lista" onCerrar={onCerrar}>
      {alumno && (
        <div className="space-y-4">
          <p className="font-semibold">
            {alumno.apellidos ? `${alumno.apellidos}, ${alumno.nombre}` : alumno.nombre}
          </p>
          <CampoNumeroLista key={alumno.id} alumno={alumno} id="hoja-numero-lista" />
          <button className="btn-primario w-full" onClick={onCerrar}>
            Hecho
          </button>
        </div>
      )}
    </Hoja>
  )
}

/**
 * «Renumerar por apellidos»: vista previa (actual → nuevo) y confirmación.
 * Deshacer sale en el aviso y, además, en `BotonDeshacerRenumeracion` durante
 * `VIGENCIA_DESHACER_MS`: el error se ve a veces un rato después.
 */
export function HojaRenumerar({
  abierta,
  grupoId,
  onCerrar,
  onHecho,
}: {
  abierta: boolean
  grupoId: string
  onCerrar: () => void
  /** Tras renumerar o deshacer: la ficha del grupo relee la foto. */
  onHecho: () => void
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const cambios = useLiveQuery(
    () => (abierta ? previsualizarRenumeracion(grupoId) : Promise.resolve([])),
    [abierta, grupoId],
  )
  const distintos = (cambios ?? []).filter((c) => c.actual !== c.nuevo).length

  async function aplicar() {
    const foto = await renumerarGrupo(grupoId)
    onHecho()
    onCerrar()
    mostrarAviso('Lista renumerada por apellidos', async () => {
      await deshacerRenumeracion(foto)
      onHecho()
    })
  }

  return (
    <Hoja abierta={abierta} titulo="Renumerar por apellidos" onCerrar={onCerrar}>
      <div className="space-y-4">
        <p className="text-sm texto-suave">
          {distintos === 0
            ? 'La lista ya está numerada por apellidos: no cambia nada.'
            : `Cambia el número de ${distintos} ${distintos === 1 ? 'alumno' : 'alumnos'}. Podrás deshacerlo hoy desde la ficha del grupo.`}
        </p>
        <ul className="tarjeta max-h-72 space-y-1 overflow-y-auto p-3 text-sm">
          {(cambios ?? []).map((c) => (
            <li key={c.alumnoId} className="flex items-center gap-2">
              <span
                className={
                  'cifra flex w-16 shrink-0 items-center justify-end gap-1 ' +
                  (c.actual !== c.nuevo ? 'font-bold text-primario dark:text-agua' : 'text-tinta-tenue')
                }
              >
                <span>{c.actual ?? '—'}</span>
                <ArrowRight size={12} aria-label="pasa a" />
                <span>{c.nuevo}</span>
              </span>
              <span className="truncate">{c.apellidos ? `${c.apellidos}, ${c.nombre}` : c.nombre}</span>
            </li>
          ))}
        </ul>
        <button className="btn-primario w-full" onClick={() => void aplicar()} disabled={distintos === 0}>
          <ListOrdered size={18} aria-hidden />
          Renumerar
        </button>
      </div>
    </Hoja>
  )
}

/** «Deshacer renumeración», visible mientras la foto siga vigente. */
export function BotonDeshacerRenumeracion({
  grupoId,
  version,
}: {
  grupoId: string
  /** Cambia cada vez que se renumera o deshace, para releer la foto. */
  version: number
}) {
  const mostrarAviso = useUI((s) => s.mostrarAviso)
  const [foto, setFoto] = useState<FotoRenumeracion | null>(null)
  useEffect(() => setFoto(leerFoto(grupoId)), [grupoId, version])
  if (!foto || foto.antes.length === 0) return null

  const hora = new Date(foto.creado).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  return (
    <button
      className="btn-suave w-full"
      onClick={async () => {
        await deshacerRenumeracion(foto)
        setFoto(null)
        mostrarAviso('Numeración anterior repuesta')
      }}
    >
      <Undo2 size={18} aria-hidden />
      Deshacer renumeración de las {hora}
    </button>
  )
}
