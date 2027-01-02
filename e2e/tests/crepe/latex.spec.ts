import { expect, test, type Page } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

test('latex block preview toggle', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('$$')
  await page.keyboard.press('Enter')

  const codeBlock = page.locator('.milkdown-code-block')
  const codemirror = codeBlock.locator('.codemirror-host')
  const preview = codeBlock.locator('.preview')
  const codeTools = codeBlock.locator('.tools')
  const previewToggleButton = codeTools.locator('.preview-toggle-button')

  await expect(codeBlock).toBeVisible()

  // when code block is empty, preview toggle button is not visible
  await codeTools.hover()
  await expect(previewToggleButton).not.toBeVisible()

  await page.keyboard.press('ArrowUp')
  await page.keyboard.type('E=mc^2')

  await expect(preview).toBeVisible()
  const markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$$\nE=mc^2\n$$')

  await codeTools.hover()
  await expect(previewToggleButton).toBeVisible()

  await expect(codemirror).toBeVisible()
  await previewToggleButton.click()
  await expect(codemirror).not.toBeVisible()

  await previewToggleButton.click()
  await expect(codemirror).toBeVisible()
})

test('latex inline', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('$E=mc^2$')

  const inlineLatex = page.locator('span[data-type="math_inline"]')
  const inlineLatexInput = page.locator('.milkdown-latex-inline-edit')
  const inlineLatexInputConfirm = inlineLatexInput.locator('button')

  await expect(inlineLatex).toBeVisible()

  let markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$E=mc^2$')

  await page.keyboard.press('ArrowLeft')
  await expect(inlineLatexInput).toBeVisible()

  await inlineLatexInput.click()
  await waitNextFrame(page)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('3')
  await page.keyboard.press('Enter')

  markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$E=mc^3$')

  await inlineLatexInput.click()
  await waitNextFrame(page)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('4')
  await inlineLatexInputConfirm.click()

  markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$E=mc^4$')
})

async function editInlineMath(page: Page) {
  await focusEditor(page)
  await setMarkdown(page, 'one $x$\n\nsecond')
  await page.locator('span[data-type="math_inline"]').click()
  const tooltip = page.locator('.milkdown-latex-inline-edit')
  await expect(tooltip).toBeVisible()
  await tooltip.locator('.ProseMirror').click()
  await page.keyboard.type('yy')
  return tooltip
}

test('a click on another paragraph saves inline math and moves the caret', async ({
  page,
}) => {
  const tooltip = await editInlineMath(page)
  await page.locator('.editor p').nth(1).click()
  await expect(tooltip).toBeHidden()
  await waitNextFrame(page)
  await page.keyboard.type('X')

  const [first, second] = (await getMarkdown(page)).split('\n\n')
  expect(first).toContain('yy')
  expect(second).toContain('X')
})

test('a click on a control outside the editor saves inline math and keeps the focus there', async ({
  page,
}) => {
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'outside'
    document.body.prepend(field)
  })
  const tooltip = await editInlineMath(page)
  const outside = page.locator('#outside')
  await outside.click()
  await expect(tooltip).toBeHidden()
  await waitNextFrame(page)
  await waitNextFrame(page)

  await expect(outside).toBeFocused()
  expect(await getMarkdown(page)).toContain('yy')
})

test('Escape drops the change of inline math, and a click opens it again', async ({
  page,
}) => {
  const tooltip = await editInlineMath(page)
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
  expect(await getMarkdown(page)).toContain('one $x$')

  await page.locator('span[data-type="math_inline"]').click()
  await expect(tooltip).toBeVisible()
})

test('latex inline followed by a digit stays math after a reload', async ({
  page,
}) => {
  await focusEditor(page)
  await page.keyboard.type('$x$2')

  const inlineLatex = page.locator('span[data-type="math_inline"]')
  await expect(inlineLatex).toBeVisible()

  const markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$x$&#x32;')

  await setMarkdown(page, markdown)
  await expect(inlineLatex).toBeVisible()
  expect(await getMarkdown(page)).toEqual(markdown)
})

test('latex inline edited to end with a space stays math after a reload', async ({
  page,
}) => {
  await focusEditor(page)
  await page.keyboard.type('$x$')

  const inlineLatex = page.locator('span[data-type="math_inline"]')
  const inlineLatexInput = page.locator('.milkdown-latex-inline-edit')
  await expect(inlineLatex).toBeVisible()

  await page.keyboard.press('ArrowLeft')
  await expect(inlineLatexInput).toBeVisible()
  await inlineLatexInput.click()
  await waitNextFrame(page)
  await page.keyboard.type(' ')
  await page.keyboard.press('Enter')

  const markdown = await getMarkdown(page)
  expect(markdown.trim()).toEqual('$x$')

  await setMarkdown(page, markdown)
  await expect(inlineLatex).toBeVisible()
  expect(await getMarkdown(page)).toEqual(markdown)
})

test('latex inline with a pipe stays in its table cell after a reload', async ({
  page,
}) => {
  await setMarkdown(page, '| a | b |\n| - | - |\n| c | d |')

  const cells = page.locator('.milkdown td')
  const inlineLatex = cells.first().locator('span[data-type="math_inline"]')
  await cells.first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' $|x|$')
  await expect(inlineLatex).toBeVisible()

  const markdown = await getMarkdown(page)
  expect(markdown).toContain('| c $\\|x\\|$ | d |')

  await setMarkdown(page, markdown)
  await expect(cells).toHaveCount(2)
  await expect(inlineLatex).toHaveAttribute('data-value', '|x|')
  expect(await getMarkdown(page)).toEqual(markdown)
})
