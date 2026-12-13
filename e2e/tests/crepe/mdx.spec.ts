import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-mdx/')
})

test('insert a block component from the slash menu', async ({ page }) => {
  const editor = page.locator('.editor')
  const slashMenu = page.locator('.milkdown-slash-menu')

  await focusEditor(page)
  await page.keyboard.type('/call')
  await expect(slashMenu).toBeVisible()
  const items = slashMenu.locator('.menu-group li')
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText('Callout')

  await page.keyboard.press('Enter')
  await expect(slashMenu).not.toBeVisible()

  const component = editor.locator('div[data-type="mdx-jsx-flow"]')
  await expect(component).toHaveCount(1)
  await expect(component.locator('.milkdown-mdx-jsx-label')).toHaveText(
    '<Callout type="info">'
  )

  await page.keyboard.type('Hello')
  await expect(component.locator('.milkdown-mdx-jsx-content p')).toHaveText(
    'Hello'
  )

  const markdown = await getMarkdown(page)
  expect(markdown).toBe('<Callout type="info">\n  Hello\n</Callout>\n')
})

test('insert a component with no content from the slash menu', async ({
  page,
}) => {
  const slashMenu = page.locator('.milkdown-slash-menu')

  await focusEditor(page)
  await page.keyboard.type('/chart')
  await expect(slashMenu.locator('.menu-group li')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(slashMenu).not.toBeVisible()
  await page.keyboard.type('After')

  const markdown = await getMarkdown(page)
  expect(markdown).toBe('<Chart />\n\nAfter\n')
})
