import { expect, test, type Page } from '@playwright/test'

/**
 * «Alumno aleatorio → Ir a su fila»: del sorteo de Herramientas a la fila del
 * Cuaderno, calificar y volver «Atrás» al sorteo.
 */

async function sembrar(page: Page, columnas = true) {
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00'))
  await page.goto('/#/herramientas')
  await page.evaluate(async (columnas) => {
    const { db } = await import('/src/db/db.ts')
    await db.cursos.put({
      id: 'c-e2e', nombre: '2026-2027', activo: true, inicio: '2026-09-01', fin: '2027-06-30',
      trimestres: [{ n: 1, inicio: '2026-09-07', fin: '2026-12-22' }], festivos: [],
    } as never)
    await db.grupos.put({
      id: 'g1', cursoEscolarId: 'c-e2e', nombre: '6ºA', etapa: 'primaria', nivel: 6,
      color: '#006A80', orden: 0, horario: [],
    } as never)
    for (let n = 0; n < 30; n++) {
      const i = String(n).padStart(2, '0')
      await db.alumnos.put({
        id: `a${i}`, grupoId: 'g1', nombre: `Nombre${i}`, apellidos: `Apellido ${i}`, alias: '',
        activo: true, nivelMotriz: 2,
      } as never)
    }
    // Todos menos el último ya han salido: el sorteo cae al final de la lista.
    await db.ciclosAleatorios.put({
      id: 'g1', grupoId: 'g1', actualizado: '2026-10-20',
      yaSalieron: Array.from({ length: 29 }, (_, n) => `a${String(n).padStart(2, '0')}`),
    } as never)
    if (columnas)
      for (let c = 0; c < 3; c++)
        await db.columnas.put({
          id: `c${c}`, grupoId: 'g1', trimestre: 1, titulo: `Contador ${c}`, tipo: 'contador',
          orden: c, pesoUd: 0, escala: { min: 0, max: 10, decimales: 1 },
        } as never)
  }, columnas)
}

async function sortear(page: Page) {
  await page.getByRole('button', { name: /Selector aleatorio/ }).click()
  await page.getByRole('dialog', { name: '¿Qué grupo?' }).getByRole('button', { name: /6ºA/ }).click()
  await page.getByRole('button', { name: /^(Sortear|Reiniciar y seguir)$/ }).click()
  await expect(page.getByText('Nombre29', { exact: true })).toBeVisible()
}

test('ir a su fila, calificar y volver «Atrás» al sorteo', async ({ page }) => {
  await sembrar(page)
  await sortear(page)
  // La vista proyectable no enseña nivel motriz ni etiquetas, y no navega sola.
  await expect(page.getByLabel(/Nivel motriz|Etiqueta/)).toHaveCount(0)
  await page.clock.runFor(10_000)
  await expect(page).toHaveURL(/#\/herramientas$/)

  await page.getByRole('button', { name: 'Ir a su fila' }).click()
  await expect(page).toHaveURL(/#\/cuaderno\/g1$/)
  const fila = page.locator('tr[data-alumno="a29"]')
  await expect(fila).toHaveAttribute('data-resaltada', 'true')
  await expect(fila.locator('th button.font-extrabold')).toHaveCount(1)
  const celda = fila.locator('td[data-celda="c0|a29"] button')
  await expect(celda).toBeFocused()
  await expect(celda).toBeInViewport()
  // A la vista de verdad: ni bajo la cabecera fija de la tabla ni bajo la barra
  // inferior (`toBeInViewport` no sabe de lo que tapa).
  // Se mira junto al borde izquierdo: en el móvil, el FAB de voz flota sobre la
  // esquina de la última fila.
  await expect
    .poll(() =>
      celda.evaluate((b) => {
        const r = b.getBoundingClientRect()
        const encima = document.elementFromPoint(r.x + 12, r.y + r.height / 2)
        const abajo = document.elementFromPoint(r.x + 12, r.bottom - 4)
        return !!encima && b.contains(encima) && !!abajo && b.contains(abajo)
      }),
    )
    .toBe(true)
  await page.screenshot({ path: test.info().outputPath('fila.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // Teclado físico sobre la celda enfocada.
  await page.keyboard.press('+')
  await expect(celda).toHaveText('1')

  await page.getByRole('button', { name: 'Volver' }).click()
  await expect(page).toHaveURL(/#\/herramientas$/)
  await expect(page.getByText('Nombre29', { exact: true })).toBeVisible()

  // Cerrado el sorteo, no vuelve a abrirse solo.
  await page.getByRole('button', { name: 'Cerrar sorteo' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Cerrar sorteo' })).toHaveCount(0)
})

test('sin columnas en el trimestre, avisa en vez de no hacer nada', async ({ page }) => {
  await sembrar(page, false)
  await sortear(page)
  await page.getByRole('button', { name: 'Ir a su fila' }).click()
  await expect(page.getByText(/no hay celda que calificar/)).toBeVisible()
})
