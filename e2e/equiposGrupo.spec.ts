import { expect, test, type Page } from '@playwright/test'

/** Equipos desde el Cuaderno del grupo: crear, guardar, ver y eliminar. */

async function entrar(page: Page, alumnos: number) {
  await page.goto('/#/hoy')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(async (n) => {
    const { db } = await import('/src/db/db.ts')
    const { obtenerCursoActivo } = await import('/src/db/curso.ts')
    await db.grupos.put({
      id: 'g1', cursoEscolarId: (await obtenerCursoActivo()).id, nombre: '6ºA',
      etapa: 'primaria', nivel: 6, color: '#006A80', orden: 0, horario: [],
    } as never)
    for (let i = 1; i <= n; i++)
      await db.alumnos.put({
        id: `a${i}`, grupoId: 'g1', nombre: `Alumno${i}`, apellidos: 'Prueba',
        alias: `Alumno${i}`, activo: true,
      } as never)
  }, alumnos)
  await page.goto('/#/cuaderno/g1')
}

const hoja = (page: Page, nombre = 'Equipos') =>
  page.getByRole('dialog', { name: nombre, exact: true })
const abrirEquipos = (page: Page) => page.getByRole('button', { name: 'Equipos', exact: true }).click()
const sinDesborde = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('crear equipos desde el Cuaderno, verlos guardados y eliminarlos', async ({ page }) => {
  await entrar(page, 8)
  await abrirEquipos(page)
  expect(await sinDesborde(page)).toBe(true)
  await expect(hoja(page).getByText('Todavía no hay equipos guardados.')).toBeVisible()
  await hoja(page).getByRole('button', { name: 'Crear equipos' }).click()
  await page.getByRole('button', { name: 'Generar equipos' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const guardar = hoja(page, 'Guardar equipos')
  await guardar.getByLabel('Nombre de la alineación').fill('Relevos')
  await guardar.getByRole('button', { name: 'Guardar' }).click()
  await expect(guardar).toBeHidden()

  await page.getByRole('button', { name: 'Volver' }).click()
  await expect(page).toHaveURL(/#\/cuaderno\/g1$/)
  await abrirEquipos(page)
  await hoja(page).getByRole('button', { name: /Relevos/ }).click()
  const detalle = hoja(page, 'Relevos')
  for (let i = 1; i <= 8; i++)
    await expect(detalle.getByText(`Alumno${i}`, { exact: true })).toBeVisible()
  expect(await sinDesborde(page)).toBe(true)

  await detalle.getByRole('button', { name: 'Eliminar' }).click()
  await expect(hoja(page).getByText('Todavía no hay equipos guardados.')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText('Relevos', { exact: true }).first()).toBeVisible()
})

test('sin alumnado se explica qué falta', async ({ page }) => {
  await entrar(page, 0)
  await abrirEquipos(page)
  await expect(hoja(page).getByRole('button', { name: 'Crear equipos' })).toBeDisabled()
  await expect(hoja(page).getByText('Añade alumnado al grupo para crear equipos.')).toBeVisible()
})

test('la ficha del grupo en Grupos no tiene sección de equipos', async ({ page }) => {
  await entrar(page, 8)
  await page.goto('/#/grupos/g1')
  await expect(page.getByRole('button', { name: 'Generar equipos' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Crear equipos' })).toHaveCount(0)
})

test('el desplegable del Cuaderno ofrece «Crear equipos»', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'en escritorio el Cuaderno usa chips, no desplegable')
  await entrar(page, 8)
  await page.getByRole('button', { name: 'Grupo: 6ºA. Cambiar de grupo' }).click()
  await page.getByRole('button', { name: 'Crear equipos' }).click()
  await expect(page).toHaveURL(/#\/equipos\/g1$/)
})

test('en móvil estrecho, «Equipos» cabe en la fila de acciones', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'solo móvil')
  await page.setViewportSize({ width: 360, height: 800 })
  await entrar(page, 8)
  const y = async (nombre: string) =>
    (await page.getByRole('button', { name: nombre, exact: true }).boundingBox())!.y
  expect(await y('Equipos')).toBe(await y('Pasar lista'))
  expect(await y('Acciones')).toBe(await y('Pasar lista'))
})
