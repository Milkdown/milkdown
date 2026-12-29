import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, setMarkdown, waitNextFrame } from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-diff/')
})

async function applyDiff(page: Page, original: string, modified: string) {
  await setMarkdown(page, original)
  await waitNextFrame(page)
  await page.evaluate((md: string) => window.__applyDiff__(md), modified)
  await waitNextFrame(page)
}

test.describe('diff commands', () => {
  const original = `# Hello World\n\nFirst paragraph.`
  const modified = `# Hello Milkdown\n\nUpdated paragraph.`

  test('accept all applies the new document', async ({ page }) => {
    await applyDiff(page, original, modified)

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Hello Milkdown')
    expect(markdown).not.toContain('Hello World')
  })

  test('clear diff keeps the original document', async ({ page }) => {
    await applyDiff(page, original, modified)

    await page.evaluate(() => window.__clearDiff__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Hello World')
    expect(markdown).not.toContain('Hello Milkdown')
  })

  test('clear diff removes all decorations', async ({ page }) => {
    await applyDiff(page, original, modified)

    const editor = page.locator('.editor')
    await expect(editor.locator('.milkdown-diff-added').first()).toBeVisible()

    await page.evaluate(() => window.__clearDiff__())
    await waitNextFrame(page)

    await expect(editor.locator('.milkdown-diff-added')).toHaveCount(0)
    await expect(editor.locator('.milkdown-diff-controls')).toHaveCount(0)
  })

  test('accept chunk reduces pending changes', async ({ page }) => {
    await applyDiff(page, original, modified)

    const editor = page.locator('.editor')
    const before = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()

    await page.evaluate(() => window.__acceptChunk__(0))
    await waitNextFrame(page)

    const after = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()
    expect(after).toBeLessThan(before)
  })

  test('reject chunk reduces pending changes', async ({ page }) => {
    await applyDiff(page, original, modified)

    const editor = page.locator('.editor')
    const before = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()

    await page.evaluate(() => window.__rejectChunk__(0))
    await waitNextFrame(page)

    const after = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()
    expect(after).toBeLessThan(before)
  })

  test('lock on review prevents document editing', async ({ page }) => {
    await applyDiff(page, original, modified)

    const editor = page.locator('.editor')
    await editor.click()
    await page.keyboard.type('SHOULD NOT APPEAR')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).not.toContain('SHOULD NOT APPEAR')
  })
})

test.describe('a read-only editor', () => {
  test('the Accept button of a change does nothing until the editor is editable', async ({
    page,
  }) => {
    await applyDiff(page, 'Hello world.', 'Hello milkdown.')
    await page.evaluate(() => window.__crepe__.setReadonly(true))

    const accept = page.locator('.editor .milkdown-diff-accept').first()
    await expect(accept).toBeDisabled()
    await expect(
      page.locator('.editor .milkdown-diff-reject').first()
    ).toBeEnabled()
    // `force` clicks the button also when it is disabled.
    await accept.click({ force: true })
    await waitNextFrame(page)
    expect(await getMarkdown(page)).toBe('Hello world.\n')

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    await expect(accept).toBeEnabled()
    await accept.click()
    await expect.poll(() => getMarkdown(page)).toBe('Hello milkdown.\n')
  })
})

test.describe('inline diff', () => {
  test('text change within a paragraph shows inline decorations', async ({
    page,
  }) => {
    await applyDiff(
      page,
      'Hello world, this is a test.',
      'Hello milkdown, this is a test.'
    )

    const editor = page.locator('.editor')
    const removed = editor.locator('.milkdown-diff-removed')
    const added = editor.locator('.milkdown-diff-added')
    await expect(removed.first()).toBeVisible()
    await expect(added.first()).toBeVisible()
  })

  test('format change with text difference shows diff', async ({ page }) => {
    await applyDiff(
      page,
      'This is **bold** and normal text.',
      'This is **bold** and *italic* text.'
    )

    const editor = page.locator('.editor')
    const added = editor.locator('.milkdown-diff-added')
    await expect(added.first()).toBeVisible()

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('*italic*')
  })

  test('accept inline diff updates the text', async ({ page }) => {
    await applyDiff(page, 'Hello world.', 'Hello milkdown.')

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('milkdown')
    expect(markdown).not.toContain('world')
  })
})

test.describe('block diff', () => {
  test('new paragraph shows as block insertion', async ({ page }) => {
    await applyDiff(
      page,
      '# Heading\n\nFirst paragraph.',
      '# Heading\n\nFirst paragraph.\n\nSecond paragraph.'
    )

    const editor = page.locator('.editor')
    const addedBlock = editor.locator('.milkdown-diff-added-block')
    await expect(addedBlock.first()).toBeVisible()
  })

  test('deleted heading is marked as removed', async ({ page }) => {
    await applyDiff(
      page,
      '# First\n\n## Second\n\nParagraph.',
      '# First\n\nParagraph.'
    )

    // Deleting a whole heading is a block-level removal.
    const editor = page.locator('.editor')
    const removed = editor.locator(
      '.milkdown-diff-removed, .milkdown-diff-removed-block'
    )
    await expect(removed.first()).toBeVisible()
  })

  test('new list item shows as block insertion', async ({ page }) => {
    await applyDiff(page, '- Item 1\n- Item 2', '- Item 1\n- Item 2\n- Item 3')

    const editor = page.locator('.editor')
    const addedBlock = editor.locator('.milkdown-diff-added-block')
    await expect(addedBlock.first()).toBeVisible()

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Item 3')
  })

  test('inline code in a block insertion stays inline', async ({ page }) => {
    await applyDiff(
      page,
      '- Item 1',
      '- Item 1\n- Call `getMarkdown` to read the content.\n\n```js\nconst a = 1\n```'
    )

    const addedBlock = page.locator('.editor .milkdown-diff-added-block')
    const inlineCode = addedBlock.locator('li code')
    await expect(inlineCode).toHaveText('getMarkdown')
    await expect(inlineCode).not.toHaveCSS('display', 'block')

    // The inline code is on the same line as the text before it.
    const offset = await inlineCode.evaluate((code) => {
      const range = document.createRange()
      range.selectNodeContents(code.previousSibling!)
      const text = range.getBoundingClientRect()
      const box = code.getBoundingClientRect()
      return Math.abs(text.top + text.height / 2 - (box.top + box.height / 2))
    })
    expect(offset).toBeLessThan(4)

    // A code block keeps its block style.
    const pre = addedBlock.locator('pre')
    await expect(pre).toHaveCSS('display', 'block')
    await expect(pre).toHaveCSS('white-space', 'pre')

    // The code in a code block is a block and keeps the font size of `pre`.
    const preCode = pre.locator('code')
    await expect(preCode).toHaveCSS('display', 'block')
    const preFontSize = await pre.evaluate(
      (element) => getComputedStyle(element).fontSize
    )
    await expect(preCode).toHaveCSS('font-size', preFontSize)
  })

  test('cross-boundary change splits into inline and block segments', async ({
    page,
  }) => {
    // Edit at the end of a paragraph AND add a following paragraph in one diff.
    // Expect both an inline change (' extra') and a block-level added widget
    // containing the new paragraph.
    await applyDiff(
      page,
      '# Heading\n\nFirst paragraph.',
      '# Heading\n\nFirst paragraph. extra\n\nSecond paragraph.'
    )

    const editor = page.locator('.editor')
    const addedInline = editor.locator(
      '.milkdown-diff-added:not(.milkdown-diff-added-block)'
    )
    const addedBlock = editor.locator('.milkdown-diff-added-block')

    await expect(addedInline.first()).toBeVisible()
    await expect(addedBlock.first()).toBeVisible()

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('First paragraph. extra')
    expect(markdown).toContain('Second paragraph.')
  })

  test('within-block edit in list item renders as inline', async ({ page }) => {
    // A text edit inside a list item paragraph. The old-doc slice holds
    // a sub-block node, the list_item, while the edit itself is inline.
    // It renders with an inline decoration, not a block-level widget.
    await applyDiff(page, '- Item one\n- Item two', '- Item ONE\n- Item two')

    const editor = page.locator('.editor')
    const addedInline = editor.locator(
      '.milkdown-diff-added:not(.milkdown-diff-added-block)'
    )
    const removedInline = editor.locator(
      '.milkdown-diff-removed:not(.milkdown-diff-removed-block)'
    )

    await expect(addedInline.first()).toBeVisible()
    await expect(removedInline.first()).toBeVisible()

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Item ONE')
    expect(markdown).toContain('Item two')
  })

  test('within-block edit in blockquote renders as inline', async ({
    page,
  }) => {
    await applyDiff(page, '> Quote text\n\nAfter.', '> Quote CHANGED\n\nAfter.')

    const editor = page.locator('.editor')
    const addedInline = editor.locator(
      '.milkdown-diff-added:not(.milkdown-diff-added-block)'
    )

    await expect(addedInline.first()).toBeVisible()

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Quote CHANGED')
    expect(markdown).toContain('After.')
  })
})

test.describe('image diff', () => {
  test('image src change shows new image widget and marks old as removed', async ({
    page,
  }) => {
    await applyDiff(page, '![]()', '![1.0](https://example.com/new.png)')

    const editor = page.locator('.editor')
    // Old image-block should have removed-block decoration
    const removedBlock = editor.locator('.milkdown-diff-removed-block')
    await expect(removedBlock.first()).toBeVisible()

    // New image should appear in the added widget
    const addedBlock = editor.locator('.milkdown-diff-added-block')
    await expect(addedBlock.first()).toBeVisible()
  })

  test('accept image diff updates the document', async ({ page }) => {
    await applyDiff(page, '![]()', '![1.0](https://example.com/new.png)')

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('example.com/new.png')
  })
})

test.describe('table diff', () => {
  test('table with new column shows as block replacement', async ({ page }) => {
    await applyDiff(
      page,
      '| A | B |\n| - | - |\n| 1 | 2 |',
      '| A | B | C |\n| - | - | - |\n| 1 | 2 | 3 |'
    )

    const editor = page.locator('.editor')
    // Old table should be marked as removed block
    const removedBlock = editor.locator('.milkdown-diff-removed-block')
    await expect(removedBlock.first()).toBeVisible()

    // New table should appear in the added widget
    const addedBlock = editor.locator('.milkdown-diff-added-block')
    await expect(addedBlock.first()).toBeVisible()
  })

  test('table with new row shows as block replacement', async ({ page }) => {
    await applyDiff(
      page,
      '| A | B |\n| - | - |\n| 1 | 2 |',
      '| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |'
    )

    const editor = page.locator('.editor')
    const addedBlock = editor.locator('.milkdown-diff-added-block')
    await expect(addedBlock.first()).toBeVisible()
  })

  test('accept table diff updates to new table', async ({ page }) => {
    await applyDiff(
      page,
      '| A | B |\n| - | - |\n| 1 | 2 |',
      '| A | B | C |\n| - | - | - |\n| 1 | 2 | 3 |'
    )

    await page.evaluate(() => window.__acceptAll__())
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('C')
    expect(markdown).toContain('3')
  })
})

test.describe('regression: sequential operations', () => {
  test('editor unlocks after accepting all changes one by one', async ({
    page,
  }) => {
    await applyDiff(page, '# Hello\n\nFirst.', '# World\n\nSecond.')

    const editor = page.locator('.editor')

    // Accept changes one by one until none remain
    let controls = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()
    while (controls > 0) {
      await page.evaluate(() => window.__acceptChunk__(0))
      await waitNextFrame(page)
      controls = await editor
        .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
        .count()
    }

    // The editor is unlocked, so typing works.
    await editor.click()
    await page.keyboard.type('UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('UNLOCKED')
  })

  test('editor unlocks after rejecting all changes one by one', async ({
    page,
  }) => {
    await applyDiff(page, '# Hello\n\nFirst.', '# World\n\nSecond.')

    const editor = page.locator('.editor')

    // Reject changes one by one until none remain
    let controls = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()
    while (controls > 0) {
      await page.evaluate(() => window.__rejectChunk__(0))
      await waitNextFrame(page)
      controls = await editor
        .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
        .count()
    }

    // Editor should be unlocked
    await editor.click()
    await page.keyboard.type('UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('UNLOCKED')
  })

  test('sequential reject works for all changes (no index drift)', async ({
    page,
  }) => {
    await applyDiff(
      page,
      '- Item 1\n- Item 2\n- Item 3',
      '- Item A\n- Item B\n- Item C\n- Item D'
    )

    const editor = page.locator('.editor')
    const initialControls = await editor
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
      .count()
    expect(initialControls).toBeGreaterThan(0)

    // Reject the changes one by one. Each rejection succeeds.
    for (let i = 0; i < initialControls; i++) {
      const before = await editor
        .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
        .count()
      if (before === 0) break

      await page.evaluate(() => window.__rejectChunk__(0))
      await waitNextFrame(page)

      const after = await editor
        .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
        .count()
      expect(after).toBeLessThan(before)
    }

    // All should be resolved
    await expect(
      editor.locator('.milkdown-diff-controls, .milkdown-diff-controls-block')
    ).toHaveCount(0)

    // Original content preserved
    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Item 1')
    expect(markdown).not.toContain('Item A')
  })
})

test.describe('regression: trailing empty paragraph', () => {
  // Click the first accept button until no change is left. Stop after a
  // few clicks, so a review that never ends fails the test.
  async function acceptByButtons(page: Page) {
    const editor = page.locator('.editor')
    const accept = editor.locator('.milkdown-diff-accept')
    for (let i = 0; i < 5 && (await accept.count()) > 0; i++) {
      await accept.first().click()
      await waitNextFrame(page)
    }
    await expect(accept).toHaveCount(0)
  }

  test('accept adds a paragraph after a trailing empty line once', async ({
    page,
  }) => {
    await applyDiff(
      page,
      'Intro.\n\n<br />\n\nBody.\n\n<br />\n',
      'Intro.\n\n<br />\n\nBody.\n\n<br />\n\nNew paragraph.\n'
    )

    await acceptByButtons(page)

    const markdown = await getMarkdown(page)
    expect(markdown.match(/New paragraph\./g)).toHaveLength(1)
    expect(markdown).toContain('Body.\n\n<br />\n\nNew paragraph.')
  })

  test('editor unlocks after accepting content that replaces a placeholder', async ({
    page,
  }) => {
    await applyDiff(page, 'Text.\n\n<br />\n', 'Text.\n\n## Heading\n')

    await acceptByButtons(page)

    const editor = page.locator('.editor')
    await editor.locator('h2').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('## Heading UNLOCKED')
  })

  test('does not start a review that only removes the placeholder', async ({
    page,
  }) => {
    await applyDiff(page, 'Text.\n\n<br />\n', 'Text.\n')

    const editor = page.locator('.editor')
    await expect(editor.locator('.milkdown-diff-accept')).toHaveCount(0)

    // No review is active, so typing works.
    await editor.locator('p').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' UNLOCKED')
    await waitNextFrame(page)

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('Text. UNLOCKED')
  })
})

test.describe('regression: a review started again with a new document', () => {
  test('shows and accepts the new text of a change at the same place', async ({
    page,
  }) => {
    await applyDiff(page, '# Title', '# Title\n\nDraft line.')
    // A new version of the same change while the review is open, as when
    // an AI rewrites a draft it already proposed.
    await page.evaluate(
      (md: string) => window.__applyDiff__(md),
      '# Title\n\nThe full section, longer than the draft line.'
    )
    await waitNextFrame(page)

    const editor = page.locator('.editor')
    const added = editor.locator('.milkdown-diff-added')
    await expect(added).toContainText('The full section')
    await expect(added).not.toContainText('Draft line')

    await editor.locator('.milkdown-diff-accept').first().click()
    await waitNextFrame(page)

    await expect(editor.locator('.milkdown-diff-accept')).toHaveCount(0)
    const markdown = await getMarkdown(page)
    expect(markdown).toContain('The full section, longer than the draft line.')
    expect(markdown).not.toContain('Draft line')
  })
})

test.describe('regression: accept with the mouse in a long document', () => {
  test('each click on Accept applies its change', async ({ page }) => {
    const rest = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}.`)
    const modified = [
      '# Title',
      'Intro.',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      'After the table.',
      ...rest,
    ].join('\n\n')
    await applyDiff(page, '', modified)

    // Click the first Accept button until no change is left. A click that
    // applies nothing fails the test.
    const accept = page.locator('.editor .milkdown-diff-accept')
    for (let count = await accept.count(); count > 0; count--) {
      await accept.first().scrollIntoViewIfNeeded()
      const box = (await accept.first().boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await waitNextFrame(page)
      await expect(accept).toHaveCount(count - 1)
    }

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('| 1 | 2 |')
    expect(markdown).toContain('Paragraph 60.')
  })
})

test.describe('regression: reject a change that only deletes content', () => {
  const controls = (page: Page) => page.locator('.milkdown-diff-controls')

  test('a word', async ({ page }) => {
    await applyDiff(page, 'one two three', 'one three')
    await page.locator('.milkdown-diff-reject').click()

    await expect(controls(page)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe('one two three\n')
  })

  test('one of two paragraphs in a row', async ({ page }) => {
    await applyDiff(
      page,
      'First.\n\nSecond.\n\nThird.\n\nEnd.',
      'First.\n\nEnd.'
    )
    await expect(controls(page)).toHaveCount(2)
    await page.locator('.milkdown-diff-reject').first().click()
    await expect(controls(page)).toHaveCount(1)
    await page.locator('.milkdown-diff-accept').click()

    await expect(controls(page)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe('First.\n\nSecond.\n\nEnd.\n')
  })

  test('then accept a change before it', async ({ page }) => {
    await applyDiff(
      page,
      'Start.\n\none two three',
      'A much longer start.\n\none three'
    )
    await expect(controls(page)).toHaveCount(2)
    await page.locator('.milkdown-diff-reject').last().click()
    await page.locator('.milkdown-diff-accept').click()

    await expect(controls(page)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe(
      'A much longer start.\n\none two three\n'
    )
  })

  test('then accept all', async ({ page }) => {
    await applyDiff(
      page,
      'Start.\n\none two three',
      'A much longer start.\n\none three'
    )
    await page.locator('.milkdown-diff-reject').last().click()
    await page.evaluate(() => window.__acceptAll__())

    await expect(controls(page)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe(
      'A much longer start.\n\none two three\n'
    )
  })
})

test.describe('frontmatter', () => {
  const controls = (page: Page) =>
    page
      .locator('.editor')
      .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')

  /// The review is over: no change is left, and the editor is not locked.
  async function expectReviewEnded(page: Page) {
    await expect(controls(page)).toHaveCount(0)
    await expect
      .poll(() => page.evaluate(() => window.__view__.editable))
      .toBe(true)
  }

  const original = 'Body text.\n\nSecond.'
  const target = '---\ntitle: a\n---\n\nBody text.\n\nSecond changed.'

  test('accept only the chunk that adds the frontmatter', async ({ page }) => {
    await applyDiff(page, 'Body text.', '---\ntitle: a\n---\n\nBody text.')
    await expect(controls(page)).toHaveCount(1)

    expect(await page.evaluate(() => window.__acceptChunk__(0))).toBe(true)

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('---\ntitle: a\n---\n\nBody text.\n')
    await expect(page.locator('.editor .milkdown-frontmatter')).toHaveCount(1)
  })

  /// The button of a chunk on screen. `index` counts the chunks, not the
  /// pending changes.
  const button = (page: Page, action: 'accept' | 'reject', index: number) =>
    controls(page).nth(index).locator(`.milkdown-diff-${action}`)

  test('accept the frontmatter chunk, and reject the other one', async ({
    page,
  }) => {
    await applyDiff(page, original, target)
    const count = await controls(page).count()
    expect(count).toBeGreaterThanOrEqual(2)

    await button(page, 'accept', 0).click()
    await expect(controls(page)).toHaveCount(count - 1)
    expect(await getMarkdown(page)).toMatch(/^---\ntitle: a\n---\n\n/)

    for (let left = count - 1; left > 0; left--) {
      await button(page, 'reject', 0).click()
      await expect(controls(page)).toHaveCount(left - 1)
    }
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(
      '---\ntitle: a\n---\n\nBody text.\n\nSecond.\n'
    )
  })

  test('reject one change, then accept all', async ({ page }) => {
    await applyDiff(page, original, target)
    const count = await controls(page).count()
    // The last chunk is the one of the body.
    await button(page, 'reject', count - 1).click()
    await expect(controls(page)).toHaveCount(count - 1)

    expect(await page.evaluate(() => window.__acceptAll__())).toBe(true)
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(
      '---\ntitle: a\n---\n\nBody text.\n\nSecond.\n'
    )
  })

  // The frontmatter goes in where a block is deleted. The deletion and the
  // insert touch, so they are one unit: the accept of the first chunk
  // applies both, and the frontmatter keeps its fences.
  const touching: [name: string, before: string, after: string][] = [
    [
      'a paragraph',
      'Old.\n\nBody text.',
      '---\ntitle: a\n---\n\nNew.\n\nBody text.',
    ],
    ['a thematic break', '***', '---\ntitle: b\n---\n\n# Title'],
  ]
  for (const [name, before, after] of touching)
    test(`accept a frontmatter that takes the place of ${name}`, async ({
      page,
    }) => {
      await applyDiff(page, before, after)
      await expect(controls(page)).not.toHaveCount(0)

      const count = await controls(page).count()
      await button(page, 'accept', 0).click()
      await expect(controls(page)).not.toHaveCount(count)
      await expect(page.locator('.editor .milkdown-frontmatter')).toHaveCount(1)
      // It gives `false` when the first accept left no change.
      await page.evaluate(() => window.__acceptAll__())

      await expectReviewEnded(page)
      expect(await getMarkdown(page)).toBe(`${after}\n`)
      await expect(page.locator('.editor .milkdown-frontmatter')).toHaveCount(1)
    })

  test('accept a change of a value of the frontmatter', async ({ page }) => {
    const before = '---\ntitle: a\ncount: 1\n---\n\nBody text.'
    const after = '---\ntitle: b\ncount: 1\n---\n\nBody text.'
    await applyDiff(page, before, after)
    await expect(controls(page)).not.toHaveCount(0)

    expect(await page.evaluate(() => window.__acceptChunk__(0))).toBe(true)
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(`${after}\n`)
  })

  test('accept all for a change of a value of the frontmatter', async ({
    page,
  }) => {
    const before = '---\ntitle: a\ncount: 1\n---\n\nBody text.'
    const after = '---\ntitle: b\ncount: 2\n---\n\nBody text.'
    await applyDiff(page, before, after)

    expect(await page.evaluate(() => window.__acceptAll__())).toBe(true)
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(`${after}\n`)
  })
})

test('a change does not stop in the middle of a word', async ({ page }) => {
  await applyDiff(
    page,
    'The cost of copying the data exceeds the gain.',
    'Copying the data costs more than the gain.'
  )

  await expect(page.locator('.milkdown-diff-removed')).toHaveText([
    'The cost of copying',
    'exceeds',
  ])
  await expect(page.locator('.milkdown-diff-added')).toHaveText([
    'Copying',
    'costs more than',
  ])
})
