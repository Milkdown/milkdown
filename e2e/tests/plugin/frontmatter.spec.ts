import { expect, type Page, test } from '@playwright/test'

import {
  focusEditor,
  frontmatterText,
  getMarkdown,
  paste,
  select,
  selectAll,
  topLevel,
  waitNextFrame,
} from '../misc'

/// Open the page with `markdown` as the first document of the editor.
async function open(page: Page, markdown = '') {
  await page.addInitScript((markdown) => {
    window.__defaultMarkdown__ = markdown
  }, markdown)
  await page.goto('/plugin-frontmatter/')
  await expect(page.locator('.editor')).toBeVisible()
}

/// The name of the top-level node that has the selection head.
async function headBlock(page: Page) {
  return page.evaluate(() => {
    const { $head } = window.__view__.state.selection
    return $head.node(1)?.type.name ?? null
  })
}

const frontmatter = (page: Page) =>
  page.locator('.editor pre[data-type="frontmatter"]')

test.describe('load', () => {
  test('shows the frontmatter and gives the same markdown back', async ({
    page,
  }) => {
    const markdown = '---\ntitle: a\n---\n\n# Hello\n'
    await open(page, markdown)

    await expect(frontmatter(page)).toHaveText('title: a')
    await expect(frontmatter(page)).toHaveAttribute('data-format', 'yaml')
    await expect(page.locator('.editor h1')).toHaveText('Hello')
    expect(await topLevel(page)).toEqual(['frontmatter', 'heading'])
    expect(await getMarkdown(page)).toBe(markdown)
  })

  test('starts with the caret in the body', async ({ page }) => {
    await open(page, '---\ntitle: a\n---\n\n# Hello\n')

    expect(await headBlock(page)).toBe('heading')
    await focusEditor(page)
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('---\ntitle: a\n---\n\n# XHello\n')
  })
})

test.describe('input rule', () => {
  test('--- at the start of an empty document makes a frontmatter', async ({
    page,
  }) => {
    await open(page)
    await focusEditor(page)
    await page.keyboard.type('---')

    await expect(frontmatter(page)).toBeVisible()
    await expect(page.locator('.editor hr')).toHaveCount(0)
    expect(await headBlock(page)).toBe('frontmatter')

    await page.keyboard.type('title: a')
    expect(await getMarkdown(page)).toBe('---\ntitle: a\n---\n')
    expect(await topLevel(page)).toEqual(['frontmatter', 'paragraph'])
  })

  test('--- later in the body makes a thematic break', async ({ page }) => {
    await open(page, 'text\n')
    // The end of `text`.
    await select(page, 5)
    await page.keyboard.press('Enter')
    await page.keyboard.type('---')

    await expect(page.locator('.editor hr')).toHaveCount(1)
    await expect(frontmatter(page)).toHaveCount(0)
    // The kit page has no trailing plugin, so no paragraph comes after.
    expect(await topLevel(page)).toEqual(['paragraph', 'hr'])
    expect(await getMarkdown(page)).toBe('text\n\n***\n')
  })

  test('--- in the body after a frontmatter makes a thematic break', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n')
    await focusEditor(page)
    await page.keyboard.type('---')

    await expect(page.locator('.editor hr')).toHaveCount(1)
    expect(await frontmatterText(page)).toBe('a: 1')
    expect(await topLevel(page)).toEqual(['frontmatter', 'hr'])
    expect(await getMarkdown(page)).toBe('---\na: 1\n---\n\n***\n')
  })
})

test.describe('boundary', () => {
  test('Backspace at the start of the body does not join it', async ({
    page,
  }) => {
    const markdown = '---\na: 1\n---\n\nbody\n'
    await open(page, markdown)
    await focusEditor(page)
    expect(await headBlock(page)).toBe('paragraph')

    await page.keyboard.press('Backspace')
    await waitNextFrame(page)
    expect(await topLevel(page)).toEqual(['frontmatter', 'paragraph'])
    expect(await getMarkdown(page)).toBe(markdown)
    // The caret goes to the end of the frontmatter.
    expect(await headBlock(page)).toBe('frontmatter')
    await page.keyboard.type('0')
    expect(await getMarkdown(page)).toBe('---\na: 10\n---\n\nbody\n')
  })

  test('typing over a selection across the boundary keeps both nodes', async ({
    page,
  }) => {
    await open(page, '---\na: 1\nb: 2\n---\n\nbody\n')
    // From after `a: 1` in the frontmatter to after `bo` in the body. The
    // frontmatter takes `'a: 1\nb: 2'.length + 2` positions.
    await select(page, 1 + 'a: 1'.length, 'a: 1\nb: 2'.length + 2 + 1 + 2)
    await page.keyboard.type('X')

    expect(await topLevel(page)).toEqual(['frontmatter', 'paragraph'])
    expect(await frontmatterText(page)).toBe('a: 1')
    expect(await getMarkdown(page)).toBe('---\na: 1\n---\n\nXdy\n')
  })

  test('select from the frontmatter into the body with the keys', async ({
    page,
  }) => {
    await open(page, '---\na: 1\n---\n\nbody\n')
    // The end of `a: 1`. Shift-ArrowDown takes the head into the body. Each
    // browser puts it at its own place in `body`.
    await select(page, 1 + 'a: 1'.length)
    await page.keyboard.down('Shift')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.up('Shift')
    await waitNextFrame(page)
    expect(await headBlock(page)).toBe('paragraph')
    await page.keyboard.type('X')

    expect(await topLevel(page)).toEqual(['frontmatter', 'paragraph'])
    expect(await frontmatterText(page)).toBe('a: 1')
    expect(await getMarkdown(page)).toMatch(
      /^---\na: 1\n---\n\nX(body|ody|dy|y|)\n$/
    )
  })
})

test.describe('paste', () => {
  const pasted = '---\na: 1\n---\n\ntext'

  test('a paste in the body gives a code block', async ({ page }) => {
    await open(page, 'start\n')
    // The end of `start`.
    await select(page, 6)
    await page.keyboard.press('Enter')
    await paste(page, { 'text/plain': pasted })

    await expect(page.locator('.editor pre code')).toHaveText('a: 1')
    await expect(frontmatter(page)).toHaveCount(0)
    expect(await topLevel(page)).toEqual([
      'paragraph',
      'code_block',
      'paragraph',
    ])
    expect(await getMarkdown(page)).toBe(
      'start\n\n```yaml\na: 1\n```\n\ntext\n'
    )
  })

  test('a paste over the whole document keeps the frontmatter', async ({
    page,
  }) => {
    await open(page, '# Old\n\nold text\n')
    await focusEditor(page)
    await selectAll(page)
    await paste(page, { 'text/plain': pasted })

    await expect(frontmatter(page)).toHaveText('a: 1')
    expect(await topLevel(page)).toEqual(['frontmatter', 'paragraph'])
    expect(await getMarkdown(page)).toBe('---\na: 1\n---\n\ntext\n')
  })
})
