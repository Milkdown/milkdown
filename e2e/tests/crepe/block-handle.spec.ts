import type { Locator } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

async function centerOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('cannot measure element')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

test('should be able to drag and drop a list item', async ({ page }) => {
  const editor = page.locator('.editor')
  await focusEditor(page)
  await setMarkdown(page, '- item 1\n- item 2\n- item 3\n- item 4\n')
  await waitNextFrame(page)

  const items = editor.locator('ul li')
  await expect(items).toHaveCount(4)

  await items.nth(1).hover()
  const blockHandle = page.locator('.milkdown-block-handle')
  await expect(blockHandle).toBeVisible()

  // The first operation item is the add button, the second one is the drag
  // handle.
  const { x: originX, y: originY } = await centerOf(
    blockHandle.locator('.operation-item').nth(1)
  )
  const { x: targetX, box: targetBox } = await centerOf(items.nth(3))

  await page.mouse.move(originX, originY)
  await page.mouse.down()
  // Two moves: the first one starts the native drag, the second one lands on
  // the bottom half of the last item so the drop point is after it.
  await page.mouse.move(targetX, targetBox.y, { steps: 10 })
  await waitNextFrame(page)
  await page.mouse.move(targetX, targetBox.y + targetBox.height - 2, {
    steps: 5,
  })
  await waitNextFrame(page)
  await page.mouse.up()
  await waitNextFrame(page)

  // The moved item should not leave an empty item behind.
  await expect(items).toHaveCount(4)
  await expect(items.nth(0)).toContainText('item 1')
  await expect(items.nth(1)).toContainText('item 3')
  await expect(items.nth(2)).toContainText('item 4')
  await expect(items.nth(3)).toContainText('item 2')
})

test('should add after the block under the pointer when the document changes', async ({
  page,
}) => {
  const editor = page.locator('.editor')
  await focusEditor(page)
  await setMarkdown(page, 'a\n\nb\n\nc\n')
  await waitNextFrame(page)

  const paragraphs = editor.locator('p')
  await expect(paragraphs).toHaveCount(3)
  const { box } = await centerOf(paragraphs.nth(1))
  await page.mouse.move(box.x + 4, box.y + box.height / 2)
  const blockHandle = page.locator('.milkdown-block-handle')
  // A hidden handle only has `opacity: 0`, which `toBeVisible` accepts.
  await expect(blockHandle).toHaveAttribute('data-show', 'true')

  // The document changes without a pointer move: "a" is now under the
  // pointer.
  await setMarkdown(page, 'zero zero zero\n\na\n\nb\n\nc\n')
  await expect(paragraphs).toHaveCount(4)
  await expect
    .poll(async () => {
      const handle = await blockHandle.boundingBox()
      const a = await paragraphs.nth(1).boundingBox()
      return handle && a ? Math.abs(handle.y - a.y) < a.height : false
    })
    .toBe(true)

  await blockHandle.locator('.operation-item').first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.type('new')
  await expect(paragraphs.nth(2)).toHaveText('new')
  await expect(paragraphs.nth(1)).toHaveText('a')
  await expect(paragraphs.nth(3)).toHaveText('b')
})

test('should keep the handle hidden after adding a block', async ({ page }) => {
  const editor = page.locator('.editor')
  await focusEditor(page)
  await setMarkdown(page, 'a\n\nb\n')
  await waitNextFrame(page)

  const paragraphs = editor.locator('p')
  await paragraphs.nth(1).hover()
  const blockHandle = page.locator('.milkdown-block-handle')
  await expect(blockHandle).toHaveAttribute('data-show', 'true')

  // Adding changes the document under the resting pointer, which must not
  // bring back the handle that the add button hid.
  await blockHandle.locator('.operation-item').first().click()
  await expect(page.locator('.milkdown-slash-menu')).toBeVisible()
  await waitNextFrame(page)
  await waitNextFrame(page)
  await expect(blockHandle).toHaveAttribute('data-show', 'false')
})

test('should keep the slash menu open after adding a block in a list item', async ({
  page,
}) => {
  const editor = page.locator('.editor')
  await focusEditor(page)
  await setMarkdown(page, '- initial\n\n  second line\n')
  await waitNextFrame(page)

  // The second paragraph of the item: the new block lands in the item too.
  await editor.locator('li p').nth(1).hover()
  const blockHandle = page.locator('.milkdown-block-handle')
  await expect(blockHandle).toHaveAttribute('data-show', 'true')
  await blockHandle.locator('.operation-item').first().click()

  // The menu rechecks itself after a debounce. It must still be open then.
  const slashMenu = page.locator('.milkdown-slash-menu')
  await page.waitForTimeout(100)
  await expect(slashMenu).toHaveAttribute('data-show', 'true')

  await slashMenu.locator('li span').getByText('Quote', { exact: true }).click()
  await expect(slashMenu).toHaveAttribute('data-show', 'false')
  await page.keyboard.type('new')
  expect(await getMarkdown(page)).toBe(
    '- initial\n\n  second line\n\n  > new\n'
  )
})
