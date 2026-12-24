import { expect, test } from '@playwright/test'

import { getMarkdown, select, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

for (const [label, markdown] of [
  ['bold', '**word**'],
  ['italic', '*word*'],
  ['strikethrough', '~~word~~'],
  ['nested', '**~~word~~**'],
  ['inline code', '`word`'],
  ['link', '[word](https://example.com)'],
] as const) {
  test(`types plain text after the ${label} mark at a paragraph end`, async ({
    page,
  }) => {
    await setMarkdown(page, markdown)
    await select(page, 5)

    await page.keyboard.press('ArrowRight')
    await waitNextFrame(page)
    await page.keyboard.type(' plain')

    expect(await getMarkdown(page)).toBe(`${markdown} plain\n`)
  })
}

test('keeps the mark active when typing at the end without an arrow', async ({
  page,
}) => {
  await setMarkdown(page, '**word**')
  await select(page, 5)
  await page.keyboard.type(' more')

  expect(await getMarkdown(page)).toBe('**word more**\n')
})

test('retains selection and arrow navigation around formatted text', async ({
  page,
}) => {
  await setMarkdown(page, '**word**\n\nnext')
  await select(page, 5)

  const selection = () =>
    page.evaluate(() => {
      const { anchor, head } = window.__view__.state.selection
      return { anchor, head }
    })

  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(selection).toEqual({ anchor: 5, head: 4 })

  await select(page, 5)
  await page.keyboard.press('ArrowRight')
  await waitNextFrame(page)
  expect(await selection()).toEqual({ anchor: 5, head: 5 })

  await page.keyboard.press('ArrowRight')
  await expect.poll(selection).toEqual({ anchor: 7, head: 7 })
})

test('does not exit a mark when Right points into right-to-left text', async ({
  page,
}) => {
  await setMarkdown(page, '**سلام**')
  await page.locator('.editor').evaluate((editor) => {
    editor.setAttribute('dir', 'rtl')
  })
  await select(page, 5)
  await page.keyboard.press('ArrowRight')

  await waitNextFrame(page)
  await page.keyboard.type('!')

  const paragraph = page.locator('.editor > p').first()
  await expect(paragraph).toContainText('!')
  expect(await paragraph.textContent()).toBe(
    await paragraph.locator('strong').textContent()
  )
})

test('exits trailing formatting with the native caret', async ({ page }) => {
  await page.goto('/crepe/?native-cursor')
  await setMarkdown(page, '**word**')
  await select(page, 5)
  await expect(page.locator('.editor')).not.toHaveClass(
    /virtual-cursor-enabled/
  )
  await page.keyboard.press('ArrowRight')
  await waitNextFrame(page)
  await page.keyboard.type(' plain')

  expect(await getMarkdown(page)).toBe('**word** plain\n')
})

test('allows navigation after native caret exits formatting', async ({
  page,
}) => {
  await page.goto('/crepe/?native-cursor')
  await setMarkdown(page, '**word**\n\nnext')
  await select(page, 5)

  const head = () => page.evaluate(() => window.__view__.state.selection.head)
  await page.keyboard.press('ArrowRight')
  await waitNextFrame(page)
  expect(await head()).toBe(5)

  await page.keyboard.press('ArrowRight')
  await expect.poll(head).toBe(7)
})
