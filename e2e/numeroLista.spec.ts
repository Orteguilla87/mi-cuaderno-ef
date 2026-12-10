import { expect, test, type Page } from '@playwright/test'

/**
 * Número de lista (Bloque N) en flujo real: una base v28 con alumnado sin
 * número → la app la migra y numera por apellidos → alta (queda la última) →
 * número duplicado (avisa, no bloquea) → renumerar y deshacer → la copia
 * cifrada restaurada en otro dispositivo conserva los números, por el mismo
 * camino que usa la sincronización (`restaurarBackup` con `conservar`).
 */

const APELLIDOS = ['Núñez Pérez', 'Álvarez Ruiz', 'de la Fuente Sanz', 'Nava Ortiz', 'Zapata Gil']
// Orden esperado por apellidos: Álvarez, de la Fuente, Nava, Núñez, Zapata.

async function crearBaseV28(page: Page) {
  // Una URL del mismo origen que no arranca la app: así la base vieja existe
  // antes de que la app la abra y dispare la migración.
  await page.goto('/src/lib/numeroLista.ts')
  await page.evaluate(async (apellidos) => {
    const { default: Dexie } = await import('/node_modules/dexie/dist/dexie.mjs' as string)
    const vieja = new Dexie('cuaderno-ef')
    vieja.version(28).stores({
      cursos: 'id, nombre, activo',
      grupos: 'id, cursoEscolarId, etapa, nivel, orden',
      alumnos: 'id, grupoId, apellidos, activo, [grupoId+activo], *etiquetas, personaId',
    })
    await vieja.open()
    await vieja.table('cursos').put({
      id: 'c-e2e', nombre: '2026-2027', activo: true, inicio: '2026-09-01', fin: '2027-06-30',
      trimestres: [{ n: 1, inicio: '2026-09-07', fin: '2026-12-22' }], festivos: [],
    })
    await vieja.table('grupos').put({
      id: 'g1', cursoEscolarId: 'c-e2e', nombre: '5ºA', etapa: 'primaria', nivel: 5,
      color: '#006A80', orden: 0, horario: [],
    })
    for (const [i, ap] of apellidos.entries())
      await vieja.table('alumnos').put({
        id: `a${i}`, grupoId: 'g1', nombre: `Nombre${i}`, apellidos: ap, alias: '', activo: true,
      })
    vieja.close()
  }, APELLIDOS)
}

const numeros = (page: Page) =>
  page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts')
    const t = await db.alumnos.toArray()
    return Object.fromEntries(t.map((a) => [a.apellidos, a.numeroLista ?? null]))
  })

test('número de lista: migración, alta, duplicado, renumerar/deshacer y copia en otro dispositivo', async ({
  page,
  browser,
}) => {
  await crearBaseV28(page)
  await page.goto('/#/grupos/g1')

  // 1. La migración numera por apellidos (tildes y «de la» incluidos).
  const lista = page.locator('li').filter({ has: page.getByRole('button', { name: /^Número de lista de/ }) })
  await expect(lista).toHaveCount(5)
  await expect(lista.nth(0)).toContainText('Álvarez Ruiz')
  await expect(lista.nth(4)).toContainText('Zapata Gil')
  expect(await numeros(page)).toEqual({
    'Álvarez Ruiz': 1, 'de la Fuente Sanz': 2, 'Nava Ortiz': 3, 'Núñez Pérez': 4, 'Zapata Gil': 5,
  })
  await expect(page.getByText(/Números de lista:/)).toHaveCount(0)

  // 2. Alta posterior: máximo + 1, aunque por apellidos iría la primera.
  await page.getByRole('button', { name: '+ Alumno' }).click()
  await page.getByLabel('Nombre', { exact: true }).fill('Aarón')
  await page.getByLabel('Apellidos').fill('Abad')
  await page.getByRole('button', { name: 'Añadir' }).click()
  await expect(lista).toHaveCount(6)
  await expect(lista.nth(5)).toContainText('Abad, Aarón')
  expect((await numeros(page))['Abad']).toBe(6)

  // 3. Número duplicado: avisa en la hoja y en la lista, y se guarda igual.
  await page.getByRole('button', { name: /Número de lista de Aarón/ }).click()
  const campo = page.getByLabel('Nº de lista')
  await campo.fill('1')
  await expect(page.getByText(/El 1 ya lo lleva Álvarez Ruiz/)).toBeVisible()
  await campo.blur()
  await page.getByRole('button', { name: 'Hecho' }).click()
  await expect(page.getByText(/Número repetido: 1/)).toBeVisible()
  const conDuplicado = await numeros(page)
  expect(conDuplicado['Abad']).toBe(1)

  // 4. Renumerar con vista previa, y deshacer «un rato después» desde el grupo.
  await page.getByRole('button', { name: 'Renumerar por apellidos' }).click()
  await expect(page.getByRole('dialog').getByText(/Cambia el número de/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Renumerar' }).click()
  expect(await numeros(page)).toEqual({
    Abad: 1, 'Álvarez Ruiz': 2, 'de la Fuente Sanz': 3, 'Nava Ortiz': 4, 'Núñez Pérez': 5, 'Zapata Gil': 6,
  })
  await expect(page.getByText(/Números de lista:/)).toHaveCount(0)
  await page.reload() // el aviso ya no está; la foto sigue
  await page.getByRole('button', { name: /Deshacer renumeración de las/ }).click()
  await expect.poll(() => numeros(page)).toEqual(conDuplicado)
  await expect(page.getByRole('button', { name: /Deshacer renumeración/ })).toHaveCount(0)

  // 5. Otro dispositivo: la copia cifrada entra por el camino de la sincronización.
  const copia = await page.evaluate(async () => {
    const { exportarBackup } = await import('/src/db/backup.ts')
    const { fichero } = await exportarBackup('frase de prueba larga')
    return Array.from(fichero)
  })
  const otro = await (await browser.newContext()).newPage()
  await otro.goto('/#/grupos')
  await otro.evaluate(async (bytes) => {
    const { restaurarBackup } = await import('/src/db/backup.ts')
    await restaurarBackup(new Uint8Array(bytes), 'frase de prueba larga', {
      conservar: ['pin', 'apiKey', 'webdav', 'sincro'],
    })
  }, copia)
  expect(await numeros(otro)).toEqual(conDuplicado)
  await otro.goto('/#/grupos/g1')
  await expect(otro.getByRole('button', { name: /Número de lista de Aarón A\.: 1\./ })).toBeVisible()
})
