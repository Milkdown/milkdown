import type { Locator, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import {
  getMarkdown,
  pressLineStart,
  select,
  setMarkdown,
  topLevel,
  waitNextFrame,
} from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-streaming/')
})

async function simulateStream(
  page: Page,
  tokens: string[],
  options?: { delayMs?: number; insertAt?: 'cursor' | 'selection' | number }
) {
  const delayMs = options?.delayMs ?? 30
  const insertAt = options?.insertAt
  await page.evaluate(
    (pos) =>
      window.__startStreaming__(pos != null ? { insertAt: pos } : undefined),
    insertAt
  )
  await waitNextFrame(page)

  for (const token of tokens) {
    await page.evaluate((t) => window.__pushChunk__(t), token)
    if (delayMs > 0) await page.waitForTimeout(delayMs)
  }
}

/// Click `target` and move the cursor to the start of its line.
///
/// ProseMirror treats a cursor at the start of the document within 200ms
/// of focus as the browser resetting the selection on focus, and puts the
/// selection of the state back. A `Home` right after the click is undone
/// then when the line is the first one, so wait until that time is over.
async function clickLineStart(page: Page, target: Locator) {
  await target.click()
  await page.waitForTimeout(250)
  await pressLineStart(page)
}

/// Wait for the streaming flush to apply by checking that the editor
/// contains the expected text. Uses Playwright's auto-retry instead of
/// a fixed timeout.
async function waitForFlush(page: Page, expectedText: string) {
  const editor = page.locator('.editor')
  await expect(editor).toContainText(expectedText, { timeout: 2000 })
}

test.describe('streaming basics', () => {
  test('streaming renders content progressively', async ({ page }) => {
    await simulateStream(page, ['# Hello', '\n\n', 'World'])
    await waitForFlush(page, 'World')

    const editor = page.locator('.editor')
    await expect(editor.locator('h1')).toContainText('Hello')
    await expect(editor.locator('p').first()).toContainText('World')
  })

  test('endStreaming finalizes content', async ({ page }) => {
    await simulateStream(page, ['# Title', '\n\n', 'Paragraph.'])
    await waitForFlush(page, 'Paragraph.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('# Title')
    expect(markdown).toContain('Paragraph.')
  })

  test('editor is locked during streaming', async ({ page }) => {
    await setMarkdown(page, 'Original content.')
    await waitNextFrame(page)

    await page.evaluate(() => window.__startStreaming__())
    await waitNextFrame(page)

    // Try typing while streaming
    const editor = page.locator('.editor')
    await editor.click()
    await page.keyboard.type('SHOULD NOT APPEAR')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).not.toContain('SHOULD NOT APPEAR')
  })

  test('editor unlocks after endStreaming', async ({ page }) => {
    await simulateStream(page, ['Hello'])
    await waitForFlush(page, 'Hello')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    await editor.click()
    await page.keyboard.type(' UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('UNLOCKED')
  })
})

test.describe('streaming abort', () => {
  test('abort with keep=false restores original document', async ({ page }) => {
    await setMarkdown(page, 'Original content.')
    await waitNextFrame(page)

    await simulateStream(page, ['# Replaced', '\n\n', 'New stuff.'])
    await waitForFlush(page, 'New stuff.')

    await page.evaluate(() => window.__abortStreaming__({ keep: false }))
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Original content')
    expect(markdown).not.toContain('Replaced')
  })

  test('abort with keep=true preserves partial content', async ({ page }) => {
    await simulateStream(page, ['# Partial', '\n\n', 'Content.'])
    await waitForFlush(page, 'Content.')

    await page.evaluate(() => window.__abortStreaming__({ keep: true }))
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Partial')
  })

  test('editor unlocks after abort', async ({ page }) => {
    await page.evaluate(() => window.__startStreaming__())
    await waitNextFrame(page)

    await page.evaluate(() => window.__abortStreaming__({ keep: false }))
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    await editor.click()
    await page.keyboard.type('UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('UNLOCKED')
  })
})

test.describe('streaming with multiple blocks', () => {
  test('renders heading, paragraph, and list', async ({ page }) => {
    const tokens = [
      '# My Title',
      '\n\n',
      'A paragraph of text.',
      '\n\n',
      '- Item 1',
      '\n',
      '- Item 2',
      '\n',
      '- Item 3',
    ]
    await simulateStream(page, tokens)
    await waitForFlush(page, 'Item 3')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('# My Title')
    expect(markdown).toContain('A paragraph of text.')
    expect(markdown).toContain('Item 1')
    expect(markdown).toContain('Item 3')
  })

  test('renders code block streamed token by token', async ({ page }) => {
    const tokens = [
      '```',
      'typescript',
      '\n',
      'const ',
      'x ',
      '= ',
      '1',
      '\n',
      '```',
    ]
    await simulateStream(page, tokens)
    await waitForFlush(page, 'const')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('const x = 1')
  })
})

test.describe('insert-at-cursor', () => {
  test('insert at cursor preserving surrounding content', async ({ page }) => {
    await setMarkdown(page, 'Before.\n\nAfter.')
    await waitNextFrame(page)

    // Click at the end of "Before." paragraph to place cursor
    const editor = page.locator('.editor')
    await editor.locator('p').first().click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    await simulateStream(page, ['Inserted text.'], { insertAt: 'cursor' })
    await waitForFlush(page, 'Inserted text.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Before.')
    expect(markdown).toContain('Inserted text.')
    expect(markdown).toContain('After.')
  })

  test('insert at cursor replaces empty paragraph with blocks', async ({
    page,
  }) => {
    // An empty editor holds one empty paragraph, which streaming
    // replaces.
    const editor = page.locator('.editor')
    await editor.locator('p').first().click()
    await waitNextFrame(page)

    await simulateStream(
      page,
      ['# Hello\n\nA paragraph.\n\n- Item 1\n- Item 2'],
      { insertAt: 'cursor' }
    )
    await waitForFlush(page, 'Item 2')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('# Hello')
    expect(markdown).toContain('A paragraph.')
    expect(markdown).toContain('Item 1')
    expect(markdown).toContain('Item 2')
  })

  test('insert at end of document', async ({ page }) => {
    await setMarkdown(page, 'Existing content.')
    await waitNextFrame(page)

    // Move cursor to end of document
    const editor = page.locator('.editor')
    await editor.locator('p').last().click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    await simulateStream(page, ['## Appended'], {
      insertAt: 'cursor',
    })
    await waitForFlush(page, 'Appended')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Existing content.')
    expect(markdown).toContain('Appended')
  })

  test('abort insert mode restores original', async ({ page }) => {
    await setMarkdown(page, 'Original only.')
    await waitNextFrame(page)

    // Click at end of paragraph to place cursor
    const editor = page.locator('.editor')
    await editor.locator('p').first().click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    await simulateStream(page, ['Inserted stuff.'], { insertAt: 'cursor' })
    await waitForFlush(page, 'Inserted stuff.')

    await page.evaluate(() => window.__abortStreaming__({ keep: false }))
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Original only.')
    expect(markdown).not.toContain('Inserted stuff')
  })

  test('insert after code block preserves code', async ({ page }) => {
    await setMarkdown(page, '```typescript\nconst x = 1\n```\n\nEnd.')
    await waitNextFrame(page)

    // Click at the end to place cursor after code block
    const editor = page.locator('.editor')
    const endP = editor.locator('p').last()
    await endP.click()
    await waitNextFrame(page)

    await simulateStream(page, ['New paragraph after code.'], {
      insertAt: 'cursor',
    })
    await waitForFlush(page, 'New paragraph after code.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('const x = 1')
    expect(markdown).toContain('New paragraph after code.')
  })

  test('insert after table preserves table', async ({ page }) => {
    await setMarkdown(page, '| A | B |\n| --- | --- |\n| 1 | 2 |\n\nEnd.')
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    const endP = editor.locator('p').last()
    await endP.click()
    await waitNextFrame(page)

    await simulateStream(page, ['After table.'], { insertAt: 'cursor' })
    await waitForFlush(page, 'After table.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // Table content should be preserved
    expect(markdown).toContain('A')
    expect(markdown).toContain('After table.')
  })

  test('insert between paragraphs preserves surrounding', async ({ page }) => {
    await setMarkdown(page, 'First paragraph.\n\nSecond paragraph.')
    await waitNextFrame(page)

    // Click at the start of second paragraph to place cursor between them
    const editor = page.locator('.editor')
    await clickLineStart(page, editor.locator('p').last())
    await waitNextFrame(page)

    await simulateStream(page, ['Middle content.'], { insertAt: 'cursor' })
    await waitForFlush(page, 'Middle content.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('First paragraph.')
    expect(markdown).toContain('Middle content.')
    expect(markdown).toContain('Second paragraph.')
  })

  test('insert inside empty list item streams correctly', async ({ page }) => {
    await setMarkdown(page, '- ')
    await waitNextFrame(page)

    // Click inside the empty list item
    const editor = page.locator('.editor')
    await editor.locator('li').first().click()
    await waitNextFrame(page)

    await simulateStream(
      page,
      ['First line\n\nSecond paragraph.\n\n- Nested 1\n- Nested 2'],
      { insertAt: 'cursor' }
    )
    await waitForFlush(page, 'Nested 2')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('First line')
    expect(markdown).toContain('Second paragraph.')
    expect(markdown).toContain('Nested 1')
    expect(markdown).toContain('Nested 2')
  })

  test('insert inside list item uses plain text', async ({ page }) => {
    await setMarkdown(page, '- Item A\n- Item B')
    await waitNextFrame(page)

    // Click inside the first list item
    const editor = page.locator('.editor')
    const firstItem = editor.locator('li').first()
    await firstItem.click()
    await waitNextFrame(page)

    await simulateStream(page, [' extra'], { insertAt: 'cursor' })
    await waitForFlush(page, 'extra')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('extra')
    expect(markdown).toContain('Item B')
  })

  test('insert multi-line content inside list item splits inline and blocks', async ({
    page,
  }) => {
    await setMarkdown(page, '- Item A\n- Item B')
    await waitNextFrame(page)

    // Click inside the first list item
    const editor = page.locator('.editor')
    const firstItem = editor.locator('li').first()
    await firstItem.click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    // Stream multi-line content: first line merges into list item,
    // remaining lines become blocks after the list
    await simulateStream(
      page,
      [' suffix\n\nNew paragraph after list.\n\n- New item 1\n- New item 2'],
      { insertAt: 'cursor' }
    )
    await waitForFlush(page, 'New item 2')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // First line merged into the list item
    expect(markdown).toContain('suffix')
    // Block content inserted after the list
    expect(markdown).toContain('New paragraph after list.')
    expect(markdown).toContain('New item 1')
    expect(markdown).toContain('New item 2')
    // Original second list item preserved
    expect(markdown).toContain('Item B')
  })

  test('insert multi-line content inside code block stays as plain text', async ({
    page,
  }) => {
    await setMarkdown(page, '```\nexisting code\n```')
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    const codeBlock = editor.locator('.milkdown-code-block').first()
    await codeBlock.click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    // Multi-line content in code block should NOT be split into blocks
    await simulateStream(page, ['\n- not a list\n- just text'], {
      insertAt: 'cursor',
    })
    await waitForFlush(page, 'just text')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // All content stays as plain text inside the code block
    expect(markdown).toContain('existing code')
    expect(markdown).toContain('- not a list')
    expect(markdown).toContain('- just text')
  })

  test('insert inside code block uses plain text', async ({ page }) => {
    await setMarkdown(page, '```\noriginal code\n```')
    await waitNextFrame(page)

    // Click inside the code block
    const editor = page.locator('.editor')
    const codeBlock = editor.locator('.milkdown-code-block').first()
    await codeBlock.click()
    await waitNextFrame(page)

    await simulateStream(page, ['\nnew line'], { insertAt: 'cursor' })
    await waitForFlush(page, 'new line')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('original code')
    expect(markdown).toContain('new line')
  })

  test('insert inside table cell uses plain text', async ({ page }) => {
    await setMarkdown(page, '| A | B |\n| --- | --- |\n| 1 | 2 |')
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    const firstCell = editor.locator('td').first()
    await firstCell.click()
    await waitNextFrame(page)

    await simulateStream(page, ['hello\n- list item'], { insertAt: 'cursor' })
    await waitForFlush(page, 'hello')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // Should be plain text inside table, not parsed as list
    expect(markdown).toContain('hello')
    // Table structure preserved
    expect(markdown).toContain('A')
    expect(markdown).toContain('B')
  })

  test('insert inside heading splits inline and blocks', async ({ page }) => {
    await setMarkdown(page, '# My Title\n\nParagraph below.')
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    await editor.locator('h1').click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    await simulateStream(page, [' Extended\n\nNew content after heading.'], {
      insertAt: 'cursor',
    })
    await waitForFlush(page, 'New content after heading.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // First line merged into heading
    expect(markdown).toContain('Extended')
    // Block content after heading
    expect(markdown).toContain('New content after heading.')
    // Original paragraph preserved
    expect(markdown).toContain('Paragraph below.')
  })

  test('insert inside blockquote splits inline and blocks', async ({
    page,
  }) => {
    await setMarkdown(page, '> Quote text\n\nAfter quote.')
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    await editor.locator('blockquote p').first().click()
    await page.keyboard.press('End')
    await waitNextFrame(page)

    await simulateStream(page, [' more\n\nOutside block.'], {
      insertAt: 'cursor',
    })
    await waitForFlush(page, 'Outside block.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    // First line merged into blockquote
    expect(markdown).toContain('more')
    // Block content after blockquote
    expect(markdown).toContain('Outside block.')
    // Original content preserved
    expect(markdown).toContain('After quote.')
  })
})

test.describe('replace-selection', () => {
  test('replaces selected text within a paragraph', async ({ page }) => {
    await setMarkdown(page, 'Hello world, this is a test.')
    await waitNextFrame(page)

    // Select "world" by keyboard: Home → move right 6 → shift-select 5
    const editor = page.locator('.editor')
    await clickLineStart(page, editor.locator('p').first())
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.down('Shift')
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.up('Shift')
    await waitNextFrame(page)

    await simulateStream(page, ['universe'], { insertAt: 'selection' })
    await waitForFlush(page, 'universe')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Hello universe')
    expect(markdown).not.toContain('world')
  })

  test('replaces selection with multi-block content', async ({ page }) => {
    await setMarkdown(page, 'Start.\n\nMiddle paragraph.\n\nEnd.')
    await waitNextFrame(page)

    // Select the whole "Middle paragraph." text with Shift+ArrowRight,
    // once per character. Shift+End would extend to the end of the
    // document on a macOS browser and to the end of the line on Linux
    // and Windows, which makes the test platform-dependent.
    const editor = page.locator('.editor')
    await clickLineStart(page, editor.locator('p').nth(1))
    await page.keyboard.down('Shift')
    for (let i = 0; i < 'Middle paragraph.'.length; i++) {
      await page.keyboard.press('ArrowRight')
    }
    await page.keyboard.up('Shift')
    await waitNextFrame(page)

    await simulateStream(page, ['# New Heading\n\nReplaced content.'], {
      insertAt: 'selection',
    })
    await waitForFlush(page, 'Replaced content.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Start.')
    expect(markdown).toContain('New Heading')
    expect(markdown).toContain('Replaced content.')
    expect(markdown).toContain('End.')
    expect(markdown).not.toContain('Middle paragraph.')
  })

  test('abort replace-selection restores original', async ({ page }) => {
    await setMarkdown(page, 'Keep this text intact.')
    await waitNextFrame(page)

    // Select "this text"
    const editor = page.locator('.editor')
    await clickLineStart(page, editor.locator('p').first())
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.down('Shift')
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.up('Shift')
    await waitNextFrame(page)

    await simulateStream(page, ['REPLACED'], { insertAt: 'selection' })
    await waitForFlush(page, 'REPLACED')

    await page.evaluate(() => window.__abortStreaming__({ keep: false }))
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Keep this text intact.')
    expect(markdown).not.toContain('REPLACED')
  })

  test('empty selection with insertAt selection behaves like cursor', async ({
    page,
  }) => {
    await setMarkdown(page, 'Before. After.')
    await waitNextFrame(page)

    // Place cursor without selecting (collapsed selection)
    const editor = page.locator('.editor')
    await clickLineStart(page, editor.locator('p').first())
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight')
    await waitNextFrame(page)

    await simulateStream(page, [' Inserted.'], { insertAt: 'selection' })
    await waitForFlush(page, 'Inserted.')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Before. Inserted.')
    expect(markdown).toContain('After.')
  })

  test('collapsed selection in empty document snaps like cursor mode', async ({
    page,
  }) => {
    // An empty editor holds one empty paragraph, which block content
    // replaces cleanly, the same as `insertAt: 'cursor'`.
    const editor = page.locator('.editor')
    await editor.locator('p').first().click()
    await waitNextFrame(page)

    await simulateStream(page, ['# Heading'], { insertAt: 'selection' })
    await waitForFlush(page, 'Heading')

    await page.evaluate(() => window.__endStreaming__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown.trim()).toBe('# Heading')
  })
})

test.describe('frontmatter', () => {
  /// A chunk to push, and what the editor shows once a flush applied it.
  interface Chunk {
    token: string
    /// A text that the editor shows, or a check of the editor.
    shows: string | ((editor: Locator) => Promise<void>)
  }

  /// Push each chunk, and wait until the editor shows it, so that a flush
  /// runs between the chunks. No fixed delay.
  async function streamChunks(
    page: Page,
    chunks: Chunk[],
    insertAt?: 'cursor'
  ) {
    await page.evaluate(
      (pos) =>
        window.__startStreaming__(pos != null ? { insertAt: pos } : undefined),
      insertAt
    )
    const editor = page.locator('.editor')
    for (const { token, shows } of chunks) {
      await page.evaluate((t) => window.__pushChunk__(t), token)
      if (typeof shows === 'string') await waitForFlush(page, shows)
      else await shows(editor)
    }
    await page.evaluate(() => window.__endStreaming__())
  }

  test('a stream that starts with a frontmatter replaces the document', async ({
    page,
  }) => {
    await setMarkdown(page, 'Old text.')
    await waitNextFrame(page)

    const chunks: Chunk[] = [
      // The stream replaces the old text.
      {
        token: '---\n',
        shows: (editor) => expect(editor).not.toContainText('Old text.'),
      },
      { token: 'title: a\n', shows: 'title: a' },
      { token: 'tags: [x, y]\n', shows: 'tags: [x, y]' },
      // The closing fence makes the frontmatter. Its table shows the keys.
      {
        token: '---\n\n',
        shows: (editor) =>
          expect(editor.locator('.milkdown-frontmatter')).toHaveCount(1),
      },
      { token: '# Hello\n\n', shows: 'Hello' },
      { token: 'World.', shows: 'World.' },
    ]
    await streamChunks(page, chunks)

    const streamed = chunks.map(({ token }) => token).join('')
    await expect.poll(() => getMarkdown(page)).toBe(`${streamed}\n`)
    expect(await topLevel(page)).toEqual([
      'frontmatter',
      'heading',
      'paragraph',
    ])
    const frontmatter = page.locator('.editor .milkdown-frontmatter')
    await expect(frontmatter).toHaveAttribute('data-view', 'properties')
    await expect(
      frontmatter.locator('.frontmatter-property[data-key]')
    ).toHaveCount(2)
    await expect(page.locator('.editor')).not.toContainText('Old text.')
  })

  test('an insert that starts with fences does not make a frontmatter', async ({
    page,
  }) => {
    await setMarkdown(page, 'Before.\n\nAfter.')
    await waitNextFrame(page)
    const editor = page.locator('.editor')
    // The end of `Before.`.
    await select(page, 1 + 'Before.'.length)
    await waitNextFrame(page)

    await streamChunks(
      page,
      [
        { token: '---\na: 1\n', shows: 'a: 1' },
        { token: '---\n\nMore text.', shows: 'More text.' },
      ],
      'cursor'
    )

    await expect(editor.locator('.milkdown-frontmatter')).toHaveCount(0)
    const markdown = await getMarkdown(page)
    expect(await topLevel(page)).not.toContain('frontmatter')
    for (const text of ['Before.', 'a: 1', 'More text.', 'After.'])
      expect(markdown).toContain(text)
    // The first line goes on in the paragraph of the cursor, as for any
    // insert at the end of a paragraph.
    expect(markdown).toBe('Before.---\n\n## a: 1\n\nMore text.\n\nAfter.\n')
  })

  test('an insert of fences in an empty paragraph does not make a frontmatter', async ({
    page,
  }) => {
    await setMarkdown(page, 'Before.\n\nAfter.')
    await waitNextFrame(page)
    const editor = page.locator('.editor')
    // The end of `Before.`.
    await select(page, 1 + 'Before.'.length)
    await page.keyboard.press('Enter')
    await waitNextFrame(page)

    await streamChunks(
      page,
      [
        { token: '---\na: 1\n', shows: 'a: 1' },
        { token: '---\n\nMore text.', shows: 'More text.' },
      ],
      'cursor'
    )

    await expect(editor.locator('.milkdown-frontmatter')).toHaveCount(0)
    expect(await topLevel(page)).not.toContain('frontmatter')
    // The fences read as a thematic break and a setext heading, as when
    // the text is loaded in the middle of a document.
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Before.\n\n***\n\n## a: 1\n\nMore text.\n\nAfter.\n')
  })

  test('an insert at the start goes after the frontmatter', async ({
    page,
  }) => {
    await setMarkdown(page, '---\na: 1\n---\n\nBody.')
    await waitNextFrame(page)

    await page.evaluate(() => window.__startStreaming__({ insertAt: 0 }))
    await page.evaluate(() => window.__pushChunk__('First.'))
    await waitForFlush(page, 'First.')
    await page.evaluate(() => window.__endStreaming__())

    await expect
      .poll(() => getMarkdown(page))
      .toBe('---\na: 1\n---\n\nFirst.\n\nBody.\n')
  })
})

test.describe('read-only editor', () => {
  test('the streaming plugin still streams into a read-only editor', async ({
    page,
  }) => {
    await setMarkdown(page, 'Original')
    await page.evaluate(() => window.__crepe__.setReadonly(true))
    await simulateStream(page, ['Streamed'], { insertAt: 'cursor' })
    await waitForFlush(page, 'Streamed')
    await page.evaluate(() => window.__endStreaming__({ diffReview: false }))
    expect(await getMarkdown(page)).toContain('Streamed')
  })

  test('the AI flow does not change a read-only editor', async ({ page }) => {
    await setMarkdown(page, 'Original')
    // The page has no provider, so the test gives one. The slice and the
    // command are found by their names.
    await page.evaluate(() => {
      const { ctx } = window.__crepe__.editor
      const config = ctx.get<Record<string, unknown>, string>(
        'aiProviderConfig'
      )
      ctx.set('aiProviderConfig', {
        ...config,
        diffReviewOnEnd: false,
        provider: async function* () {
          yield 'Generated'
        },
      })
    })
    const runAI = () =>
      page.evaluate(() =>
        window.__crepe__.editor.action((ctx) =>
          ctx
            .get<{ call: (key: string, payload: unknown) => boolean }, string>(
              'commands'
            )
            .call('RunAI', { instruction: 'Write' })
        )
      )

    await page.evaluate(() => window.__crepe__.setReadonly(true))
    expect(await runAI()).toBe(false)
    await page.waitForTimeout(100)
    expect(await getMarkdown(page)).toBe('Original\n')

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    expect(await runAI()).toBe(true)
    await waitForFlush(page, 'Generated')
  })
})
