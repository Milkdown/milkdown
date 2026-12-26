import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import {
  getMarkdown,
  paste,
  pressLineEnd,
  setMarkdown,
  waitNextFrame,
} from '../misc'

test.beforeEach(async ({ page }) => {
  await page.goto('/crepe-agent/')
})

const original = 'Alpha\n\nBeta\n\nGamma'

/// Set the document, then start an agent session.
async function startSession(
  page: Page,
  mode: 'review' | 'direct',
  markdown = original
) {
  await setMarkdown(page, markdown)
  await waitNextFrame(page)
  await page.evaluate((mode) => window.__createAgentSession__(mode), mode)
}

/// Run one tool call. `text` is the text that the model reads.
async function call(page: Page, name: string, input: unknown = {}) {
  return page.evaluate(([name, input]) => window.__agentCall__(name, input), [
    name,
    input,
  ] as const)
}

/// The ref of the first block that has `needle`, as a model finds it: from
/// the result of `read_document`.
async function refOf(page: Page, needle: string) {
  return page.evaluate(async (needle) => {
    const { text } = await window.__agentCall__('read_document')
    return window.__agentRefs__.findRef(text, needle)
  }, needle)
}

/// Replace `from` with `to` in the block that has `from`.
async function edit(page: Page, from: string, to: string) {
  const block = await refOf(page, from)
  const result = await call(page, 'edit_block', {
    block,
    old_text: from,
    new_text: to,
  })
  expect(result.text).toBe(`Edited block ${block}.`)
}

/// Click a paragraph of the editor and type `text` at the end of its line.
async function typeAtEnd(page: Page, paragraph: string, text: string) {
  await page.locator('.editor p', { hasText: paragraph }).click()
  await pressLineEnd(page)
  await page.keyboard.type(text)
}

const indicator = (page: Page) => page.locator('.milkdown-ai-agent-pending')
const indicatorButton = (page: Page, action: 'review' | 'discard') =>
  indicator(page).locator(`[data-action="${action}"]`)
const diffActions = (page: Page) => page.locator('.milkdown-ai-diff-actions')
const controls = (page: Page) =>
  page
    .locator('.editor')
    .locator('.milkdown-diff-controls, .milkdown-diff-controls-block')

/// The editor shows the review of the session.
async function expectAgentReview(page: Page) {
  await expect(diffActions(page)).toHaveAttribute('data-show', 'true')
  await expect(diffActions(page)).toHaveAttribute('data-owner', 'agent')
  await expect(indicator(page)).toHaveAttribute('data-show', 'false')
}

/// The review is over: no change is left, and the editor is not locked.
async function expectReviewEnded(page: Page) {
  await expect(controls(page)).toHaveCount(0)
  await expect(diffActions(page)).toHaveAttribute('data-show', 'false')
  await expect
    .poll(() => page.evaluate(() => window.__view__.editable))
    .toBe(true)
}

/// The texts of `formatReviewResult` of the ended reviews.
const reviews = (page: Page) => page.evaluate(() => window.__agentReviews__)

/// Edit Alpha in the review mode, and start the review with Review.
async function startReview(page: Page) {
  await startSession(page, 'review')
  await edit(page, 'Alpha', 'One')
  await indicatorButton(page, 'review').click()
  await expectAgentReview(page)
}

const acceptAllButton = (page: Page) =>
  diffActions(page).locator('.milkdown-ai-diff-actions-btn-accept')

test.describe('review mode', () => {
  /// Edit Alpha and insert Delta after Gamma.
  async function twoChanges(page: Page) {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    const gamma = await refOf(page, 'Gamma')
    const result = await call(page, 'insert_blocks', {
      after: gamma,
      markdown: 'Delta',
    })
    expect(result.text).toMatch(/^Inserted 1 block after block b\d+: b\d+\.$/)
  }

  test('a tool call does not change the document, and the indicator shows the count', async ({
    page,
  }) => {
    await twoChanges(page)

    await expect(indicator(page)).toHaveAttribute('data-show', 'true')
    await expect(indicator(page)).toHaveAttribute('data-count', '2')
    await expect(
      indicator(page).locator('.milkdown-ai-agent-pending-text')
    ).toHaveText('2 pending changes')
    await expect(page.locator('.editor')).not.toContainText('One')
    await expect(page.locator('.editor')).not.toContainText('Delta')
    expect(await getMarkdown(page)).toBe(`${original}\n`)

    // The agent reads its own changes.
    const read = await call(page, 'read_document')
    expect(read.text).toContain('One')
    expect(read.text).toContain('Delta')
  })

  test('Review starts the review, and Accept all applies the changes', async ({
    page,
  }) => {
    await twoChanges(page)
    await indicatorButton(page, 'review').click()

    await expectAgentReview(page)
    // The app owns the agent loop, so the panel has no Retry.
    await expect(
      diffActions(page).locator('.milkdown-ai-diff-actions-btn-retry')
    ).toBeHidden()
    await expect(
      page.locator('.editor .milkdown-diff-added').first()
    ).toBeVisible()
    // A tool call during the review gets `editor_locked`.
    expect((await call(page, 'get_outline')).text).toMatch(/^editor_locked/)

    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-accept')
      .click()

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n\nDelta\n')
    await expect.poll(() => reviews(page)).toHaveLength(1)
    expect((await reviews(page))[0]).toContain('accepted 2 of 2')
    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
  })

  test('Reject all keeps the document', async ({ page }) => {
    await twoChanges(page)
    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)

    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-reject')
      .click()

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(`${original}\n`)
    await expect.poll(() => reviews(page)).toHaveLength(1)
    expect((await reviews(page))[0]).toContain('accepted 0 of 2')
  })

  test('accept one chunk and reject the other', async ({ page }) => {
    await twoChanges(page)
    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)

    await expect(controls(page)).toHaveCount(2)
    await controls(page).first().locator('.milkdown-diff-accept').click()
    await expect(controls(page)).toHaveCount(1)
    await controls(page).first().locator('.milkdown-diff-reject').click()

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
    await expect.poll(() => reviews(page)).toHaveLength(1)
    const review = (await reviews(page))[0]
    expect(review).toContain('accepted 1 of 2')
    expect(review).toContain('- Rejected: your insert')
  })

  test('Discard drops the pending changes', async ({ page }) => {
    await twoChanges(page)
    await indicatorButton(page, 'discard').click()

    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
    expect(await page.evaluate(() => window.__agentSession__!.pending)).toEqual(
      []
    )
    expect(await getMarkdown(page)).toBe(`${original}\n`)
    // The next result tells the agent.
    expect((await call(page, 'get_outline')).text).toMatch(
      /^All of your earlier changes were discarded/
    )
  })
})

test.describe('the session', () => {
  test('Mod-Enter accepts an agent review', async ({ page }) => {
    await startReview(page)
    await page.locator('.editor').focus()
    await page.keyboard.press('ControlOrMeta+Enter')

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
    await expect.poll(() => reviews(page)).toHaveLength(1)
  })

  test('dispose hides the indicator', async ({ page }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await expect(indicator(page)).toHaveAttribute('data-show', 'true')

    await page.evaluate(() => window.__agentSession__!.dispose())

    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
    expect((await call(page, 'get_outline')).text).toMatch(
      /^session_closed error:/
    )
    expect(await getMarkdown(page)).toBe(`${original}\n`)
  })

  test('dispose during a review keeps the panel working', async ({ page }) => {
    await startReview(page)
    await page.evaluate(() => window.__agentSession__!.dispose())

    await expect(diffActions(page)).toHaveAttribute('data-show', 'true')
    await expect(diffActions(page)).toHaveAttribute('data-owner', 'agent')
    await acceptAllButton(page).click()

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
    // A disposed session sends no review event.
    expect(await reviews(page)).toEqual([])
  })

  test('a second session shows its own count', async ({ page }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')
    await page.evaluate(() => window.__agentSession__!.dispose())
    await expect(indicator(page)).toHaveAttribute('data-show', 'false')

    await page.evaluate(() => window.__createAgentSession__('review'))
    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
    // Two blocks apart, so that the changes stay two pending changes.
    await edit(page, 'Alpha', 'First')
    await edit(page, 'Gamma', 'Three')

    await expect(indicator(page)).toHaveAttribute('data-show', 'true')
    await expect(indicator(page)).toHaveAttribute('data-count', '2')
    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await acceptAllButton(page).click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('First\n\nBeta\n\nThree\n')
  })
})

test.describe('the user edits while changes are pending', () => {
  const pasted = 'P1\n\nP2\n\nP3\n\nP4'

  test('a paste of paragraphs in another block keeps the pending change', async ({
    page,
  }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await typeAtEnd(page, 'Gamma', '')
    await paste(page, { 'text/plain': pasted })

    await expect(page.locator('.editor')).toContainText('P4')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')
    const before = await getMarkdown(page)
    expect(before).toContain('P4')

    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await acceptAllButton(page).click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe(before.replace('Alpha', 'One'))
  })

  test('a paste into a block with a pending change drops that change', async ({
    page,
  }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await edit(page, 'Gamma', 'Three')
    await expect(indicator(page)).toHaveAttribute('data-count', '2')

    await typeAtEnd(page, 'Alpha', '')
    await paste(page, { 'text/plain': pasted })

    await expect(page.locator('.editor')).toContainText('P4')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')
    expect((await call(page, 'get_outline')).text).toMatch(
      /^Your change of block b\d+ was dropped/
    )
  })

  test('a script gets stale after a change of the user, and calls again', async ({
    page,
  }) => {
    await startSession(page, 'review')
    const calls = await page.evaluate(() => {
      const { findRef, resultBlocks } = window.__agentRefs__
      const beta = ({ last }: { last: (tool?: string) => string }) =>
        resultBlocks(last()).find((block) => block.text.startsWith('Beta'))!
      return window.__runAgentScript__([
        { tool: 'read_document' },
        {
          host: 'The user types at the end of Beta.',
          run: () => {
            const view = window.__view__
            // The end of the content of the second top-level block.
            const second = view.state.doc.child(0).nodeSize
            const end = second + view.state.doc.child(1).nodeSize - 1
            view.dispatch(view.state.tr.insertText(' typed', end))
          },
        },
        {
          tool: 'replace_blocks',
          input: ({ last }) => ({
            from: findRef(last('read_document'), 'Beta'),
            markdown: 'Two',
          }),
        },
        {
          // The stale error has the current markdown. Keep the text of
          // the user.
          tool: 'replace_blocks',
          input: (context) => ({
            from: beta(context).ref,
            markdown: beta(context).text.replace('Beta', 'Two'),
          }),
        },
      ])
    })

    expect(calls.map((c) => c.ok)).toEqual([true, false, true])
    expect(calls[1]!.text).toMatch(/^stale error: replace_blocks did not run/)
    expect(calls[1]!.text).toContain('Beta typed')
    expect(calls[2]!.input).toMatchObject({ markdown: 'Two typed' })
    await expect(indicator(page)).toHaveAttribute('data-count', '1')

    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-accept')
      .click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('Alpha\n\nTwo typed\n\nGamma\n')
  })

  test('a change in another block keeps both changes', async ({ page }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')

    await typeAtEnd(page, 'Gamma', ' typed')
    await expect(page.locator('.editor')).toContainText('Gamma typed')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')

    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-accept')
      .click()

    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma typed\n')
  })

  test('a change in a block with a pending change drops that change', async ({
    page,
  }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await edit(page, 'Gamma', 'Three')
    await expect(indicator(page)).toHaveAttribute('data-count', '2')

    await typeAtEnd(page, 'Alpha', ' typed')

    await expect(indicator(page)).toHaveAttribute('data-count', '1')
    const outline = await call(page, 'get_outline')
    expect(outline.text).toMatch(
      /^Your change of block b\d+ was dropped, because someone else changed block b\d+\./
    )
    expect(outline.text).toContain('Alpha typed')
    expect(outline.text).toContain('Three')

    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-accept')
      .click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('Alpha typed\n\nBeta\n\nThree\n')
  })
})

test.describe('direct mode', () => {
  test('a write shows at once', async ({ page }) => {
    await startSession(page, 'direct')
    await edit(page, 'Alpha', 'One')

    await expect(page.locator('.editor p').first()).toHaveText('One')
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
  })

  test('undo undoes one write at a time', async ({ page }) => {
    await startSession(page, 'direct')
    // Each change touches the place of the change before it, and comes
    // less than 500 ms after it. Without the history adapter, the history
    // puts them in one undo step.
    await typeAtEnd(page, 'Alpha', 'x')
    await edit(page, 'Alphax', 'Alphax agent')
    await edit(page, 'Alphax agent', 'Alphax agent two')
    await pressLineEnd(page)
    await page.keyboard.type('y')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Alphax agent twoy\n\nBeta\n\nGamma\n')

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Alphax agent two\n\nBeta\n\nGamma\n')
    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(() => getMarkdown(page))
      .toBe('Alphax agent\n\nBeta\n\nGamma\n')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => getMarkdown(page)).toBe('Alphax\n\nBeta\n\nGamma\n')
  })

  test('the cursor of the user stays when the agent edits another block', async ({
    page,
  }) => {
    await startSession(page, 'direct')
    await typeAtEnd(page, 'Gamma', ' a')
    await edit(page, 'Alpha', 'A longer first paragraph')
    await page.keyboard.type('b')

    await expect
      .poll(() => getMarkdown(page))
      .toBe('A longer first paragraph\n\nBeta\n\nGamma ab\n')
  })

  test('the user types in one block while the agent edits another', async ({
    page,
  }) => {
    await startSession(page, 'direct')
    await typeAtEnd(page, 'Beta', ' 1')
    await edit(page, 'Alpha', 'One')
    await page.keyboard.type(' 2')
    await edit(page, 'Gamma', 'Three')
    await page.keyboard.type(' 3')

    await expect
      .poll(() => getMarkdown(page))
      .toBe('One\n\nBeta 1 2 3\n\nThree\n')
  })
})

test.describe('get_selection', () => {
  test('gives a selection of the mouse', async ({ page }) => {
    await startSession(page, 'review', 'Alpha\n\nBeta gamma\n\nDelta')
    await page.locator('.editor p', { hasText: 'Beta' }).dblclick()
    await waitNextFrame(page)

    const ref = await refOf(page, 'Beta')
    const { text } = await call(page, 'get_selection')
    expect(text).toContain(`The selection is inside block ${ref}.`)
    expect(text.trim().split('\n').at(-1)).toMatch(/^(Beta|gamma)$/)
  })

  test('gives a selection of the keyboard', async ({ page }) => {
    await startSession(page, 'review')
    await typeAtEnd(page, 'Gamma', '')
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft')
    await waitNextFrame(page)

    const ref = await refOf(page, 'Gamma')
    const { text } = await call(page, 'get_selection')
    expect(text).toContain(`The selection is inside block ${ref}.`)
    expect(text.trim().split('\n').at(-1)).toBe('mma')
  })

  test('gives the block of the cursor', async ({ page }) => {
    await startSession(page, 'review')
    await typeAtEnd(page, 'Beta', '')
    await waitNextFrame(page)

    const ref = await refOf(page, 'Beta')
    const { text } = await call(page, 'get_selection')
    expect(text.split('\n')[0]).toBe(
      `The selection is empty. The cursor is in block ${ref}. The block follows.`
    )
    expect(
      await page.evaluate(
        (text) => window.__agentRefs__.resultBlocks(text),
        text
      )
    ).toEqual([{ ref, text: 'Beta' }])
  })
})

test.describe('a locked editor', () => {
  /// Start a stream at the end of the document, so that it does not touch
  /// the blocks before.
  async function streamAtEnd(page: Page) {
    await page.evaluate(() => {
      window.__setSelection__(window.__view__.state.doc.content.size - 1)
      window.__startStreaming__({ insertAt: 'cursor' })
      window.__pushChunk__('\n\nStreamed.')
    })
  }

  test('a write during streaming gives editor_locked in the direct mode', async ({
    page,
  }) => {
    await startSession(page, 'direct')
    const beta = await refOf(page, 'Beta')
    await streamAtEnd(page)

    const result = await call(page, 'edit_block', {
      block: beta,
      old_text: 'Beta',
      new_text: 'Two',
    })
    expect(result.ok).toBe(false)
    expect(result.text).toMatch(/^editor_locked error:/)

    await page.evaluate(() => window.__endStreaming__({ diffReview: false }))
    expect(await getMarkdown(page)).toContain('Beta')
  })

  test('commit during streaming gives locked and keeps the pending changes', async ({
    page,
  }) => {
    await startSession(page, 'review')
    await edit(page, 'Alpha', 'One')
    await expect(indicator(page)).toHaveAttribute('data-show', 'true')
    await streamAtEnd(page)

    // The indicator hides while the stream runs.
    await expect(indicator(page)).toHaveAttribute('data-show', 'false')
    expect(
      await page.evaluate(() => window.__agentSession__!.commit().status)
    ).toBe('locked')
    expect(
      await page.evaluate(() => window.__agentSession__!.pending.length)
    ).toBe(1)

    await page.evaluate(() => window.__endStreaming__({ diffReview: false }))
    await expect(indicator(page)).toHaveAttribute('data-show', 'true')
    await expect(indicator(page)).toHaveAttribute('data-count', '1')

    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
    await diffActions(page)
      .locator('.milkdown-ai-diff-actions-btn-accept')
      .click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n\nStreamed.\n')
  })
})

test.describe('a read-only editor', () => {
  test('keeps the writes pending, hides Review, and commit starts no review', async ({
    page,
  }) => {
    await startSession(page, 'review')
    await page.evaluate(() => window.__crepe__.setReadonly(true))
    await edit(page, 'Alpha', 'One')

    await expect(indicator(page)).toHaveAttribute('data-show', 'true')
    await expect(indicatorButton(page, 'review')).toBeHidden()
    await expect(indicatorButton(page, 'discard')).toBeVisible()
    expect(
      await page.evaluate(() => window.__agentSession__!.commit().status)
    ).toBe('locked')
    expect(
      await page.evaluate(() => window.__agentSession__!.pending.length)
    ).toBe(1)
    await expect(diffActions(page)).toHaveAttribute('data-show', 'false')
    expect(await getMarkdown(page)).toBe(`${original}\n`)

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    await expect(indicatorButton(page, 'review')).toBeVisible()
    await indicatorButton(page, 'review').click()
    await expectAgentReview(page)
  })

  test('a write in the direct mode gives editor_locked, and works after setReadonly(false)', async ({
    page,
  }) => {
    await startSession(page, 'direct')
    const alpha = await refOf(page, 'Alpha')
    await page.evaluate(() => window.__crepe__.setReadonly(true))
    const input = { block: alpha, old_text: 'Alpha', new_text: 'One' }

    const locked = await call(page, 'edit_block', input)
    expect(locked.ok).toBe(false)
    expect(locked.text).toBe(
      'editor_locked error: The editor is read-only now, so edit_block did not change the document. Do not try again now. Stop changing the document, and tell the user that the editor is read-only.'
    )
    // The read tools still work.
    expect((await call(page, 'read_document')).ok).toBe(true)
    await waitNextFrame(page)
    expect(await getMarkdown(page)).toBe(`${original}\n`)
    await expect(page.locator('.editor p').first()).toHaveText('Alpha')

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    const result = await call(page, 'edit_block', input)
    expect(result.text).toBe(`Edited block ${alpha}.`)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
  })

  test('Accept all and Mod-Enter do nothing during an agent review', async ({
    page,
  }) => {
    await startReview(page)
    await page.evaluate(() => window.__crepe__.setReadonly(true))

    // `force` clicks the button also when it is disabled.
    await acceptAllButton(page).click({ force: true })
    await page.locator('.editor').focus()
    await page.keyboard.press('ControlOrMeta+Enter')
    await waitNextFrame(page)

    await expect(diffActions(page)).toHaveAttribute('data-show', 'true')
    await expect(controls(page)).not.toHaveCount(0)
    expect(await getMarkdown(page)).toBe(`${original}\n`)
    expect(await reviews(page)).toEqual([])

    await page.evaluate(() => window.__crepe__.setReadonly(false))
    await acceptAllButton(page).click()
    await expectReviewEnded(page)
    expect(await getMarkdown(page)).toBe('One\n\nBeta\n\nGamma\n')
  })
})

test.describe('the write hook', () => {
  test('refuses a write with the reason of the host, and the next write works', async ({
    page,
  }) => {
    await startSession(page, 'direct')
    await page.evaluate(() => window.__protectBlock__('Beta'))
    const beta = await refOf(page, 'Beta')

    const result = await call(page, 'delete_blocks', { from: beta })
    expect(result.ok).toBe(false)
    expect(result.text).toBe(
      'refused error: The host does not allow this change of delete_blocks, so the document did not change. This call did not change the refs or your reads. Do not try the same change again. Make a different change that follows the reason of the host, or tell the user why you cannot make the change. The reason of the host:\nThe block "Beta" must stay. Change the other blocks.'
    )
    await waitNextFrame(page)
    expect(await getMarkdown(page)).toBe(`${original}\n`)

    await edit(page, 'Gamma', 'Three')
    expect(await getMarkdown(page)).toBe('Alpha\n\nBeta\n\nThree\n')
  })
})
