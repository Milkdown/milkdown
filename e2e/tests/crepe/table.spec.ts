import { expect, test } from '@playwright/test'

import {
  focusEditor,
  getMarkdown,
  paste,
  setMarkdown,
  waitNextFrame,
} from '../../tests/misc'
import { TablePageObjectModel } from './table.pom'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

test('should be able to use column picker to delete a column', async ({
  page,
}) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()

  await expect(pom.cellsInRow(0)).toHaveCount(3)

  const firstCell = pom.cell(0, 0)

  await page.keyboard.type('First Cell')
  await expect(firstCell).toContainText('First Cell')

  await firstCell.hover()
  await expect(pom.colPicker()).toBeVisible()

  await pom.colPicker().click()
  await expect(pom.colButtonGroup()).toBeVisible()

  const deleteButton = pom.colButtonGroup().locator('button').last()
  await deleteButton.click()

  await expect(pom.cellsInRow(0)).toHaveCount(2)
})

test('should be able to drag and drop a column', async ({ page }) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()

  await page.keyboard.type('First Cell')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Second Cell')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Third Cell')

  const firstCell = pom.cell(0, 0)
  const secondCell = pom.cell(0, 1)
  const thirdCell = pom.cell(0, 2)

  await expect(firstCell).toContainText('First Cell')
  await expect(secondCell).toContainText('Second Cell')
  await expect(thirdCell).toContainText('Third Cell')

  await firstCell.hover()
  const colPicker = pom.colPicker()
  await expect(colPicker).toBeVisible()

  const {
    x: originX,
    y: originY,
    height,
  } = await colPicker.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      height: rect.height,
    }
  })

  const targetX = await thirdCell.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return rect.x + rect.width / 2
  })

  await page.mouse.move(originX, originY)
  await page.mouse.down()
  // try to move the mouse out of the table to make sure it works
  await page.mouse.move(targetX, originY - height, { steps: 10 })
  await waitNextFrame(page)

  const previewTable = pom.previewTable()
  await expect(previewTable).toHaveAttribute('data-direction', 'horizontal')
  await expect(pom.previewCells()).toHaveCount(3)
  await expect(pom.previewCellsInRow(0)).toHaveText('First Cell')
  await waitNextFrame(page)

  await page.mouse.up()

  await expect(firstCell).toContainText('Second Cell')
  await expect(secondCell).toContainText('Third Cell')
  await expect(thirdCell).toContainText('First Cell')
})

test('should be able to drag and drop a row', async ({ page }) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()

  await page.keyboard.type('First Cell')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('Second Cell')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('Third Cell')

  const firstCell = pom.cell(0, 0)
  const secondCell = pom.cell(1, 0)
  const thirdCell = pom.cell(2, 0)

  await expect(firstCell).toContainText('First Cell')
  await expect(secondCell).toContainText('Second Cell')
  await expect(thirdCell).toContainText('Third Cell')

  await firstCell.hover()
  const rowPicker = pom.rowPicker()
  await expect(rowPicker).toBeVisible()

  const {
    x: originX,
    y: originY,
    width,
  } = await rowPicker.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      width: rect.width,
    }
  })

  const targetY = await thirdCell.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return rect.y + rect.height / 2
  })

  await page.mouse.move(originX, originY)
  await page.mouse.down()
  // try to move the mouse out of the table to make sure it works
  await page.mouse.move(originX - width, targetY, { steps: 10 })
  await waitNextFrame(page)

  const previewTable = pom.previewTable()
  await expect(previewTable).toHaveAttribute('data-direction', 'vertical')
  await expect(pom.previewCells()).toHaveCount(3)
  await expect(pom.previewCell(0, 0)).toHaveText('First Cell')
  await waitNextFrame(page)

  await page.mouse.up()

  await expect(firstCell).toContainText('Second Cell')
  await expect(secondCell).toContainText('Third Cell')
  await expect(thirdCell).toContainText('First Cell')
})

const zoomedTable =
  '| Name | Age |\n| --- | --- |\n| Alice | 30 |\n| Bob | 25 |\n'

test('the drag preview and the drop line of a row fit the zoomed page', async ({
  page,
}) => {
  await page.addStyleTag({ content: 'body { zoom: 1.5 }' })
  const pom = new TablePageObjectModel(page)
  await setMarkdown(page, zoomedTable)

  await pom.cell(1, 0).hover()
  await expect(pom.rowPicker()).toBeVisible()
  const picker = (await pom.rowPicker().boundingBox())!
  const row = (await pom.row(1).boundingBox())!
  const x = picker.x + picker.width / 2
  const y = picker.y + picker.height / 2

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 10, { steps: 5 })

  const preview = pom.previewTable()
  await expect(preview).toHaveAttribute('data-show', 'true')
  await page.mouse.move(x, y + 20, { steps: 5 })
  await expect
    .poll(async () => {
      const box = (await preview.boundingBox())!
      return {
        width: Math.abs(box.width - row.width) < 2,
        height: Math.abs(box.height - row.height) < 2,
        center: Math.abs(box.y + box.height / 2 - (y + 20)) < 5,
      }
    })
    .toEqual({ width: true, height: true, center: true })
  const dropLine = pom.tableBlock().locator('[data-role="x-line-drag-handle"]')
  await expect(dropLine).toHaveAttribute('data-show', 'true')
  const table = (await pom.editorTable().boundingBox())!
  await expect
    .poll(async () =>
      Math.abs((await dropLine.boundingBox())!.width - table.width)
    )
    .toBeLessThan(2)
  await page.mouse.up()
})

test('the drag preview and the drop line of a column fit the zoomed page', async ({
  page,
}) => {
  await page.addStyleTag({ content: 'body { zoom: 1.5 }' })
  const pom = new TablePageObjectModel(page)
  await setMarkdown(page, zoomedTable)

  await pom.cell(0, 1).hover()
  await expect(pom.colPicker()).toBeVisible()
  const picker = (await pom.colPicker().boundingBox())!
  const column = (await pom.cell(0, 1).boundingBox())!
  const table = (await pom.editorTable().boundingBox())!
  const x = picker.x + picker.width / 2
  const y = picker.y + picker.height / 2

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 10, y, { steps: 5 })

  const preview = pom.previewTable()
  await expect(preview).toHaveAttribute('data-show', 'true')
  await page.mouse.move(x + 20, y, { steps: 5 })
  await expect
    .poll(async () => {
      const box = (await preview.boundingBox())!
      return {
        width: Math.abs(box.width - column.width) < 2,
        height: Math.abs(box.height - table.height) < 2,
        center: Math.abs(box.x + box.width / 2 - (x + 20)) < 5,
      }
    })
    .toEqual({ width: true, height: true, center: true })
  const dropLine = pom.tableBlock().locator('[data-role="y-line-drag-handle"]')
  await expect(dropLine).toHaveAttribute('data-show', 'true')
  await expect
    .poll(async () =>
      Math.abs((await dropLine.boundingBox())!.height - table.height)
    )
    .toBeLessThan(2)
  await page.mouse.up()
})

test('the add line is as long as the table when the page is zoomed', async ({
  page,
}) => {
  await page.addStyleTag({ content: 'body { zoom: 1.5 }' })
  const pom = new TablePageObjectModel(page)
  await setMarkdown(page, zoomedTable)

  const table = (await pom.editorTable().boundingBox())!
  const cell = (await pom.cell(1, 1).boundingBox())!
  const rowLine = pom.tableBlock().locator('[data-role="x-line-drag-handle"]')
  const colLine = pom.tableBlock().locator('[data-role="y-line-drag-handle"]')

  await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height - 3)
  await expect(rowLine).toHaveAttribute('data-show', 'true')
  await expect
    .poll(async () =>
      Math.abs((await rowLine.boundingBox())!.width - table.width)
    )
    .toBeLessThan(2)

  await page.mouse.move(cell.x + cell.width - 3, cell.y + cell.height / 2)
  await expect(colLine).toHaveAttribute('data-show', 'true')
  await expect
    .poll(async () =>
      Math.abs((await colLine.boundingBox())!.height - table.height)
    )
    .toBeLessThan(2)
})

test('clicking a cell selects it, also when leaving a cell selection', async ({
  page,
}) => {
  await setMarkdown(
    page,
    '| Name | Age |\n| --- | --- |\n| Alice | 30 |\n| Bob | 25 |\n'
  )
  const pom = new TablePageObjectModel(page)
  const alice = pom.cell(1, 0)
  const age = pom.cell(1, 1)
  const bob = pom.cell(2, 0)

  const selection = () =>
    page.evaluate(() => {
      const { selection } = window.__view__.state
      const node =
        'node' in selection ? (selection.node as { textContent: string }) : null
      return {
        type: selection.toJSON().type as string,
        text: node?.textContent ?? null,
      }
    })

  await alice.click()
  await expect.poll(selection).toEqual({ type: 'node', text: 'Alice' })

  // A second click puts the caret in the cell, so a drag from there
  // selects cells.
  await alice.click()
  await expect.poll(selection).toMatchObject({ type: 'text' })
  const from = (await alice.boundingBox())!
  const to = (await age.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 5,
  })
  await page.mouse.up()
  await expect.poll(selection).toMatchObject({ type: 'cell' })

  await bob.click()
  await expect.poll(selection).toEqual({ type: 'node', text: 'Bob' })
})

const googleDocsTableWithoutHeader = `
<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-f6b4556f-7fff-8b1b-04af-fd6b1414db62"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /><col /></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">111</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">222</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">333</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">444</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">555</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">666</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">777</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">aaa</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">bbb</span></p></td></tr></tbody></table></div></b>
`.trim()

const expectedMarkdown = `
| 111 | 222 | 333 |
| :-- | :-- | :-- |
| 444 | 555 | 666 |
| 777 | aaa | bbb |
`.trim()

test('a key pressed before the cell is selected keeps the cell text', async ({
  page,
}) => {
  await setMarkdown(page, '| a | b |\n| - | - |\n| c | d |')
  const cells = page.locator('.milkdown td')
  const cell = cells.first()
  // Give the editor the focus first. The focus also needs a frame.
  await cells.last().click()
  await expect(page.locator('.editor')).toBeFocused()
  await waitNextFrame(page)

  // Hold the frame callbacks, as a busy main thread does.
  const frames = await page.evaluateHandle(() => {
    const requestFrame = window.requestAnimationFrame
    const held: FrameRequestCallback[] = []
    window.requestAnimationFrame = (callback) => held.push(callback)
    return {
      release: () => {
        window.requestAnimationFrame = requestFrame
        for (const callback of held) callback(performance.now())
      },
    }
  })
  await cell.click()
  await page.keyboard.press('ArrowLeft')
  await frames.evaluate(({ release }) => release())

  await page.keyboard.type('x')
  await expect(cell).toHaveText('xc')
})

test('paste missing header tables', async ({ page }) => {
  await focusEditor(page)
  await paste(page, {
    'text/html': googleDocsTableWithoutHeader,
  })
  await waitNextFrame(page)
  expect((await getMarkdown(page)).includes(expectedMarkdown)).toBeTruthy()

  // Ensure the table is interactive
  const pom = new TablePageObjectModel(page)
  const firstCell = pom.cell(0, 0)
  await firstCell.click()
  await page.keyboard.type('First Header Cell')
  await expect(firstCell).toContainText('First Header Cell')
})

const googleDocsThreeRowTable = `
<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-test"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /><col /></colgroup><tbody><tr style="height:0pt"><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>A1</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>B1</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>C1</span></p></td></tr><tr style="height:0pt"><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>A2</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>B2</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>C2</span></p></td></tr><tr style="height:0pt"><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>A3</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>B3</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>C3</span></p></td></tr></tbody></table></div></b>
`.trim()

test('paste google docs table promotes first row to header', async ({
  page,
}) => {
  await focusEditor(page)
  await paste(page, {
    'text/html': googleDocsThreeRowTable,
  })
  await waitNextFrame(page)
  const md = await getMarkdown(page)
  expect(md.includes('| A1 | B1 | C1 |')).toBeTruthy()
  expect(md.includes('| A2 | B2 | C2 |')).toBeTruthy()
  expect(md.includes('| A3 | B3 | C3 |')).toBeTruthy()
  // First row should be header, no empty <br /> headers
  expect(md.includes('<br />')).toBeFalsy()
})

test('paste google docs table promotes first row even when nested in wrapper', async ({
  page,
}) => {
  // Google Docs wraps tables in <b><div>...<table>...</table>...</div></b>
  // This tests that the paste rule traverses into wrapper nodes
  await focusEditor(page)
  await paste(page, {
    'text/html': googleDocsTableWithoutHeader,
  })
  await waitNextFrame(page)
  const md = await getMarkdown(page)
  // The table from googleDocsTableWithoutHeader is nested inside <b><div>
  // The paste rule should still find and fix it
  expect(md.includes('| 111 | 222 | 333 |')).toBeTruthy()
  expect(md.includes('| 444 | 555 | 666 |')).toBeTruthy()
  expect(md.includes('| 777 | aaa | bbb |')).toBeTruthy()
  // First row should be promoted to header, no empty <br /> headers
  expect(md.includes('<br />')).toBeFalsy()
})

const googleDocsSingleRowTable = `
<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-single"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /></colgroup><tbody><tr style="height:0pt"><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>Only1</span></p></td><td style="border:solid #000000 1pt;vertical-align:top;padding:5pt;"><p dir="ltr"><span>Only2</span></p></td></tr></tbody></table></div></b>
`.trim()

test('paste single row google docs table keeps empty header', async ({
  page,
}) => {
  await focusEditor(page)
  await paste(page, {
    'text/html': googleDocsSingleRowTable,
  })
  await waitNextFrame(page)
  const md = await getMarkdown(page)
  // Single row can't be promoted (would leave 0 data rows), so an empty
  // header row is kept. Empty cells serialize without a <br /> placeholder.
  expect(md.includes('<br />')).toBeFalsy()
  expect(/^\| +\| +\|$/m.test(md)).toBeTruthy()
  expect(md.includes('Only1')).toBeTruthy()
  expect(md.includes('Only2')).toBeTruthy()
})

// Case B: Real Google Docs HTML with multiple tables and text
const googleDocsMultiTableDocument = `<meta charset='utf-8'><meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-384d1cc7-7fff-bf64-4250-19e95cb0e0ca"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /><col /></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">111</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">222</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">333</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">444</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">555</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">666</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">777</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">aaa</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">bbb</span></p></td></tr></tbody></table></div><br /><br /><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /><col /></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">111</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">222</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">333</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">444</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">555</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">666</span></p></td></tr><tr style="height:0pt"><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">777</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">aaa</span></p></td><td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">bbb</span></p></td></tr></tbody></table></div><br /><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">123</span></p></b><br class="Apple-interchange-newline">`

test('paste google docs document with multiple tables (Case B)', async ({
  page,
}) => {
  await focusEditor(page)
  await paste(page, {
    'text/html': googleDocsMultiTableDocument,
  })
  await waitNextFrame(page)
  const md = await getMarkdown(page)

  // Both tables should be rendered as markdown tables
  // Count the number of table separators (| :-- |)
  const separatorMatches = md.match(/\| :--/g)
  expect(separatorMatches?.length).toBeGreaterThanOrEqual(6) // 3 cols x 2 tables

  // Text "123" should be present
  expect(md.includes('123')).toBeTruthy()

  // No empty <br /> header rows in tables
  const lines = md.split('\n')
  const headerLines = lines.filter(
    (l) => l.includes('<br />') && l.includes('|')
  )
  expect(headerLines.length).toBe(0)
})

test('hidden handles keep their buttons out of the tab order', async ({
  page,
}) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()

  // The handles show on hover and hide when the pointer leaves.
  await pom.cell(1, 1).hover()
  await page.mouse.move(0, 0)
  const addButtons = pom.tableBlock().locator('button.add-button')
  await expect(addButtons.first()).toBeHidden()
  await expect(addButtons.last()).toBeHidden()
})

test('a handle stays shown when the pointer comes back to it', async ({
  page,
}) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()

  await pom.cell(1, 1).hover()
  const rowHandle = pom.tableBlock().locator('[data-role="row-drag-handle"]')
  await expect(rowHandle).toHaveAttribute('data-show', 'true')

  // Leave the table and come back to the handle before it hides.
  await page.mouse.move(0, 0)
  await rowHandle.hover()
  await page.waitForTimeout(400)
  await expect(rowHandle).toHaveAttribute('data-show', 'true')
  await expect(rowHandle).toBeVisible()
})

test('should be able to use the column and row buttons from the keyboard', async ({
  page,
}) => {
  const pom = new TablePageObjectModel(page)
  await pom.addTable()
  await page.keyboard.type('First Cell')
  await expect(pom.cellsInRow(0)).toHaveCount(3)
  await expect(pom.rows()).toHaveCount(3)

  // The column buttons, then the button that adds a column.
  await page.keyboard.press('Alt+F10')
  const focused = page.locator(':focus')
  await expect(focused).toHaveAttribute('aria-label', 'Align column left')
  await page.keyboard.press('Shift+Tab')
  await expect(focused).toHaveAttribute('aria-label', 'Add column')
  await page.keyboard.press('Enter')
  await expect(pom.cellsInRow(0)).toHaveCount(4)
  await expect(pom.cell(0, 0)).toContainText('First Cell')
  await expect(pom.editor()).toBeFocused()

  // Escape moves the focus back to the editor.
  await page.keyboard.press('Alt+F10')
  await expect(focused).toHaveAttribute('aria-label', 'Align column left')
  await page.keyboard.press('Escape')
  await expect(pom.editor()).toBeFocused()

  // The row buttons of the second row.
  await pom.cell(1, 0).click()
  await pom.cell(1, 0).click()
  await page.keyboard.press('Alt+Shift+F10')
  await expect(focused).toHaveAttribute('aria-label', 'Delete row')
  await expect(focused).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(pom.rows()).toHaveCount(2)
})
