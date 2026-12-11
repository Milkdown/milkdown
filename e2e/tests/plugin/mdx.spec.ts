import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import {
  focusEditor,
  getMarkdown,
  getSelectionSnapshot,
  pressMetaKey,
  setMarkdown,
  waitNextFrame,
} from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/plugin-mdx/')
})

/// Put the caret in the editor right after the first `text` that a text
/// node has, as a click there does.
async function setCaretAfter(page: Page, text: string) {
  await focusEditor(page)
  await page.evaluate((text: string) => {
    const root = document.querySelector('.editor')!
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1
      if (at < 0) continue
      document.getSelection()?.collapse(node, at + text.length)
      return
    }
    throw new Error(`No text node has "${text}"`)
  }, text)
  await waitNextFrame(page)
}

async function undo(page: Page) {
  const up = await pressMetaKey(page)
  await page.keyboard.press('KeyZ')
  await up()
}

// A little more than the time in which the history takes two edits as
// one.
const HISTORY_GROUP_DELAY = 600

const invalid = '.editor pre[data-type="mdx-invalid"]'

test.describe('components', () => {
  test('shows a block component and takes text in it', async ({ page }) => {
    await setMarkdown(page, '<Callout type="warning">\n  first\n</Callout>\n')

    const callout = page.locator('.editor .callout')
    await expect(callout).toHaveAttribute('data-variant', 'warning')
    await expect(callout).toHaveAttribute('data-type', 'mdx-jsx-flow')
    await expect(callout.locator('p')).toHaveText('first')

    await setCaretAfter(page, 'first')
    await page.keyboard.type(' line')
    await page.keyboard.press('Enter')
    await page.keyboard.type('second')

    await expect(callout.locator('p')).toHaveText(['first line', 'second'])
    expect(await getMarkdown(page)).toBe(
      '<Callout type="warning">\n  first line\n\n  second\n</Callout>\n'
    )
  })

  test('shows an inline component and takes text in it', async ({ page }) => {
    await setMarkdown(page, 'Press <Kbd>Ctrl</Kbd> now\n')

    const kbd = page.locator('.editor p kbd')
    await expect(kbd).toHaveText('Ctrl')
    await expect(kbd).toHaveAttribute('data-type', 'mdx-jsx-text')

    await setCaretAfter(page, 'Ctrl')
    await page.keyboard.type('+C')

    await expect(kbd).toHaveText('Ctrl+C')
    expect(await getMarkdown(page)).toBe('Press <Kbd>Ctrl+C</Kbd> now\n')
  })

  test('shows a component it does not know with its tag', async ({ page }) => {
    const markdown = '<Chart data={[1, 2]} title="a">\n  body\n</Chart>\n'
    await setMarkdown(page, markdown)

    const chart = page.locator('.editor .milkdown-mdx-jsx')
    await expect(chart.locator('.milkdown-mdx-jsx-label')).toHaveText(
      '<Chart data={[1, 2]} title="a">'
    )
    await expect(chart.locator('.milkdown-mdx-jsx-content p')).toHaveText(
      'body'
    )

    await setCaretAfter(page, 'body')
    await page.keyboard.type('!')
    expect(await getMarkdown(page)).toBe(
      '<Chart data={[1, 2]} title="a">\n  body!\n</Chart>\n'
    )
  })

  test('keeps expressions and statements as they are', async ({ page }) => {
    const markdown =
      "import { Chart } from './chart'\n\nThere are {props.count} items.\n\n{props.children}\n"
    await setMarkdown(page, markdown)

    await expect(page.locator('.editor [data-type="mdx-esm"]')).toHaveText(
      "import { Chart } from './chart'"
    )
    expect(await getMarkdown(page)).toBe(markdown)
  })

  // The browser puts the text in the element that is before the caret.
  // `a <br />` becomes `a <br>x</br>`, and `<Kbd>k</Kbd>` becomes
  // `<Kbd>kx</Kbd>`.
  test.fixme('types after an inline component, not in it', async ({ page }) => {
    await setMarkdown(page, 'Press <Kbd>Ctrl</Kbd>\n')
    await focusEditor(page)
    await page.evaluate(() => {
      const paragraph = document.querySelector('.editor p')!
      document.getSelection()?.collapse(paragraph, paragraph.childNodes.length)
    })
    await waitNextFrame(page)
    await page.keyboard.type('!')

    expect(await getMarkdown(page)).toBe('Press <Kbd>Ctrl</Kbd>!\n')
  })
})

test.describe('text', () => {
  test('writes typed braces and angle brackets as text', async ({ page }) => {
    await focusEditor(page)
    await page.keyboard.type('a {b} and <c>')

    await expect(page.locator('.editor p')).toHaveText('a {b} and <c>')
    await expect(page.locator(invalid)).toHaveCount(0)

    const markdown = await getMarkdown(page)
    expect(markdown).toBe('a \\{b} and \\<c>\n')

    // What was written reads back as the same text.
    await setMarkdown(page, markdown)
    await expect(page.locator('.editor p')).toHaveText('a {b} and <c>')
    await expect(page.locator(invalid)).toHaveCount(0)
  })
})

test.describe('text that is not valid MDX', () => {
  test('keeps the text and says what is wrong', async ({ page }) => {
    await setMarkdown(page, 'before\n\na <br> b\n\nafter\n')

    const node = page.locator(invalid)
    await expect(node).toHaveText('a <br> b')
    await expect(node).toHaveAttribute(
      'data-message',
      'Expected a closing tag for `<br>` before the end of `paragraph`'
    )
    await expect(page.locator('.editor p')).toHaveText(['before', 'after'])
    expect(await getMarkdown(page)).toBe('before\n\na <br> b\n\nafter\n')
  })

  test('replaces the node while typing once the text is valid', async ({
    page,
  }) => {
    await setMarkdown(page, 'a <br> b\n')
    await expect(page.locator(invalid)).toHaveCount(1)

    await setCaretAfter(page, '<br')
    await page.keyboard.type(' /')

    await expect(page.locator(invalid)).toHaveCount(0)
    await expect(page.locator('.editor p')).toHaveCount(1)

    // The caret is still right after the tag.
    expect(await getSelectionSnapshot(page)).toBe('a ┃ b')
    expect(await getMarkdown(page)).toBe('a <br /> b\n')
  })

  test('gives the node back on undo', async ({ page }) => {
    await setMarkdown(page, 'a <br> b\n')
    // The history must not take the next edit as a part of loading the
    // text.
    await page.waitForTimeout(HISTORY_GROUP_DELAY)
    await setCaretAfter(page, '<br')
    await page.keyboard.type('/')
    await expect(page.locator(invalid)).toHaveCount(0)

    await undo(page)

    await expect(page.locator(invalid)).toHaveText('a <br> b')
    expect(await getMarkdown(page)).toBe('a <br> b\n')
  })

  test('keeps a node that is still not valid while typing', async ({
    page,
  }) => {
    await setMarkdown(page, 'a <br> b\n')
    await setCaretAfter(page, 'a <br> b')
    await page.keyboard.type(' c')

    await expect(page.locator(invalid)).toHaveText('a <br> b c')
    expect(await getMarkdown(page)).toBe('a <br> b c\n')
  })

  test('reads the valid part when the caret leaves the node', async ({
    page,
  }) => {
    await setMarkdown(page, 'a <br> b\n\nlast\n')
    await setCaretAfter(page, 'a <br> b')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('c')
    await expect(page.locator(invalid)).toHaveText('a <br> b\n\nc')

    await setCaretAfter(page, 'last')

    await expect(page.locator(invalid)).toHaveText('a <br> b')
    await expect(page.locator('.editor p')).toHaveText(['c', 'last'])
    expect(await getMarkdown(page)).toBe('a <br> b\n\nc\n\nlast\n')
  })

  test('reads the node again when the editor loses focus', async ({ page }) => {
    await setMarkdown(page, 'a <br> b\n\nlast\n')
    await setCaretAfter(page, 'a <br> b')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('c')

    await page.locator('#log').focus()

    await expect(page.locator(invalid)).toHaveText('a <br> b')
    await expect(page.locator('.editor p')).toHaveText(['c', 'last'])
  })

  test('waits for an input method before it replaces the node', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Composition needs CDP')

    await setMarkdown(page, 'a <br> b\n\nlast\n')
    await setCaretAfter(page, '<br')

    const client = await page.context().newCDPSession(page)
    await client.send('Input.imeSetComposition', {
      text: ' /',
      selectionStart: 2,
      selectionEnd: 2,
    })
    await waitNextFrame(page)
    // The text is valid now, and it is still being composed.
    await expect(page.locator(invalid)).toHaveText('a <br /> b')

    await client.send('Input.insertText', { text: ' /' })
    await setCaretAfter(page, 'last')

    await expect(page.locator(invalid)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe('a <br /> b\n\nlast\n')
  })

  test('joins the tags of a component once its content is valid', async ({
    page,
  }) => {
    await setMarkdown(page, '<Callout>\n\na { b\n\n</Callout>\n')
    await expect(page.locator(invalid)).toHaveText([
      '<Callout>',
      'a { b',
      '</Callout>',
    ])

    await setCaretAfter(page, 'a { b')
    await page.keyboard.type(' }')

    await expect(page.locator(invalid)).toHaveCount(0)
    await expect(page.locator('.editor .callout p')).toHaveText('a { b }')
    expect(await getMarkdown(page)).toBe('<Callout>\n  a { b }\n</Callout>\n')

    // The caret is still at the end of the text that was typed.
    await page.keyboard.type('!')
    expect(await getMarkdown(page)).toBe('<Callout>\n  a { b }!\n</Callout>\n')
  })
})
