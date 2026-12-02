import { expect, test } from '@playwright/test'

import { focusEditor } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

test('keeps the cursor in a block that did not change', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')

  await page.evaluate(() => {
    window.__crepe__.setMarkdown('First\n\nSecond, changed\n')
  })
  await page.keyboard.type('!')

  expect(await page.evaluate(() => window.__crepe__.getMarkdown())).toBe(
    'First!\n\nSecond, changed\n'
  )
})

test('waits for an IME composition to end', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Composition is driven through CDP')

  await focusEditor(page)
  await page.keyboard.type('Text')

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', {
    text: 'ni',
    selectionStart: 2,
    selectionEnd: 2,
  })
  expect(
    await page.evaluate(() =>
      window.__crepe__.editor.action(
        (ctx) => ctx.get<{ composing: boolean }, string>('editorView').composing
      )
    )
  ).toBe(true)

  const markdown = await page.evaluate(() => {
    window.__crepe__.setMarkdown('Replaced\n')
    return window.__crepe__.getMarkdown()
  })
  // The composition is still going on: nothing changed yet.
  expect(markdown).not.toBe('Replaced\n')

  await cdp.send('Input.insertText', { text: '\u4f60' })

  await expect
    .poll(() => page.evaluate(() => window.__crepe__.getMarkdown()))
    .toBe('Replaced\n')
})
