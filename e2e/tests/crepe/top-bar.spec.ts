import { expect, type Page, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-top-bar/')
})

test('runs a top bar button from the keyboard', async ({ page }) => {
  await setMarkdown(page, 'text')
  await focusEditor(page)
  await waitNextFrame(page)

  const bulletList = page.locator('[data-top-bar-item="bullet-list"]')
  await expect(bulletList).toHaveAttribute('aria-label', 'Bullet list')
  await bulletList.focus()
  await page.keyboard.press('Enter')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('* text')

  await page.keyboard.press('Space')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('text')
})

test('selects a heading from the keyboard', async ({ page, browserName }) => {
  await setMarkdown(page, 'text')
  await focusEditor(page)
  await waitNextFrame(page)

  const toggle = page.locator('.top-bar-heading-button')
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  // WebKit on macOS does not move the focus to a button with Tab, the
  // same as Safari. Option-Tab does.
  const tab =
    browserName === 'webkit' && process.platform === 'darwin'
      ? 'Alt+Tab'
      : 'Tab'
  // Paragraph, then Heading 1, then Heading 2.
  await page.keyboard.press(tab)
  await page.keyboard.press(tab)
  await page.keyboard.press(tab)
  await page.keyboard.press('Enter')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('## text')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toBeFocused()
})

/// Put the selection at `pos`, with a selection of the type that is there.
async function selectAt(page: Page, pos: number) {
  await page.evaluate((pos) => {
    const view = window.__view__
    const TextSelection = view.state.selection.constructor as unknown as {
      create: (doc: unknown, pos: number) => never
    }
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
    )
  }, pos)
}

test('types at the selection of the state after Tab from the top bar', async ({
  page,
}) => {
  await setMarkdown(page, 'first\n\nsecond')
  await focusEditor(page)
  // The end of `second`.
  await selectAt(page, 14)
  await waitNextFrame(page)

  // The last button of the top bar is just before the editor.
  await page.locator('[data-top-bar-item="hr"]').focus()
  // A change of the selection while the editor has no focus, as a
  // command from the top bar makes. The end of `first`.
  await selectAt(page, 6)
  await page.keyboard.press('Tab')
  await expect(page.locator('.editor')).toBeFocused()
  await page.keyboard.type('X')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('firstX\n\nsecond')
})

test('keeps the selection after a top bar command that changes only the document', async ({
  page,
}) => {
  await setMarkdown(page, 'first\n\nsecond')
  await focusEditor(page)
  // Select `second`.
  await page.evaluate(() => {
    const view = window.__view__
    const TextSelection = view.state.selection.constructor as unknown as {
      create: (doc: unknown, from: number, to: number) => never
    }
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 8, 14))
    )
  })
  await waitNextFrame(page)

  const bold = page.locator('[data-top-bar-item="bold"]')
  await bold.focus()
  // The command makes `second` bold and keeps the selection where it is.
  await page.keyboard.press('Enter')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('first\n\n**second**')

  await page.locator('[data-top-bar-item="hr"]').focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('.editor')).toBeFocused()
  await page.keyboard.type('X')
  await waitNextFrame(page)
  expect((await getMarkdown(page)).trim()).toBe('first\n\n**X**')
})
