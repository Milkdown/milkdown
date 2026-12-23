import { expect, type Page, test } from '@playwright/test'

import {
  frontmatterText,
  getMarkdown,
  pressMetaKey,
  select,
  waitNextFrame,
} from '../misc'

// An error that the page does not catch fails the test.
let pageErrors: Error[] = []
test.beforeEach(({ page }) => {
  pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error))
})
test.afterEach(() => {
  expect(pageErrors.map((error) => error.message)).toEqual([])
})

/// Open the Crepe page of the frontmatter with `markdown` as the first
/// document. `query` sets the options of the page, such as
/// `codeMirror=off` or `theme=dark`.
async function open(page: Page, markdown: string, query = '') {
  await page.addInitScript((markdown) => {
    window.__defaultMarkdown__ = markdown
  }, markdown)
  await page.goto(`/crepe-frontmatter/${query ? `?${query}` : ''}`)
  await expect(page.locator('.editor')).toBeVisible()
}

const frontmatter = (page: Page) => page.locator('.milkdown-frontmatter')
const table = (page: Page) =>
  frontmatter(page).getByRole('group', { name: 'Frontmatter', exact: true })
const toggle = (page: Page) =>
  frontmatter(page).getByRole('button', { name: 'Source', exact: true })
const row = (page: Page, key: string) =>
  table(page).locator(`.frontmatter-property[data-key="${key}"]`)

/// The keys of the rows of the table, in order.
async function keys(page: Page) {
  return table(page)
    .locator('.frontmatter-property[data-key]')
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.key))
}

/// Wait until the markdown of the editor is `expected`.
async function expectMarkdown(page: Page, expected: string) {
  await expect.poll(() => getMarkdown(page)).toBe(expected)
}

/// Click in the paragraph of the body with the text `text`, at the left
/// side of the character at `offset`, so that the caret goes before it.
async function clickAt(page: Page, text: string, offset: number) {
  const point = await page.evaluate(
    ({ text, offset }) => {
      const paragraph = [...document.querySelectorAll('.editor p')].find(
        (p) => p.textContent === text
      )
      const node = paragraph?.firstChild
      if (!node) throw new Error(`no paragraph "${text}"`)
      const range = document.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      const rect = range.getBoundingClientRect()
      return { x: rect.left + 1, y: rect.top + rect.height / 2 }
    },
    { text, offset }
  )
  await page.mouse.click(point.x, point.y)
}

/// The key that moves the focus back to the control before. WebKit on
/// macOS skips buttons on Tab, as Safari does, unless Alt is down.
function shiftTab(browserName: string) {
  const mac = browserName === 'webkit' && process.platform === 'darwin'
  return mac ? 'Alt+Shift+Tab' : 'Shift+Tab'
}

async function undo(page: Page) {
  const up = await pressMetaKey(page)
  await page.keyboard.press('KeyZ')
  await up()
}

async function redo(page: Page) {
  const up = await pressMetaKey(page)
  await page.keyboard.down('Shift')
  await page.keyboard.press('KeyZ')
  await page.keyboard.up('Shift')
  await up()
}

// A comment at the top, a comment above a key, a comment at the end of a
// line, a blank line, and odd spacing: a write must keep all of them.
const fixture = [
  '---',
  '# The head of the file.',
  'title:   Hello   # a note',
  'count: 3',
  '',
  '# Above draft.',
  'draft: true',
  'date: 2026-01-02',
  'tags: [a,  b]',
  '---',
  '',
  'Body',
  '',
].join('\n')

/// The fixture with `from` replaced by `to`, once.
function fixtureWith(from: string, to: string) {
  expect(fixture).toContain(from)
  return fixture.replace(from, to)
}

test.describe('properties table', () => {
  test('shows one row per key with the control of its type', async ({
    page,
  }) => {
    await open(page, fixture)

    await expect(frontmatter(page)).toHaveAttribute('data-view', 'properties')
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false')
    expect(await keys(page)).toEqual([
      'title',
      'count',
      'draft',
      'date',
      'tags',
    ])

    const t = table(page)
    await expect(
      t.getByRole('textbox', { name: 'title', exact: true })
    ).toHaveValue('Hello')
    await expect(
      t.getByRole('spinbutton', { name: 'count', exact: true })
    ).toHaveValue('3')
    await expect(
      t.getByRole('checkbox', { name: 'draft', exact: true })
    ).toBeChecked()
    const date = row(page, 'date').locator('input')
    await expect(date).toHaveAttribute('type', 'date')
    await expect(date).toHaveValue('2026-01-02')
    const tags = t.getByRole('group', { name: 'tags', exact: true })
    await expect(
      tags.getByRole('textbox', { name: 'Item 1', exact: true })
    ).toHaveValue('a')
    await expect(
      tags.getByRole('textbox', { name: 'Item 2', exact: true })
    ).toHaveValue('b')
    await expect(
      tags.getByRole('textbox', { name: 'Add item', exact: true })
    ).toHaveValue('')

    for (const [key, type] of [
      ['title', 'Text'],
      ['count', 'Number'],
      ['draft', 'Checkbox'],
      ['date', 'Date'],
      ['tags', 'List'],
    ])
      await expect(
        t.getByRole('button', { name: `Type of ${key}: ${type}`, exact: true })
      ).toBeVisible()

    // Only to show the table changes nothing.
    expect(await getMarkdown(page)).toBe(fixture)
  })

  test('an edit of a text changes only that value', async ({ page }) => {
    await open(page, fixture)
    const title = table(page).getByRole('textbox', {
      name: 'title',
      exact: true,
    })
    await title.fill('World')
    // The text is written on Enter, not on each key.
    expect(await getMarkdown(page)).toBe(fixture)
    await title.press('Enter')

    await expectMarkdown(page, fixtureWith('title:   Hello', 'title:   World'))
    await expect(title).toBeFocused()
  })

  test('a text is written when the field loses the focus', async ({ page }) => {
    await open(page, fixture)
    const title = table(page).getByRole('textbox', {
      name: 'title',
      exact: true,
    })
    await title.fill('World')
    await table(page)
      .getByRole('spinbutton', { name: 'count', exact: true })
      .focus()

    await expectMarkdown(page, fixtureWith('title:   Hello', 'title:   World'))
  })

  test('Escape drops the text that is not written', async ({ page }) => {
    await open(page, fixture)
    const title = table(page).getByRole('textbox', {
      name: 'title',
      exact: true,
    })
    await title.fill('World')
    await title.press('Escape')

    await expect(title).toHaveValue('Hello')
    await title.blur()
    expect(await getMarkdown(page)).toBe(fixture)
  })

  test('a toggle of a checkbox changes only that value', async ({ page }) => {
    await open(page, fixture)
    const draft = table(page).getByRole('checkbox', {
      name: 'draft',
      exact: true,
    })
    await draft.click()

    await expect(draft).not.toBeChecked()
    await expectMarkdown(page, fixtureWith('draft: true', 'draft: false'))
  })

  test('an edit of a number changes only that value', async ({ page }) => {
    await open(page, fixture)
    const count = table(page).getByRole('spinbutton', {
      name: 'count',
      exact: true,
    })
    await count.fill('42')
    await count.press('Enter')

    await expectMarkdown(page, fixtureWith('count: 3', 'count: 42'))
  })

  test('an item added to and removed from a list changes only the list', async ({
    page,
  }) => {
    await open(page, fixture)
    const tags = table(page).getByRole('group', { name: 'tags', exact: true })
    const add = tags.getByRole('textbox', { name: 'Add item', exact: true })
    await add.fill('c')
    await add.press('Enter')

    // The new item copies the spacing of the list.
    await expectMarkdown(
      page,
      fixtureWith('tags: [a,  b]', 'tags: [a,  b,  c]')
    )
    await expect(
      tags.getByRole('textbox', { name: 'Item 3', exact: true })
    ).toHaveValue('c')
    await expect(add).toHaveValue('')

    await tags.getByRole('button', { name: 'Remove a', exact: true }).click()
    await expectMarkdown(page, fixtureWith('tags: [a,  b]', 'tags: [b,  c]'))
    await expect(
      tags.getByRole('textbox', { name: 'Item 1', exact: true })
    ).toHaveValue('b')
  })
})

test.describe('properties', () => {
  const small =
    '---\n# The head.\ntitle: Hello # a note\ntags: [a, b]\n---\n\nBody\n'

  test('add, rename, retype and remove a property with the keys', async ({
    page,
    browserName,
  }) => {
    await open(page, small)
    const t = table(page)
    await t.getByRole('button', { name: 'Add property', exact: true }).focus()

    // Enter shows a field for the name, with the focus.
    await page.keyboard.press('Enter')
    await expect(
      t.getByRole('textbox', { name: 'Property name', exact: true })
    ).toBeFocused()
    await page.keyboard.type('author')
    // Tab adds the property, and the focus goes to its value.
    await page.keyboard.press('Tab')
    await expectMarkdown(page, small.replace('b]\n', 'b]\nauthor:\n'))
    await expect(
      t.getByRole('textbox', { name: 'author', exact: true })
    ).toBeFocused()
    await page.keyboard.type('Ann')
    await page.keyboard.press('Enter')
    await expectMarkdown(page, small.replace('b]\n', 'b]\nauthor: Ann\n'))

    // Shift-Tab goes to the key. Enter renames it, and the focus comes
    // back to the key.
    await page.keyboard.press(shiftTab(browserName))
    await expect(
      t.getByRole('button', { name: 'author', exact: true })
    ).toBeFocused()
    await page.keyboard.press('Enter')
    const name = t.getByRole('textbox', { name: 'Property name', exact: true })
    await expect(name).toBeFocused()
    await expect(name).toHaveValue('author')
    await page.keyboard.type('writer')
    await page.keyboard.press('Enter')
    await expectMarkdown(page, small.replace('b]\n', 'b]\nwriter: Ann\n'))
    await expect(
      t.getByRole('button', { name: 'writer', exact: true })
    ).toBeFocused()

    // The button of the type opens the menu with the arrows. The focus
    // comes back to the button after a choice.
    await page.keyboard.press(shiftTab(browserName))
    const type = t.getByRole('button', {
      name: 'Type of writer: Text',
      exact: true,
    })
    await expect(type).toBeFocused()
    await page.keyboard.press('ArrowDown')
    const menu = t.getByRole('menu')
    await expect(
      menu.getByRole('menuitemradio', { name: 'Text', exact: true })
    ).toBeFocused()
    await expect(
      menu.getByRole('menuitemradio', { name: 'Text', exact: true })
    ).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('End')
    await expect(
      menu.getByRole('menuitemradio', { name: 'List', exact: true })
    ).toBeFocused()
    await page.keyboard.press('Enter')
    await expectMarkdown(page, small.replace('b]\n', 'b]\nwriter: [Ann]\n'))
    await expect(menu).toHaveCount(0)
    await expect(
      t.getByRole('button', { name: 'Type of writer: List', exact: true })
    ).toBeFocused()

    // The remove button is the last control of the row. After a remove,
    // the focus goes to the key of the row before.
    await t.getByRole('button', { name: 'Add property', exact: true }).focus()
    await page.keyboard.press(shiftTab(browserName))
    await expect(
      t.getByRole('button', { name: 'Remove writer', exact: true })
    ).toBeFocused()
    await page.keyboard.press('Enter')
    await expectMarkdown(page, small)
    await expect(
      t.getByRole('button', { name: 'tags', exact: true })
    ).toBeFocused()
  })

  test('Escape drops a new property', async ({ page }) => {
    await open(page, small)
    const t = table(page)
    const add = t.getByRole('button', { name: 'Add property', exact: true })
    await add.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.type('draft')
    await page.keyboard.press('Escape')

    await expect(
      t.getByRole('textbox', { name: 'Property name', exact: true })
    ).toHaveCount(0)
    await expect(add).toBeFocused()
    expect(await getMarkdown(page)).toBe(small)
  })

  test('Tab from the last control of the table goes to the body', async ({
    page,
  }) => {
    await open(page, small)
    await table(page)
      .getByRole('button', { name: 'Add property', exact: true })
      .focus()
    await page.keyboard.press('Tab')

    await expect(page.locator('.editor')).toBeFocused()
    await page.keyboard.type('X')
    await expectMarkdown(page, small.replace('Body', 'XBody'))
  })

  test('add a property of a type and remove it with the mouse', async ({
    page,
  }) => {
    await open(page, small)
    const t = table(page)
    await t.getByRole('button', { name: 'Add property', exact: true }).click()
    await t.getByRole('button', { name: 'Type: Text', exact: true }).click()
    await t
      .getByRole('menuitemradio', { name: 'Checkbox', exact: true })
      .click()
    const name = t.getByRole('textbox', { name: 'Property name', exact: true })
    await expect(name).toBeFocused()
    await name.fill('draft')
    await name.press('Enter')

    await expectMarkdown(page, small.replace('b]\n', 'b]\ndraft: false\n'))
    const draft = t.getByRole('checkbox', { name: 'draft', exact: true })
    await expect(draft).toBeFocused()
    await draft.click()
    await expectMarkdown(page, small.replace('b]\n', 'b]\ndraft: true\n'))

    // A click on the key renames it.
    await t.getByRole('button', { name: 'title', exact: true }).click()
    await t
      .getByRole('textbox', { name: 'Property name', exact: true })
      .fill('name')
    await t
      .getByRole('textbox', { name: 'Property name', exact: true })
      .press('Enter')
    await expectMarkdown(
      page,
      small
        .replace('title: Hello', 'name: Hello')
        .replace('b]\n', 'b]\ndraft: true\n')
    )

    await t.getByRole('button', { name: 'Remove draft', exact: true }).click()
    await t.getByRole('button', { name: 'Remove name', exact: true }).click()
    await expectMarkdown(page, '---\n# The head.\ntags: [a, b]\n---\n\nBody\n')
    expect(await keys(page)).toEqual(['tags'])
  })

  test('a name that is there already shows an error', async ({ page }) => {
    await open(page, small)
    const t = table(page)
    await t.getByRole('button', { name: 'Add property', exact: true }).click()
    const name = t.getByRole('textbox', { name: 'Property name', exact: true })
    await name.fill('title')
    await name.press('Enter')

    await expect(t.getByRole('alert')).toHaveText(
      'A property has this name already.'
    )
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(await getMarkdown(page)).toBe(small)
  })
})

test.describe('reorder', () => {
  // The comment right above `a` belongs to it. The head of the file is
  // apart from it with a blank line, and stays.
  const ordered =
    '---\n# The head.\n\n# About a.\na: 1\nb: 2 # b\nc: 3\n---\n\nBody\n'

  test('Alt with an arrow on the handle moves a row', async ({ page }) => {
    await open(page, ordered)
    const handle = table(page).getByRole('button', {
      name: 'Move a',
      exact: true,
    })
    await handle.focus()
    await page.keyboard.press('Alt+ArrowDown')

    await expectMarkdown(
      page,
      '---\n# The head.\n\nb: 2 # b\n# About a.\na: 1\nc: 3\n---\n\nBody\n'
    )
    expect(await keys(page)).toEqual(['b', 'a', 'c'])
    await expect(handle).toBeFocused()
    await expect(table(page).locator('.frontmatter-announce')).toHaveText(
      'Moved a to position 2 of 3.'
    )

    await page.keyboard.press('Alt+ArrowDown')
    await expectMarkdown(
      page,
      '---\n# The head.\n\nb: 2 # b\nc: 3\n# About a.\na: 1\n---\n\nBody\n'
    )
    // The last row cannot go further.
    await page.keyboard.press('Alt+ArrowDown')
    await expect(table(page).locator('.frontmatter-announce')).toHaveText(
      'a is last.'
    )
    await page.keyboard.press('Alt+ArrowUp')
    await page.keyboard.press('Alt+ArrowUp')
    await expectMarkdown(page, ordered)
  })

  test('Space picks a row up, and the arrows choose its place', async ({
    page,
  }) => {
    await open(page, ordered)
    const handle = table(page).getByRole('button', {
      name: 'Move c',
      exact: true,
    })
    await handle.focus()
    await page.keyboard.press('Space')
    await expect(handle).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    // Nothing is written before the drop.
    expect(await getMarkdown(page)).toBe(ordered)
    await page.keyboard.press('Space')

    await expectMarkdown(
      page,
      '---\n# The head.\n\nc: 3\n# About a.\na: 1\nb: 2 # b\n---\n\nBody\n'
    )
    await expect(handle).toBeFocused()
    await expect(handle).toHaveAttribute('aria-pressed', 'false')
  })

  test('Escape cancels a move with the keys', async ({ page }) => {
    await open(page, ordered)
    const handle = table(page).getByRole('button', {
      name: 'Move c',
      exact: true,
    })
    await handle.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Escape')

    await expect(handle).toHaveAttribute('aria-pressed', 'false')
    await expect(table(page).locator('.frontmatter-announce')).toHaveText(
      'Did not move c.'
    )
    expect(await getMarkdown(page)).toBe(ordered)
  })

  test('a drag of the handle with the mouse moves a row', async ({ page }) => {
    await open(page, ordered)
    const handle = table(page).getByRole('button', {
      name: 'Move c',
      exact: true,
    })
    const from = await handle.boundingBox()
    // A row has `display: contents`: measure its key cell.
    const target = await row(page, 'a')
      .locator('.frontmatter-key')
      .boundingBox()
    if (!from || !target) throw new Error('cannot measure the rows')

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    // Above the middle of the first row: the row goes first.
    await page.mouse.move(from.x + from.width / 2, target.y + 2, { steps: 8 })
    await expect(table(page)).toHaveClass(/dragging/)
    await expect(
      table(page).locator('.frontmatter-drop-indicator')
    ).toBeVisible()
    await page.mouse.up()

    await expectMarkdown(
      page,
      '---\n# The head.\n\nc: 3\n# About a.\na: 1\nb: 2 # b\n---\n\nBody\n'
    )
    expect(await keys(page)).toEqual(['c', 'a', 'b'])
    await expect(table(page)).not.toHaveClass(/dragging/)
  })

  test('Escape cancels a drag with the mouse', async ({ page }) => {
    await open(page, ordered)
    const handle = table(page).getByRole('button', {
      name: 'Move c',
      exact: true,
    })
    const from = await handle.boundingBox()
    // A row has `display: contents`: measure its key cell.
    const target = await row(page, 'a')
      .locator('.frontmatter-key')
      .boundingBox()
    if (!from || !target) throw new Error('cannot measure the rows')

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2, target.y + 2, { steps: 8 })
    await expect(table(page)).toHaveClass(/dragging/)
    await page.keyboard.press('Escape')
    await page.mouse.up()

    await expect(table(page)).not.toHaveClass(/dragging/)
    expect(await keys(page)).toEqual(['a', 'b', 'c'])
    expect(await getMarkdown(page)).toBe(ordered)
  })
})

const codeMirror = (page: Page) =>
  frontmatter(page).locator('.frontmatter-code .cm-content')
const reason = (page: Page) => frontmatter(page).locator('.frontmatter-reason')
const warning = (page: Page) =>
  frontmatter(page).locator('.frontmatter-warning')

const FENCE_WARNING =
  'A marked line ends the frontmatter. The text after it becomes part of the document.'

test.describe('source view', () => {
  const simple = '---\na: 1\nb: 2\n---\n\nBody\n'

  test('the toggle shows the source and the table again', async ({ page }) => {
    await open(page, simple)
    await toggle(page).click()

    await expect(frontmatter(page)).toHaveAttribute('data-view', 'source')
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(table(page)).toBeHidden()
    await expect(codeMirror(page)).toHaveText('a: 1b: 2')
    await expect(codeMirror(page)).toHaveAttribute('aria-label', 'Frontmatter')

    await toggle(page).click()
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'properties')
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(table(page)).toBeVisible()
    expect(await getMarkdown(page)).toBe(simple)
  })

  test('an edit in the source shows in the table', async ({ page }) => {
    await open(page, simple)
    await toggle(page).click()
    await codeMirror(page).getByText('a: 1').click()
    await page.keyboard.press('End')
    await page.keyboard.type('0')
    await expectMarkdown(page, simple.replace('a: 1', 'a: 10'))

    await toggle(page).click()
    await expect(
      table(page).getByRole('spinbutton', { name: 'a', exact: true })
    ).toHaveValue('10')
  })

  const unreadable: [name: string, markdown: string, reason: string][] = [
    [
      'an invalid YAML',
      '---\ntitle: [a\n---\n\nBody\n',
      'The YAML has an error.',
    ],
    [
      'a nested map',
      '---\nauthor:\n  name: Ann\n---\n\nBody\n',
      'A value has keys of its own.',
    ],
  ]
  for (const [name, markdown, why] of unreadable)
    test(`${name} opens in the source with the reason`, async ({ page }) => {
      await open(page, markdown)

      await expect(frontmatter(page)).toHaveAttribute('data-view', 'source')
      await expect(reason(page)).toHaveText(why)
      await expect(toggle(page)).toBeDisabled()
      await expect(table(page)).toBeHidden()
      expect(await getMarkdown(page)).toBe(markdown)
    })

  test('a fixed text brings the table back when the focus leaves the source', async ({
    page,
  }) => {
    await open(page, '---\nauthor:\n  name: Ann\n---\n\nBody\n')
    await codeMirror(page).getByText('name: Ann').click()
    // Replace all of the text of CodeMirror. `insertText` does not indent
    // the new lines.
    const up = await pressMetaKey(page)
    await page.keyboard.press('KeyA')
    await up()
    await page.keyboard.insertText('author: x\ntitle: Ann')
    await expectMarkdown(page, '---\nauthor: x\ntitle: Ann\n---\n\nBody\n')

    // The source keeps the focus, so it stays.
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'source')
    await expect(reason(page)).toHaveText('')
    await expect(toggle(page)).toBeEnabled()

    await page.locator('.editor p').getByText('Body').click()
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'properties')
    expect(await keys(page)).toEqual(['author', 'title'])
  })
})

/// Check that the warning shows when, and only when, the text of the
/// frontmatter has a line that ends it.
async function expectWarningMatchesText(page: Page) {
  const text = await frontmatterText(page)
  const fence = (text ?? '').split('\n').includes('---')
  if (fence) await expect(warning(page)).toHaveText(FENCE_WARNING)
  else await expect(warning(page)).toHaveText('')
  return fence
}

test.describe('closing fence warning', () => {
  const simple = '---\na: 1\nb: 2\n---\n\nBody\n'

  test('a line --- in CodeMirror shows the warning', async ({ page }) => {
    await open(page, simple)
    await toggle(page).click()
    await codeMirror(page).getByText('a: 1').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('---')

    await expect.poll(() => frontmatterText(page)).toBe('a: 1\n---\nb: 2')
    await expect(warning(page)).toHaveText(FENCE_WARNING)
    const marked = codeMirror(page).locator('.cm-line.frontmatter-fence-line')
    await expect(marked).toHaveCount(1)
    await expect(marked).toHaveText('---')
    // The number of the line is marked too.
    await expect(
      frontmatter(page).locator(
        '.cm-lineNumbers .cm-gutterElement.frontmatter-fence-gutter'
      )
    ).toHaveText('2')
    await expect(toggle(page)).toBeDisabled()
    // The warning describes the text box of CodeMirror.
    const id = await warning(page).getAttribute('id')
    await expect(codeMirror(page)).toHaveAttribute('aria-describedby', id!)

    // One more `-` is not a fence.
    await page.keyboard.type('-')
    await expect.poll(() => frontmatterText(page)).toBe('a: 1\n----\nb: 2')
    await expect(warning(page)).toHaveText('')
    await expect(marked).toHaveCount(0)
    // The text is no valid YAML yet, so the reason takes the place of the
    // warning, and the toggle stays disabled.
    await expect(reason(page)).toHaveText('The YAML has an error.')
    await expect(toggle(page)).toBeDisabled()

    // Undo steps back to the first text. At each step, the warning shows
    // only for a text with a fence line.
    for (let i = 0; i < 10; i++) {
      if ((await frontmatterText(page)) === 'a: 1\nb: 2') break
      await undo(page)
      await waitNextFrame(page)
      await expectWarningMatchesText(page)
    }
    expect(await frontmatterText(page)).toBe('a: 1\nb: 2')
    await expect(warning(page)).toHaveText('')
    await expectMarkdown(page, simple)
  })

  test('a line --- in the plain source shows the warning', async ({ page }) => {
    await open(page, simple, 'codeMirror=off')
    await toggle(page).click()
    const pre = frontmatter(page).locator('pre.frontmatter-text')
    await expect(pre).toBeVisible()
    await expect(frontmatter(page).locator('.cm-editor')).toHaveCount(0)

    // The end of `a: 1`.
    await select(page, 1 + 'a: 1'.length)
    await page.keyboard.press('Enter')
    await page.keyboard.type('---')

    await expect.poll(() => frontmatterText(page)).toBe('a: 1\n---\nb: 2')
    await expect(warning(page)).toHaveText(FENCE_WARNING)
    const marked = pre.locator('.frontmatter-fence-line')
    await expect(marked).toHaveCount(1)
    await expect(marked).toHaveText('---')
    await expect(toggle(page)).toBeDisabled()

    await page.keyboard.type('-')
    await expect.poll(() => frontmatterText(page)).toBe('a: 1\n----\nb: 2')
    await expect(warning(page)).toHaveText('')
    await expect(marked).toHaveCount(0)
    // The text is no valid YAML yet, so the reason takes the place of the
    // warning, and the toggle stays disabled.
    await expect(reason(page)).toHaveText('The YAML has an error.')
    await expect(toggle(page)).toBeDisabled()

    for (let i = 0; i < 10; i++) {
      if ((await frontmatterText(page)) === 'a: 1\nb: 2') break
      await undo(page)
      await waitNextFrame(page)
      await expectWarningMatchesText(page)
    }
    expect(await frontmatterText(page)).toBe('a: 1\nb: 2')
    await expectMarkdown(page, simple)
  })
})

test.describe('slash menu', () => {
  test('the item adds a frontmatter in one undo step', async ({ page }) => {
    await open(page, '')
    const slashMenu = page.locator('.milkdown-slash-menu')
    await page.locator('.editor').focus()
    await page.keyboard.type('/')
    await expect(slashMenu).toBeVisible()
    await slashMenu
      .locator('li span')
      .getByText('Frontmatter', { exact: true })
      .click()
    await expect(slashMenu).not.toBeVisible()

    await expect(frontmatter(page)).toBeVisible()
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'properties')
    // The table is empty, and the caret in the frontmatter gives the
    // focus to the button that adds a property.
    expect(await keys(page)).toEqual([])
    const add = table(page).getByRole('button', {
      name: 'Add property',
      exact: true,
    })
    await expect(add).toBeFocused()
    await expectMarkdown(page, '---\n---\n')

    // One undo takes all of it back. The history joins the typed slash
    // with the change, so the document is empty again.
    await undo(page)
    await expect(frontmatter(page)).toHaveCount(0)
    await expectMarkdown(page, '')
    await redo(page)
    await expect(frontmatter(page)).toBeVisible()
    await expectMarkdown(page, '---\n---\n')
  })

  test('the focus stays in the editor after an undo removes the frontmatter', async ({
    page,
  }) => {
    // The undo runs from the table, and the table goes. The focus goes
    // back to the editor, so the keys of the editor still work.
    await open(page, '')
    await page.locator('.editor').focus()
    await page.keyboard.type('/')
    await page
      .locator('.milkdown-slash-menu li span')
      .getByText('Frontmatter', { exact: true })
      .click()
    await expect(
      table(page).getByRole('button', { name: 'Add property', exact: true })
    ).toBeFocused()
    await undo(page)
    await expect(frontmatter(page)).toHaveCount(0)

    await expect(page.locator('.editor')).toBeFocused()
    await redo(page)
    await expectMarkdown(page, '---\n---\n')
    await undo(page)
    await expectMarkdown(page, '')
    await page.keyboard.type('X')
    await expectMarkdown(page, 'X\n')
  })

  test('the item is not there when the document has a frontmatter', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nBody\n')
    const slashMenu = page.locator('.milkdown-slash-menu')
    // The end of `Body`, after the frontmatter of `a: 1`.
    await select(page, 'a: 1'.length + 2 + 1 + 'Body'.length)
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    await expect(slashMenu).toBeVisible()
    await expect(
      slashMenu.locator('li span').getByText('Code', { exact: true })
    ).toBeVisible()
    await expect(
      slashMenu.locator('li span').getByText('Frontmatter', { exact: true })
    ).toHaveCount(0)
  })
})

test.describe('block handle and top bar', () => {
  test('the block handle does not show for the frontmatter', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nBody\n')
    const handle = page.locator('.milkdown-block-handle')
    await page.locator('.editor p').getByText('Body').hover()
    await expect(handle).toHaveAttribute('data-show', 'true')

    await frontmatter(page).locator('.frontmatter-header').hover()
    await expect(handle).toHaveAttribute('data-show', 'false')
    await table(page)
      .getByRole('spinbutton', { name: 'a', exact: true })
      .hover()
    await expect(handle).toHaveAttribute('data-show', 'false')
  })

  test('the top bar is disabled while a field of the table has the focus', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nBody\n')
    const bulletList = page.locator('[data-top-bar-item="bullet-list"]')
    const heading = page.locator('.top-bar-heading-button')
    const field = table(page).getByRole('spinbutton', {
      name: 'a',
      exact: true,
    })
    const body = page.locator('.editor p').getByText('Body')
    await body.click()
    await expect(bulletList).toBeEnabled()
    await expect(heading).toContainText('Paragraph')

    // A click in a field.
    await field.click()
    await expect(field).toBeFocused()
    await expect(bulletList).toBeDisabled()
    await expect(heading).toContainText('Frontmatter')

    await body.click()
    await expect(bulletList).toBeEnabled()
    await expect(heading).toContainText('Paragraph')

    // ArrowUp from the start of the body.
    await select(page, 'a: 1'.length + 2 + 1)
    await page.keyboard.press('ArrowUp')
    await expect(field).toBeFocused()
    await expect(bulletList).toBeDisabled()

    await body.click()
    await expect(bulletList).toBeEnabled()
  })

  test('the top bar stays disabled after an undo from a field of the table', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nBody\n')
    const bulletList = page.locator('[data-top-bar-item="bullet-list"]')
    const field = table(page).getByRole('spinbutton', {
      name: 'a',
      exact: true,
    })
    await select(page, 'a: 1'.length + 2 + 1 + 'Body'.length)
    await page.keyboard.type('!')
    await expectMarkdown(page, '---\na: 1\n---\n\nBody!\n')

    await field.click()
    await expect(bulletList).toBeDisabled()
    // The undo gives back the selection of its step, in the body. The
    // focus stays in the field, so the selection stays in the frontmatter.
    await undo(page)
    await expectMarkdown(page, '---\na: 1\n---\n\nBody\n')
    await expect(field).toBeFocused()
    await expect(bulletList).toBeDisabled()
  })

  // The edit of the table is written when the mouse goes down in the
  // body. The click then puts the caret where it is, also when the text
  // of the frontmatter got longer.
  const edits: [name: string, typed: string, offset: number][] = [
    ['a short edit', 'abcd', 'Body text '.length],
    // The old place of a click near the start of the body is in the
    // frontmatter now.
    ['a long edit', 'abcdefghij', 1],
  ]
  for (const [name, typed, offset] of edits)
    test(`a click in the body after ${name} in the table puts the caret there`, async ({
      page,
    }) => {
      const body = 'Body text here'
      await open(page, `---\ntitle: Hello\n---\n\n${body}\n`)
      const title = table(page).getByRole('textbox', {
        name: 'title',
        exact: true,
      })
      await title.click()
      await title.press('End')
      await page.keyboard.type(typed)
      await clickAt(page, body, offset)
      await expect(page.locator('.editor')).toBeFocused()
      await page.keyboard.type('X')
      await expectMarkdown(
        page,
        `---\ntitle: Hello${typed}\n---\n\n${body.slice(0, offset)}X${body.slice(offset)}\n`
      )
    })

  test('a click with Shift in the body from a field puts the caret there', async ({
    page,
  }) => {
    const body = 'Body text here'
    await open(page, `---\ntitle: Hello\n---\n\n${body}\n`)
    await table(page)
      .getByRole('textbox', { name: 'title', exact: true })
      .click()
    await page.keyboard.down('Shift')
    await clickAt(page, body, 'Body '.length)
    await page.keyboard.up('Shift')
    await expect(page.locator('.editor')).toBeFocused()
    await page.keyboard.type('X')
    await expectMarkdown(page, '---\ntitle: Hello\n---\n\nBody Xtext here\n')
  })

  // A number field with a text that the browser rejects keeps it, with
  // its error. A click in the body writes nothing.
  for (const away of [false, true])
    test(`a rejected number stays out of the text on a click in the body${away ? ' after a click in another field' : ''}`, async ({
      page,
    }) => {
      const doc = '---\ntitle: Hello\ncount: 3\n---\n\nBody text here\n'
      await open(page, doc)
      const count = table(page).getByRole('spinbutton', {
        name: 'count',
        exact: true,
      })
      await count.click()
      await count.press('End')
      await page.keyboard.type('e')
      if (away) {
        await table(page)
          .getByRole('textbox', { name: 'title', exact: true })
          .click()
        await expect(count).toHaveAttribute('aria-invalid', 'true')
      }
      await clickAt(page, 'Body text here', 'Body '.length)
      await expect(count).toHaveAttribute('aria-invalid', 'true')
      await expect(page.locator('.editor')).toBeFocused()
      await clickAt(page, 'Body text here', 'Body text '.length)
      await page.keyboard.type('X')
      await expectMarkdown(
        page,
        doc.replace('Body text here', 'Body text Xhere')
      )
    })

  // Firefox clears the error of a date that is not complete before the
  // blur. The field still writes nothing.
  for (const away of ['another field', 'the body'])
    test(`a date that is not complete stays out of the text on a click in ${away}`, async ({
      page,
    }) => {
      const doc = '---\ntitle: Hello\nday: 2026-01-02\n---\n\nBody text here\n'
      await open(page, doc)
      const day = row(page, 'day').locator('input[type="date"]')
      await day.click()
      await page.keyboard.press('Backspace')
      const title = table(page).getByRole('textbox', {
        name: 'title',
        exact: true,
      })
      if (away === 'another field') {
        await title.click()
        await expect(day).toHaveAttribute('aria-invalid', 'true')
        await title.press('End')
        await page.keyboard.type('X')
        await title.press('Enter')
        await expectMarkdown(page, doc.replace('Hello', 'HelloX'))
      } else {
        await clickAt(page, 'Body text here', 'Body '.length)
        await expect(day).toHaveAttribute('aria-invalid', 'true')
        await expect(page.locator('.editor')).toBeFocused()
        await page.keyboard.type('X')
        await expectMarkdown(page, doc.replace('Body ', 'Body X'))
      }
    })

  test('a click with Shift in the body after the focus left the table puts the caret there', async ({
    page,
  }) => {
    const doc = '---\ntitle: Hello\n---\n\nFirst text\n\nBody text here\n'
    await open(page, doc)
    await page.evaluate(() => {
      const other = document.createElement('input')
      other.className = 'outside'
      document.body.prepend(other)
    })
    await table(page)
      .getByRole('textbox', { name: 'title', exact: true })
      .click()
    await page.locator('input.outside').click()
    await page.keyboard.down('Shift')
    await clickAt(page, 'Body text here', 'Body '.length)
    await page.keyboard.up('Shift')
    await expect(page.locator('.editor')).toBeFocused()
    await page.keyboard.type('X')
    await expectMarkdown(page, doc.replace('Body ', 'Body X'))
  })

  test('the block buttons of the top bar are disabled in the frontmatter', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nBody\n')
    const bulletList = page.locator('[data-top-bar-item="bullet-list"]')
    const quote = page.locator('[data-top-bar-item="quote"]')
    await page.locator('.editor p').getByText('Body').click()
    await expect(bulletList).toBeEnabled()
    await expect(quote).toBeEnabled()

    await toggle(page).click()
    await codeMirror(page).getByText('a: 1').click()
    await expect(bulletList).toBeDisabled()
    await expect(quote).toBeDisabled()
    await expect(page.locator('.top-bar-heading-button')).toContainText(
      'Frontmatter'
    )

    await page.locator('.editor p').getByText('Body').click()
    await expect(bulletList).toBeEnabled()
  })
})

test.describe('focus', () => {
  const doc = '---\ntitle: Hello\ncount: 3\n---\n\nBody\n'

  for (const typed of ['', '7'])
    test(`the field keeps the focus when the views are made again${typed ? ', with a text that is not written' : ''}`, async ({
      page,
    }) => {
      await open(page, doc)
      const title = table(page).getByRole('textbox', {
        name: 'title',
        exact: true,
      })
      await title.click()
      await title.press('End')
      await page.keyboard.type(typed)
      // The new texts show that the views are new.
      await page.evaluate(() =>
        window.__crepe__.setLocale({ 'frontmatter.source': 'YAML' })
      )
      await expect(
        frontmatter(page).getByRole('button', { name: 'YAML', exact: true })
      ).toBeVisible()

      await expect(title).toBeFocused()
      await expectMarkdown(page, doc.replace('Hello', `Hello${typed}`))
      await page.keyboard.type('!')
      await title.press('Enter')
      await expectMarkdown(page, doc.replace('Hello', `Hello${typed}!`))
    })

  const setLocale = async (page: Page) => {
    await page.evaluate(() =>
      window.__crepe__.setLocale({ 'frontmatter.source': 'YAML' })
    )
    await expect(
      frontmatter(page).getByRole('button', { name: 'YAML', exact: true })
    ).toBeVisible()
  }

  test('the field of an item keeps the focus when the views are made again', async ({
    page,
  }) => {
    const list = '---\ntags: [a, b, c]\n---\n\nBody\n'
    await open(page, list)
    const item = row(page, 'tags').locator('.frontmatter-item-input').nth(1)
    await item.click()
    await setLocale(page)
    await expect(item).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.type('x')
    await page.keyboard.press('Enter')
    await expectMarkdown(page, list.replace('b,', 'bx,'))
  })

  test('the row of a new property keeps the focus when the views are made again', async ({
    page,
  }) => {
    await open(page, doc)
    await table(page).getByRole('button', { name: 'Add property' }).click()
    await page.keyboard.type('fresh')
    await setLocale(page)
    await expect(
      row(page, 'fresh').locator('.frontmatter-key-name')
    ).toBeFocused()
    await expectMarkdown(page, doc.replace('count: 3', 'count: 3\nfresh:'))
  })
})

test.describe('history', () => {
  test('each change of the table is one undo step', async ({ page }) => {
    await open(page, fixture)
    const t = table(page)
    const title = t.getByRole('textbox', { name: 'title', exact: true })
    await title.fill('World')
    await title.press('Enter')
    const first = fixtureWith('title:   Hello', 'title:   World')
    await expectMarkdown(page, first)

    const draft = t.getByRole('checkbox', { name: 'draft', exact: true })
    await draft.click()
    const second = first.replace('draft: true', 'draft: false')
    await expectMarkdown(page, second)

    const add = t.getByRole('textbox', { name: 'Add item', exact: true })
    await add.fill('c')
    await add.press('Enter')
    const third = second.replace('tags: [a,  b]', 'tags: [a,  b,  c]')
    await expectMarkdown(page, third)

    // Undo from a control of the table, with no text that is not written.
    await draft.focus()
    await undo(page)
    await expectMarkdown(page, second)
    await undo(page)
    await expectMarkdown(page, first)
    await expect(draft).toBeChecked()
    await undo(page)
    await expectMarkdown(page, fixture)
    await expect(title).toHaveValue('Hello')

    await redo(page)
    await expectMarkdown(page, first)
    await redo(page)
    await expectMarkdown(page, second)
    await redo(page)
    await expectMarkdown(page, third)
  })

  test('an undo of the input rule from the table keeps the focus in the editor', async ({
    page,
  }) => {
    await open(page, '')
    await page.locator('.editor').focus()
    await page.keyboard.type('---')
    const add = table(page).getByRole('button', {
      name: 'Add property',
      exact: true,
    })
    await expect(add).toBeFocused()

    await undo(page)
    await expect(frontmatter(page)).toHaveCount(0)
    await expect(page.locator('.editor')).toBeFocused()
    await redo(page)
    await expect(add).toBeFocused()
    await expectMarkdown(page, '---\n---\n')
  })

  test('two quick changes of the table are two undo steps', async ({
    page,
  }) => {
    // The time of the page stands still, so the two toggles always come
    // in the time in which the history joins the changes of the document
    // into one step. The timers still run.
    await page.clock.setFixedTime(new Date('2026-01-02T00:00:00Z'))
    await open(page, fixture)
    const draft = table(page).getByRole('checkbox', {
      name: 'draft',
      exact: true,
    })
    const first = fixtureWith('draft: true', 'draft: false')
    await draft.click()
    await expectMarkdown(page, first)
    await draft.click()
    await expectMarkdown(page, fixture)

    await undo(page)
    await expectMarkdown(page, first)
    await expect(draft).not.toBeChecked()
    await undo(page)
    await expectMarkdown(page, fixture)
  })
})

test.describe('read-only', () => {
  test('the controls are disabled and the toggle works', async ({ page }) => {
    await open(page, fixture)
    await page.evaluate(() => window.__crepe__.setReadonly(true))
    const t = table(page)

    await expect(
      t.getByRole('textbox', { name: 'title', exact: true })
    ).toBeDisabled()
    await expect(
      t.getByRole('spinbutton', { name: 'count', exact: true })
    ).toBeDisabled()
    await expect(
      t.getByRole('checkbox', { name: 'draft', exact: true })
    ).toBeDisabled()
    await expect(row(page, 'date').locator('input')).toBeDisabled()
    await expect(
      t.getByRole('textbox', { name: 'Item 1', exact: true })
    ).toBeDisabled()
    // The buttons that change the table are not there.
    await expect(
      t.getByRole('button', { name: 'Add property', exact: true })
    ).toHaveCount(0)
    await expect(
      t.getByRole('button', { name: 'Move title', exact: true })
    ).toHaveCount(0)
    await expect(
      t.getByRole('button', { name: 'Remove title', exact: true })
    ).toHaveCount(0)
    await expect(
      t.getByRole('button', { name: 'title', exact: true })
    ).toHaveCount(0)

    await expect(toggle(page)).toBeEnabled()
    await toggle(page).click()
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'source')
    await expect(codeMirror(page)).toHaveAttribute('aria-readonly', 'true')
    await toggle(page).click()
    await expect(frontmatter(page)).toHaveAttribute('data-view', 'properties')
    expect(await getMarkdown(page)).toBe(fixture)

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    await expect(
      t.getByRole('textbox', { name: 'title', exact: true })
    ).toBeEnabled()
    await expect(
      t.getByRole('button', { name: 'Add property', exact: true })
    ).toBeVisible()
  })
})

test.describe('theme', () => {
  const dated = '---\ndate: 2026-01-02\n---\n\nBody\n'

  async function schemes(page: Page) {
    const date = row(page, 'date').locator('input[type="date"]')
    await expect(date).toBeVisible()
    return {
      variable: await frontmatter(page).evaluate((dom) =>
        getComputedStyle(dom).getPropertyValue('--crepe-color-scheme').trim()
      ),
      block: await frontmatter(page).evaluate(
        (dom) => getComputedStyle(dom).colorScheme
      ),
      date: await date.evaluate((dom) => getComputedStyle(dom).colorScheme),
    }
  }

  test('the dark theme gives the table a dark color scheme', async ({
    page,
  }) => {
    await open(page, dated, 'theme=dark')
    expect(await schemes(page)).toEqual({
      variable: 'dark',
      block: 'dark',
      date: 'dark',
    })
  })

  // The virtual cursor of Crepe makes the native caret transparent in the
  // editor. The fields of the table must show their own caret.
  test('each field of the table shows its caret', async ({ page }) => {
    await open(page, fixture)
    const fields = frontmatter(page).locator('input, textarea')
    await expect(fields.first()).toBeVisible()
    const colors = await fields.evaluateAll((list) =>
      list.map((dom) => getComputedStyle(dom).caretColor)
    )
    expect(colors.length).toBeGreaterThan(3)
    for (const color of colors) {
      expect(color).not.toBe('rgba(0, 0, 0, 0)')
      expect(color).not.toBe('transparent')
    }
  })

  test('the light theme gives the table a light color scheme', async ({
    page,
  }) => {
    await open(page, dated)
    expect(await schemes(page)).toEqual({
      variable: 'light',
      block: 'light',
      date: 'light',
    })
  })
})
