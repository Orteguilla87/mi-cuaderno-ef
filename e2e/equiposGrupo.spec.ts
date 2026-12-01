import { expect, test, type Page } from '@playwright/test'

/** Equipos dentro de la ficha del grupo: crear, guardar, ver y eliminar. */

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
  await page.goto('/#/grupos/g1')
}

const seccion = (page: Page) => page.getByRole('region', { name: 'Equipos' })

test('crear equipos desde el grupo, verlos guardados y eliminarlos', async ({ page }) => {
  await entrar(page, 8)
  await expect(seccion(page).getByText('Todavía no hay equipos guardados.')).toBeVisible()
  await seccion(page).getByRole('button', { name: 'Crear equipos' }).click()
  await page.getByRole('button', { name: 'Generar equipos' }).click()
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const guardar = page.getByRole('dialog', { name: 'Guardar equipos' })
  await guardar.getByLabel('Nombre de la alineación').fill('Relevos')
  await guardar.getByRole('button', { name: 'Guardar' }).click()
  await expect(guardar).toBeHidden()

  await page.getByRole('button', { name: 'Volver' }).click()
  await expect(page).toHaveURL(/#\/grupos\/g1$/)
  await seccion(page).getByRole('button', { name: /Relevos/ }).click()
  const hoja = page.getByRole('dialog', { name: 'Relevos' })
  for (let i = 1; i <= 8; i++) await expect(hoja.getByText(`Alumno${i}`, { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await hoja.getByRole('button', { name: 'Eliminar' }).click()
  await expect(hoja).toBeHidden()
  await expect(seccion(page).getByText('Todavía no hay equipos guardados.')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(seccion(page).getByRole('button', { name: /Relevos/ })).toBeVisible()
})

test('sin alumnado la sección se ve y explica qué falta', async ({ page }) => {
  await entrar(page, 0)
  await expect(seccion(page).getByRole('button', { name: 'Crear equipos' })).toBeDisabled()
  await expect(seccion(page).getByText('Añade alumnado al grupo para crear equipos.')).toBeVisible()
})

async function crearDesdeDesplegable(page: Page) {
  await page.getByRole('button', { name: 'Grupo: 6ºA. Cambiar de grupo' }).click()
  await page.getByRole('button', { name: 'Crear equipos' }).last().click()
  await expect(page).toHaveURL(/#\/equipos\/g1$/)
  await expect(page.getByRole('button', { name: 'Generar equipos' })).toBeVisible()
}

test('el desplegable de la ficha ofrece «Crear equipos», también con un solo grupo', async ({ page }) => {
  await entrar(page, 8)
  await crearDesdeDesplegable(page)
})

test('el desplegable del Cuaderno ofrece «Crear equipos»', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'en escritorio el Cuaderno usa chips, no desplegable')
  await entrar(page, 8)
  await page.goto('/#/cuaderno/g1')
  await crearDesdeDesplegable(page)
})
