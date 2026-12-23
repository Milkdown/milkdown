import { expect, type Page, test } from '@playwright/test'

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
  // The click puts the caret where the selection of the state already is,
  // so ProseMirror writes the DOM selection only from a timer after the
  // focus. Until then WebKit has no DOM selection and drops a key press.
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.rangeCount))
    .toBe(1)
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

test.describe('code of MDX in CodeMirror', () => {
  const editorOf = (page: Page, type: string, index = 0) =>
    page.locator(`.milkdown-mdx-code[data-type="${type}"]`).nth(index)

  // Put the caret at the end of the last line of a code editor.
  async function caretAtEnd(page: Page, type: string, index = 0) {
    await editorOf(page, type, index).locator('.cm-line').last().click()
    await page.keyboard.press('End')
  }

  const focusIsIn = (page: Page, type: string) =>
    page.evaluate(
      (type) =>
        !!document.activeElement?.closest(
          `.milkdown-mdx-code[data-type="${type}"] .cm-content`
        ),
      type
    )

  test('edit the import and export statements', async ({ page }) => {
    await setMarkdown(page, "import a from 'a'\n\nText\n")
    const esm = editorOf(page, 'mdx-esm')
    await expect(esm.locator('.cm-content')).toBeVisible()
    await expect(esm.locator('.mdx-code-label')).toHaveText('import / export')

    await caretAtEnd(page, 'mdx-esm')
    await page.keyboard.press('Enter')
    await page.keyboard.type('export const b = 1')
    await expect
      .poll(() => getMarkdown(page))
      .toBe("import a from 'a'\nexport const b = 1\n\nText\n")
  })

  test('edit an expression', async ({ page }) => {
    await setMarkdown(page, '{a + b}\n\nText\n')
    const expression = editorOf(page, 'mdx-flow-expression')
    await expect(expression.locator('.mdx-code-brace')).toHaveText(['{', '}'])
    await expect(expression.locator('.cm-content')).toHaveText('a + b')

    await caretAtEnd(page, 'mdx-flow-expression')
    await page.keyboard.type(' + c')
    await expect.poll(() => getMarkdown(page)).toBe('{a + b + c}\n\nText\n')
  })

  test('keep an invalid block while it is typed in', async ({ page }) => {
    await setMarkdown(page, 'Before\n\na { b\n\nAfter\n')
    await caretAtEnd(page, 'mdx-invalid')
    // The text is valid after ` }`, and invalid again after ` c {`.
    for (const key of ' } c { d }') {
      await page.keyboard.type(key)
      await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)
      expect(await focusIsIn(page, 'mdx-invalid')).toBe(true)
    }
    expect(await getMarkdown(page)).toBe('Before\n\na { b } c { d }\n\nAfter\n')
  })

  test('upgrade an invalid block when the caret leaves it with a key', async ({
    page,
  }) => {
    await setMarkdown(page, 'Before\n\na { b\n\nAfter\n')
    await caretAtEnd(page, 'mdx-invalid')
    await page.keyboard.type(' }')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)

    await page.keyboard.press('ArrowDown')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(0)
    await expect(
      page.locator('code[data-type="mdx-text-expression"]')
    ).toHaveCount(1)
    // The caret is at the start of the next paragraph.
    await page.keyboard.type('X')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Before\n\na { b }\n\nXAfter\n')
  })

  test('upgrade an invalid block on a click elsewhere', async ({ page }) => {
    await setMarkdown(page, 'Before\n\na { b\n\nAfter\n')
    await caretAtEnd(page, 'mdx-invalid')
    await page.keyboard.type(' }')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)

    await page.locator('.editor p', { hasText: 'Before' }).click()
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(0)
    await expect(
      page.locator('code[data-type="mdx-text-expression"]')
    ).toHaveCount(1)
  })

  test('upgrade an invalid block when the editor loses focus', async ({
    page,
  }) => {
    await setMarkdown(page, 'Before\n\na { b\n\nAfter\n')
    await caretAtEnd(page, 'mdx-invalid')
    await page.keyboard.type(' }')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)

    await page.evaluate(() => {
      const outside = document.createElement('button')
      outside.id = 'outside'
      outside.textContent = 'Outside'
      document.body.prepend(outside)
    })
    await page.locator('#outside').click()
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(0)
    await expect(
      page.locator('code[data-type="mdx-text-expression"]')
    ).toHaveCount(1)
  })

  test('undo an upgrade', async ({ page }) => {
    await setMarkdown(page, 'Before\n\na { b\n\nAfter\n')
    // Keep the loading of the document and the typing apart in the
    // history.
    await page.waitForTimeout(600)
    await caretAtEnd(page, 'mdx-invalid')
    await page.keyboard.type(' }')
    await page.keyboard.press('ArrowDown')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(0)

    // The upgrade is one step of the history with the typing before it.
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)
    await expect(
      editorOf(page, 'mdx-invalid').locator('.cm-content')
    ).toHaveText('a { b')

    // The editor of the block that came back works.
    await caretAtEnd(page, 'mdx-invalid')
    await page.keyboard.type(' }')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Before\n\na { b }\n\nAfter\n')
    await expect(editorOf(page, 'mdx-invalid')).toHaveCount(1)
    expect(await focusIsIn(page, 'mdx-invalid')).toBe(true)
  })

  test('move in and out with the arrow keys', async ({ page }) => {
    await setMarkdown(
      page,
      'Before\n\n{a}\n\n<Callout>\n  {b}\n</Callout>\n\nAfter\n'
    )
    const inComponent = () =>
      page.evaluate(
        () =>
          !!document.activeElement?.closest(
            '.milkdown-mdx-jsx-content .cm-content'
          )
      )

    await page.locator('.editor p', { hasText: 'Before' }).click()
    await page.keyboard.press('End')

    // Down into the expression. The caret is at its start.
    await page.keyboard.press('ArrowDown')
    expect(await focusIsIn(page, 'mdx-flow-expression')).toBe(true)
    await page.keyboard.type('1')

    // Down into the expression in the component, and out of it.
    await page.keyboard.press('ArrowDown')
    await expect.poll(inComponent).toBe(true)
    await page.keyboard.type('2')
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowDown')
    await expect.poll(inComponent).toBe(false)
    await page.keyboard.type('3')

    // Up into the expression in the component again.
    await page.keyboard.press('ArrowUp')
    await expect.poll(inComponent).toBe(true)
    await page.keyboard.press('End')
    await page.keyboard.type('4')

    // Up and out of the first expression, into the paragraph above.
    await page.keyboard.press('ArrowUp')
    await expect.poll(inComponent).toBe(false)
    expect(await focusIsIn(page, 'mdx-flow-expression')).toBe(true)
    await page.keyboard.press('ArrowUp')
    expect(await focusIsIn(page, 'mdx-flow-expression')).toBe(false)
    await page.keyboard.press('End')
    await page.keyboard.type('0')

    await expect
      .poll(() => getMarkdown(page))
      .toBe('Before0\n\n{1a}\n\n<Callout>\n  {2b4}\n</Callout>\n\n3After\n')
  })

  test('remove an empty block with Backspace', async ({ page }) => {
    await setMarkdown(page, "Before\n\nimport a from 'a'\n\nAfter\n")
    await caretAtEnd(page, 'mdx-esm')
    await page.keyboard.press('Shift+Home')
    await page.keyboard.press('Backspace')
    await expect(editorOf(page, 'mdx-esm')).toHaveCount(1)
    expect(await getMarkdown(page)).toBe('Before\n\nAfter\n')

    await page.keyboard.press('Backspace')
    await expect(editorOf(page, 'mdx-esm')).toHaveCount(0)
    await page.keyboard.type('!')
    await expect.poll(() => getMarkdown(page)).toBe('Before!\n\nAfter\n')
  })
})

test.describe('expression in a line of text', () => {
  const tooltipOf = (page: Page) =>
    page.locator('.milkdown-mdx-expression-edit')
  const expressionOf = (page: Page, index = 0) =>
    page.locator('.editor code[data-type="mdx-text-expression"]').nth(index)
  // The expression that is selected as a node, by its value.
  const selected = (page: Page) =>
    page.evaluate(() => {
      const { node } = window.__view__.state.selection as {
        node?: { attrs: { value?: unknown } }
      }
      return node?.attrs.value ?? null
    })

  test('select an expression with a click', async ({ page }) => {
    const tooltip = tooltipOf(page)
    const cases: [string, string][] = [
      ['{a} at the start', 'a'],
      ['At the end {b}', 'b'],
      ['Next to <Kbd>key</Kbd>{c}', 'c'],
      ['{d}<Kbd>key</Kbd> before an element', 'd'],
      ['In <Kbd>{e}</Kbd> an element', 'e'],
      ['In <Kbd>key {f}</Kbd>', 'f'],
    ]
    for (const [markdown, value] of cases) {
      await setMarkdown(page, `Before\n\n${markdown}\n`)
      await expect(tooltip).toHaveAttribute('data-show', 'false')
      await expressionOf(page).click()
      await expect.poll(() => selected(page)).toBe(value)
      await expect(tooltip).toHaveAttribute('data-show', 'true')
      await expect(tooltip.locator('.ProseMirror')).toHaveText(value)
      // Leave the expression, so the next markdown starts from a caret.
      await page.locator('.editor p').first().click()
      await expect(tooltip).toHaveAttribute('data-show', 'false')
    }
  })

  test('edit an expression and confirm', async ({ page }) => {
    const tooltip = tooltipOf(page)
    const inner = tooltip.locator('.ProseMirror')
    await setMarkdown(page, 'One plus one is {1 + 1}.\n')

    await expressionOf(page).click()
    await expect(tooltip).toHaveAttribute('data-show', 'true')
    await expect(inner).toHaveText('1 + 1')

    // Confirm with Enter.
    await inner.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' + 1')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('One plus one is {1 + 1 + 1}.\n')
    await expect(page.locator('.editor')).toBeFocused()
    await expect.poll(() => selected(page)).toBe('1 + 1 + 1')

    // Confirm with the button.
    await inner.click()
    await page.keyboard.press('End')
    await page.keyboard.press('Backspace')
    await page.keyboard.type('2')
    await tooltip.getByRole('button', { name: 'Confirm' }).click()
    await expect
      .poll(() => getMarkdown(page))
      .toBe('One plus one is {1 + 1 + 2}.\n')

    // Each write is one step of the history.
    await expect(page.locator('.editor')).toBeFocused()
    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('One plus one is {1 + 1 + 1}.\n')
    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('One plus one is {1 + 1}.\n')
  })

  test('keep an invalid expression in the tooltip', async ({ page }) => {
    const tooltip = tooltipOf(page)
    const inner = tooltip.locator('.ProseMirror')
    const message = tooltip.locator('.invalid-message')
    await setMarkdown(page, 'One plus one is {1 + 1}.\n')

    await expressionOf(page).click()
    await inner.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' +')
    await page.keyboard.press('Enter')

    await expect(message).toHaveText('This expression is not valid.')
    await expect(message).toHaveAttribute('role', 'alert')
    await expect(inner).toHaveAttribute('aria-invalid', 'true')
    await expect(inner).toHaveText('1 + 1 +')
    await expect(inner).toBeFocused()
    expect(await getMarkdown(page)).toBe('One plus one is {1 + 1}.\n')

    await tooltip.getByRole('button', { name: 'Confirm' }).click()
    await expect(tooltip).toHaveAttribute('data-show', 'true')
    expect(await getMarkdown(page)).toBe('One plus one is {1 + 1}.\n')

    // Typing clears the mark, and a valid expression is written.
    await page.keyboard.type(' 1')
    await expect(message).toBeHidden()
    await expect(inner).not.toHaveAttribute('aria-invalid')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('One plus one is {1 + 1 + 1}.\n')
  })

  test('close the tooltip with Escape', async ({ page }) => {
    const tooltip = tooltipOf(page)
    const inner = tooltip.locator('.ProseMirror')
    await setMarkdown(page, 'One plus one is {1 + 1}.\n')

    await expressionOf(page).click()
    await inner.click()
    await page.keyboard.type('x')
    await page.keyboard.press('Escape')

    await expect(tooltip).toHaveAttribute('data-show', 'false')
    await expect(page.locator('.editor')).toBeFocused()
    expect(await selected(page)).toBe('1 + 1')
    expect(await getMarkdown(page)).toBe('One plus one is {1 + 1}.\n')

    // A click on the selected expression opens the tooltip again, also
    // when it comes right after the last one and is a double click.
    await expressionOf(page).click()
    await expect(tooltip).toHaveAttribute('data-show', 'true')
    await expect(inner).toHaveText('1 + 1')

    // Escape in the editor closes it too.
    await page.keyboard.press('Escape')
    await expect(tooltip).toHaveAttribute('data-show', 'false')
    expect(await selected(page)).toBe('1 + 1')
  })
})
