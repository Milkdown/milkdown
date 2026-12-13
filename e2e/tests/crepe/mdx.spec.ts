import { expect, test } from '@playwright/test'

import { focusEditor, getMarkdown, setMarkdown } from '../misc'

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

test('edit the props of a component in its panel', async ({ page }) => {
  const editor = page.locator('.editor')
  const panel = page.locator('.milkdown-mdx-props-panel')
  const field = (name: string) =>
    panel.locator(`.mdx-prop-field[data-name="${name}"]`)
  const card = (attributes: string) => `<Card${attributes}>\n  Body\n</Card>\n`

  await setMarkdown(page, card(' tone="info"'))
  await expect(panel).toHaveAttribute('data-show', 'false')

  await editor.locator('.milkdown-mdx-jsx-content p').click()
  await expect(panel).toHaveAttribute('data-show', 'true')
  await expect(panel.locator('.mdx-props-label')).toHaveText('Card')
  // The panel does not take the focus, so typing goes on in the editor.
  await page.keyboard.type('X')
  await expect.poll(() => getMarkdown(page)).toContain('X')
  await page.keyboard.press('Backspace')
  await expect.poll(() => getMarkdown(page)).toBe(card(' tone="info"'))
  await expect(panel.locator('form')).toHaveCount(0)

  await panel.getByRole('button', { name: 'Edit props' }).click()
  await expect(panel.locator('form')).toBeVisible()

  await field('tone').locator('select').selectOption('warning')
  await expect.poll(() => getMarkdown(page)).toBe(card(' tone="warning"'))

  const title = field('title').locator('textarea')
  await expect(title).toHaveAttribute('placeholder', 'Untitled')
  await title.fill('Hello')
  // The value is written on blur, and the focus goes on to the next field.
  await title.press('Tab')
  await expect
    .poll(() => getMarkdown(page))
    .toBe(card(' tone="warning" title="Hello"'))
  await expect(field('count').locator('input')).toBeFocused()
  await expect(panel.locator('form')).toBeVisible()

  await field('open').locator('input').check()
  await expect
    .poll(() => getMarkdown(page))
    .toBe(card(' tone="warning" title="Hello" open'))

  const onPick = field('onPick').locator('textarea')
  await onPick.fill('a +')
  await onPick.press('Enter')
  await expect(onPick).toHaveAttribute('aria-invalid', 'true')
  await expect(onPick).toHaveValue('a +')
  expect(await getMarkdown(page)).toBe(
    card(' tone="warning" title="Hello" open')
  )

  await onPick.fill('a + 1')
  await onPick.press('Enter')
  await expect
    .poll(() => getMarkdown(page))
    .toBe(card(' tone="warning" title="Hello" open onPick={a + 1}'))

  // Escape closes the form and gives the focus back to the editor.
  await onPick.press('Escape')
  await expect(panel.locator('form')).toHaveCount(0)
  await expect(editor).toBeFocused()

  // Each change is one step of the history.
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(() => getMarkdown(page))
    .toBe(card(' tone="warning" title="Hello" open'))
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(() => getMarkdown(page))
    .toBe(card(' tone="warning" title="Hello"'))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => getMarkdown(page)).toBe(card(' tone="warning"'))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => getMarkdown(page)).toBe(card(' tone="info"'))
})
