import { expect, test, type Page } from '@playwright/test'

/**
 * Hoja de evaluación de rúbrica del Cuaderno: en escritorio ocupa el área de
 * contenido; en móvil sigue siendo la hoja inferior al ancho de la pantalla,
 * sin scroll lateral de página.
 */

const CRITERIOS = [
  'Coordina desplazamientos y giros en circuitos con obstáculos respetando el turno',
  'Lanza y recibe móviles de distinto tamaño ajustando la fuerza a la distancia',
  'Colabora con el equipo aceptando el resultado del juego sin reproches',
  'Cuida el material y ayuda a recogerlo al terminar la sesión',
  'Aplica las pautas de higiene y calentamiento antes de la actividad',
]

async function sembrar(page: Page, criterios = CRITERIOS.length) {
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00'))
  await page.goto('/#/hoy')
  await page.evaluate(
    async ({ titulos }) => {
      const { db } = await import('/src/db/db.ts')
      await db.cursos.put({
        id: 'c-e2e', nombre: '2026-2027', activo: true, inicio: '2026-09-01', fin: '2027-06-30',
        trimestres: [{ n: 1, inicio: '2026-09-07', fin: '2026-12-22' }], festivos: [],
      } as never)
      await db.grupos.put({
        id: 'g1', cursoEscolarId: 'c-e2e', nombre: '6ºA', etapa: 'primaria', nivel: 6,
        color: '#006A80', orden: 0, horario: [],
      } as never)
      for (let n = 0; n < 25; n++) {
        const i = String(n).padStart(2, '0')
        await db.alumnos.put({
          id: `a${i}`, grupoId: 'g1', nombre: `Nombre${i}`, apellidos: `Apellido ${i}`, alias: '', activo: true,
        } as never)
      }
      const niveles = [1, 2, 3, 4].map((v) => ({ id: `n${v}`, etiqueta: `Nivel ${v}`, valor: v }))
      await db.rubricas.put({
        id: 'r1', titulo: 'Rúbrica e2e', niveles,
        criterios: titulos.map((titulo, k) => ({ id: `k${k}`, titulo })),
      } as never)
      await db.columnas.put({
        id: 'col-r', grupoId: 'g1', trimestre: 1, titulo: 'UD1 · Rúbrica', tipo: 'rubrica',
        rubricaId: 'r1', orden: 0, pesoUd: 0,
      } as never)
    },
    { titulos: CRITERIOS.slice(0, criterios) },
  )
  await page.goto('/#/cuaderno/g1')
}

const celdaCuaderno = (page: Page, i: string) => page.locator(`td[data-celda="col-r|a${i}"] button`)

const sinScrollLateral = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

const hojaRubrica = (page: Page) => page.getByRole('dialog', { name: 'UD1 · Rúbrica' })

test('escritorio: la hoja ocupa el área de contenido, sin tirador', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio')
  await sembrar(page, 4)
  await celdaCuaderno(page, '00').click()
  const panel = hojaRubrica(page)
  const caja = (await panel.boundingBox())!
  // 240 px de barra lateral + 16 por lado; casi todo el alto.
  expect(Math.round(caja.x)).toBe(256)
  // El ancho útil descuenta la barra de scroll del navegador, si la reserva.
  const util = await panel.evaluate((p) => p.parentElement!.clientWidth)
  expect(Math.round(caja.width)).toBe(util - 272)
  expect(caja.height).toBeGreaterThan(900 * 0.94)
  await expect(panel.locator('[data-tirador]')).toBeHidden()
  const anchos = await panel
    .locator('thead th')
    .evaluateAll((ths) => ths.slice(1, -1).map((t) => t.getBoundingClientRect().width))
  expect(Math.min(...anchos)).toBeGreaterThanOrEqual(219)
  // Cuatro criterios caben: sin scroll horizontal y con el texto sin cortar.
  const zona = panel.locator('[data-desplazable]')
  expect(await zona.evaluate((z) => z.scrollWidth - z.clientWidth)).toBeLessThanOrEqual(0)
  const cortados = await panel
    .locator('thead th')
    .evaluateAll((ths) => ths.filter((t) => t.scrollWidth > t.clientWidth + 1).length)
  expect(cortados).toBe(0)
  await page.screenshot({ path: info.outputPath('rubrica.png') })
  // La cabecera queda fija al desplazar en vertical.
  const antes = (await panel.locator('thead th').first().boundingBox())!
  await zona.evaluate((z) => (z.scrollTop = 400))
  const despues = (await panel.locator('thead th').first().boundingBox())!
  expect(Math.round(despues.y)).toBe(Math.round(antes.y))
})

test('móvil: la hoja no cambia de ancho ni genera scroll lateral de página', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil')
  await sembrar(page)
  await celdaCuaderno(page, '00').click()
  const panel = hojaRubrica(page)
  const caja = (await panel.boundingBox())!
  expect(caja.x).toBe(0)
  expect(caja.width).toBe(390)
  expect(caja.height).toBeLessThanOrEqual(844 * 0.9 + 1)
  await expect(panel.locator('[data-tirador]')).toBeVisible()
  // Los criterios conservan su ancho de móvil (140–220 px).
  const anchos = await panel
    .locator('thead th')
    .evaluateAll((ths) => ths.slice(1, -1).map((t) => t.getBoundingClientRect().width))
  expect(Math.max(...anchos)).toBeLessThanOrEqual(221)
  expect(await sinScrollLateral(page)).toBe(true)
  await page.screenshot({ path: info.outputPath('rubrica.png') })
})

// En los dos proyectos: escritorio y móvil.
test('se abre en el alumno pulsado, con foco en su primer criterio sin nivel', async ({ page }) => {
  await sembrar(page)
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts')
    await db.valores.put({
      id: 'v1', columnaId: 'col-r', alumnoId: 'a23', rubrica: { k0: 'n3' }, actualizado: Date.now(),
    } as never)
  })
  await celdaCuaderno(page, '23').click()
  const panel = hojaRubrica(page)
  const fila = panel.locator('tbody tr[data-resaltada]')
  await expect(fila).toContainText('Nombre23')
  await expect(panel.locator('[data-celda="23:0"]')).toHaveText('3')
  const celda = panel.locator('[data-celda="23:1"]')
  await expect(celda).toBeFocused()
  await expect(celda).toBeInViewport()
  // Dentro de la zona desplazable, no tapada por la cabecera fija.
  const cabecera = (await panel.locator('thead').boundingBox())!
  expect((await celda.boundingBox())!.y).toBeGreaterThanOrEqual(cabecera.y + cabecera.height - 1)
  expect(await sinScrollLateral(page)).toBe(true)

  // Teclado: Enter abre las opciones, otro Enter marca y avanza.
  await page.getByRole('radio', { name: 'Siguiente criterio' }).click()
  await celda.press('Enter')
  const opciones = page.getByRole('dialog', { name: /Nombre23.*Lanza/ })
  await opciones.getByRole('button', { name: /Nivel 2/ }).press('Enter')
  await expect(page.getByRole('dialog', { name: /Nombre23.*Colabora/ })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('«Siguiente alumno» avanza desde la fila abierta y el resaltado la acompaña', async ({ page }) => {
  await sembrar(page)
  await celdaCuaderno(page, '23').click()
  const panel = hojaRubrica(page)
  await expect(panel.locator('[data-celda="23:0"]')).toBeFocused()
  await page.getByRole('radio', { name: 'Siguiente alumno' }).click()
  await panel.locator('[data-celda="23:0"]').click()
  await page.getByRole('dialog', { name: /Nombre23/ }).getByRole('button', { name: /Nivel 4/ }).click()
  await expect(page.getByRole('dialog', { name: /Nombre24.*Coordina/ })).toBeVisible()
  const fila = panel.locator('tbody tr[data-resaltada]')
  await expect(fila).toHaveCount(1)
  await expect(fila).toContainText('Nombre24')
})
