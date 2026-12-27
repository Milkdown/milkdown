import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-mermaid/')
})

test('adds a diagram from the slash menu', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('/Diagram')
  const slashMenu = page.locator('.milkdown-slash-menu')
  await expect(slashMenu).toBeVisible()
  await page.keyboard.press('Enter')

  const codeBlock = page.locator('.milkdown-code-block')
  await expect(codeBlock).toBeVisible()
  await expect(codeBlock.locator('.language-button')).toContainText('mermaid')

  await codeBlock.locator('.cm-content').click()
  await page.keyboard.type('flowchart LR\nA --> B')

  const diagram = codeBlock.locator('.preview .milkdown-mermaid svg')
  await expect(diagram).toBeVisible()
  expect((await getMarkdown(page)).trim()).toBe(
    '```mermaid\nflowchart LR\nA --> B\n```'
  )
})

test('shows the error of a diagram that is not valid', async ({ page }) => {
  await setMarkdown(page, '```mermaid\nflowchart LR\n  A -->\n```\n')

  const error = page.locator('.milkdown-code-block .milkdown-mermaid-error')
  await expect(error).toContainText('Expected a node id')
})

test('shows the last diagram after quick edits', async ({ page }) => {
  await setMarkdown(page, '```mermaid\nflowchart LR\n  A --> B\n```\n')
  const codeBlock = page.locator('.milkdown-code-block')
  await expect(codeBlock.locator('.preview svg')).toBeVisible()

  await codeBlock.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' --> Last')

  await expect(codeBlock.locator('.preview svg')).toContainText('Last')
})

test('highlights a diagram with the language service', async ({ page }) => {
  await setMarkdown(page, '```mermaid\nflowchart LR\n  A[Write] --> B\n```\n')
  const line = page.locator('.milkdown-code-block .cm-line').nth(1)
  const colorOf = (text: string) =>
    line
      .locator('span:not(:has(span))', { hasText: new RegExp(`^${text}$`) })
      .first()
      .evaluate((span) => getComputedStyle(span).color)

  // The stream parser reads the label and the node as the same kind of
  // word. The language service marks the label as a string.
  await expect
    .poll(async () => (await colorOf('Write')) !== (await colorOf('A')))
    .toBe(true)
})
