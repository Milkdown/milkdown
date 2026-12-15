import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe/')
})

test('should not be able to change language in readonly mode', async ({
  page,
}) => {
  const editor = page.locator('.editor')
  await focusEditor(page)
  await page.keyboard.type('```ts')
  await page.keyboard.press('Enter')
  await page.keyboard.type('console.log("Hello, world!")')
  const codeBlock = editor.locator('.milkdown-code-block')
  const languagePicker = page.locator('.language-button')
  const languagePickerMenu = page.locator('.language-picker')

  await expect(codeBlock).toBeVisible()

  await codeBlock.hover()
  await expect(languagePicker).toBeVisible()

  await languagePicker.click()
  await expect(languagePickerMenu).toBeVisible()

  await languagePicker.click()
  await expect(languagePickerMenu).not.toBeVisible()

  await page.evaluate(() => {
    const crepe = window.__crepe__
    crepe.setReadonly(true)
  })

  // should not be able to change language in readonly mode
  await languagePicker.click()
  await expect(languagePickerMenu).not.toBeVisible()

  const codeBlockContentArea = page.locator('.cm-content')
  await expect(codeBlockContentArea).toHaveText('console.log("Hello, world!")')

  // type should not be reflected
  await codeBlockContentArea.focus()
  await page.keyboard.type('123')
  await expect(codeBlockContentArea).toHaveText('console.log("Hello, world!")')

  await page.evaluate(() => {
    const crepe = window.__crepe__
    crepe.setReadonly(false)
  })

  await codeBlockContentArea.focus()
  await page.keyboard.type('123')
  await expect(codeBlockContentArea).toHaveText(
    'console.log("Hello, world!")123'
  )

  await codeBlock.hover()
  await expect(languagePicker).toBeVisible()

  await languagePicker.click()
  await expect(languagePickerMenu).toBeVisible()
})

test('should apply programmatic code block updates in readonly mode', async ({
  page,
}) => {
  const before = "const status = 'before'"
  const after = "const status = 'after'"
  await setMarkdown(page, `\`\`\`ts\n${before}\n\`\`\``)

  const codeBlockContentArea = page.locator('.cm-content')
  await expect(codeBlockContentArea).toHaveText(before)

  await page.evaluate(() => {
    window.__crepe__.setReadonly(true)
  })
  await setMarkdown(page, `\`\`\`ts\n${after}\n\`\`\``)

  await expect(codeBlockContentArea).toHaveText(after)

  await codeBlockContentArea.focus()
  await page.keyboard.type(' ignored')
  await expect(codeBlockContentArea).toHaveText(after)
})

test('should copy code block content', async ({ page, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'cannot test clipboard api with webkit, reference: https://github.com/microsoft/playwright/issues/13037'
  )
  const editor = page.locator('.editor')
  await focusEditor(page)
  await page.keyboard.type('```ts')
  await page.keyboard.press('Enter')
  await page.keyboard.type('console.log("Hello, world!")')

  await editor.locator('.copy-button').click()

  // Wait a moment for the clipboard operation to complete (adjust as needed)
  await page.waitForTimeout(100)

  const clipboardValue = await page.evaluate(() =>
    navigator.clipboard.readText()
  )

  expect(clipboardValue).toBe('console.log("Hello, world!")')
})

test('move the caret into a code block with the arrow keys', async ({
  page,
}) => {
  await setMarkdown(page, 'Before\n\n```js\nabc\n```\n\nAfter\n')
  await expect(page.locator('.milkdown-code-block .cm-content')).toBeVisible()

  // Right from the end of the paragraph, to the start of the code.
  await page.locator('.editor p', { hasText: 'Before' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('1')

  // Down and out of the code, and left from the start of the paragraph,
  // to the end of the code.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('2')

  await expect
    .poll(() => getMarkdown(page))
    .toBe('Before\n\n```js\n1abc2\n```\n\nAfter\n')
})
