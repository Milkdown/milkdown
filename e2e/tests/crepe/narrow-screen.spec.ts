import type { Locator, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { focusEditor, setMarkdown, waitNextFrame } from '../misc'

const narrow = { width: 320, height: 568 }

async function expectInViewport(page: Page, locator: Locator) {
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  if (!box) throw new Error('cannot measure element')
  const width = page.viewportSize()?.width ?? 0
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(narrow)
  await page.goto('/crepe/')
})

test('gives the text the width of a narrow screen', async ({ page }) => {
  await focusEditor(page)
  await setMarkdown(page, 'A paragraph on a narrow screen.')
  await waitNextFrame(page)

  const paragraph = page.locator('.editor p').first()
  const box = await paragraph.boundingBox()
  expect(box?.width).toBeGreaterThan(240)
})

test('hides the block handle on a narrow screen', async ({ page }) => {
  await focusEditor(page)
  await setMarkdown(page, 'A paragraph on a narrow screen.')
  await waitNextFrame(page)

  const blockHandle = page.locator('.milkdown-block-handle')
  await page.locator('.editor p').first().hover()
  await expect(blockHandle).toHaveAttribute('data-show', 'true')
  await expect(blockHandle).toBeHidden()

  await page.setViewportSize({ width: 1024, height: 768 })
  await page.locator('.editor p').first().hover()
  await expect(blockHandle).toBeVisible()
})

test('keeps the slash menu in a narrow screen', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('/')

  const slashMenu = page.locator('.milkdown-slash-menu')
  await expectInViewport(page, slashMenu)

  const groups = await slashMenu.locator('.menu-groups').boundingBox()
  expect(groups?.height).toBeLessThanOrEqual(narrow.height / 2)
})

test('moves the slash menu left when the caret is near the right edge', async ({
  page,
}) => {
  await focusEditor(page)
  await setMarkdown(page, '> > > > > x')
  await waitNextFrame(page)

  await page.locator('.editor p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('/')

  await expectInViewport(page, page.locator('.milkdown-slash-menu'))
})

test('wraps the items of a toolbar wider than a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 240, height: 568 })
  await focusEditor(page)
  await setMarkdown(page, 'Some words on a narrow screen.')
  await waitNextFrame(page)

  await page
    .locator('.editor p')
    .first()
    .dblclick({ position: { x: 20, y: 10 } })
  const toolbar = page.locator('.milkdown-toolbar')
  await expectInViewport(page, toolbar)
  const box = await toolbar.boundingBox()
  expect(box?.height).toBeGreaterThan(44)
})

test('keeps the toolbar and the link tooltip in a narrow screen', async ({
  page,
}) => {
  await focusEditor(page)
  await setMarkdown(
    page,
    'Some words and a [link](https://milkdown.dev/a/very/long/path/to/somewhere).'
  )
  await waitNextFrame(page)

  await page
    .locator('.editor p')
    .first()
    .dblclick({ position: { x: 20, y: 10 } })
  await expectInViewport(page, page.locator('.milkdown-toolbar'))

  await page.locator('.editor a').first().hover()
  await expectInViewport(page, page.locator('.milkdown-link-preview'))
})
