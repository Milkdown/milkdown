import { expect, test, type Page } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
  await focusEditor(page)
  await setMarkdown(page, '[docs](https://a.dev)\n\nsecond')
})

async function editLink(page: Page, href: string) {
  await page.locator('.editor a').hover()
  await page.locator('.milkdown-link-preview .link-edit-button').click()
  const input = page.locator('.milkdown-link-edit input')
  await expect(input).toBeFocused()
  await input.fill(href)
  return input
}

test('a click on another paragraph saves the link and moves the caret', async ({
  page,
}) => {
  const input = await editLink(page, 'https://b.dev')
  await page.locator('.editor p').nth(1).click()
  await expect(input).toBeHidden()
  await waitNextFrame(page)
  await page.keyboard.type('X')

  const markdown = await getMarkdown(page)
  expect(markdown).toContain('[docs](https://b.dev)\n')
  expect(markdown.split('\n\n')[1]).toContain('X')
})

test('a click on a control outside the editor saves the link and keeps the focus there', async ({
  page,
}) => {
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'outside'
    document.body.prepend(field)
  })
  const input = await editLink(page, 'https://b.dev')
  const outside = page.locator('#outside')
  await outside.click()
  await expect(input).toBeHidden()
  await waitNextFrame(page)
  await waitNextFrame(page)

  await expect(outside).toBeFocused()
  expect(await getMarkdown(page)).toContain('[docs](https://b.dev)')
})

test('Escape discards the link and gives the focus back to the editor', async ({
  page,
}) => {
  const input = await editLink(page, 'https://b.dev')
  await input.press('Escape')
  await expect(input).toBeHidden()

  await expect(page.locator('.editor')).toBeFocused()
  expect(await getMarkdown(page)).toContain('[docs](https://a.dev)')
})
