import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-emoji/')
})

const menuOf = (page: Page) => page.locator('.milkdown-emoji-menu')

/// The menu is under the text `text`, near its end.
async function expectUnder(page: Page, text: string) {
  const menu = (await menuOf(page).boundingBox())!
  const block = (await page
    .locator('.editor p', { hasText: text })
    .last()
    .boundingBox())!
  expect(menu.y).toBeGreaterThanOrEqual(block.y + block.height / 2)
  expect(menu.y).toBeLessThan(block.y + block.height + 24)
  expect(menu.x).toBeGreaterThanOrEqual(block.x - 8)
}

test('replaces a shortcode and suggests emoji', async ({ page }) => {
  const menu = menuOf(page)
  await focusEditor(page)
  await page.keyboard.type('hi :smile: :hear')
  await expect(menu).toBeVisible()
  await expect(menu.locator('li')).toHaveCount(8)
  await expectUnder(page, ':hear')

  await page.keyboard.type('t')
  await expect(menu.locator('li.active')).toContainText('heart')
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  expect(await getMarkdown(page)).toBe('hi 😄 ❤️\n')
})

test('takes an emoji on a click and keeps the focus', async ({ page }) => {
  await focusEditor(page)
  await page.keyboard.type('a :tada')
  await menuOf(page).locator('li').first().click()
  await page.keyboard.type(' b')
  expect(await getMarkdown(page)).toBe('a 🎉 b\n')
})

test('Tab takes an emoji in a list item, and does not indent it', async ({
  page,
}) => {
  await setMarkdown(page, '- a\n- b\n')
  await page.locator('.editor p', { hasText: 'b' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' :tada')
  await expect(menuOf(page)).toBeVisible()
  await expectUnder(page, ':tada')
  await page.keyboard.press('Tab')
  expect(await getMarkdown(page)).toMatch(/^[*-] a\n[*-] b 🎉\n$/)
})

test('the keys stay in the menu in a table', async ({ page }) => {
  await setMarkdown(page, '| a | b |\n| - | - |\n| c | d |\n| e | f |\n')
  const cell = page.locator('.editor td', { hasText: 'c' })
  await cell.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' :sm')
  const items = menuOf(page).locator('li')
  await expect(items.first()).toHaveClass(/active/)
  await expectUnder(page, ':sm')

  await page.keyboard.press('ArrowDown')
  await expect(items.nth(1)).toHaveClass(/active/)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Tab')
  await expect(cell).toHaveText('c 😃')
  // The cursor did not go to the next cell.
  await page.keyboard.type('x')
  await expect(cell).toHaveText('c 😃x')
})
