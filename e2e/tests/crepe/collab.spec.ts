import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

import { pressLineEnd, pressMetaKey } from '../misc'

type Name = 'a' | 'b'

let errors: string[] = []

test.beforeEach(async ({ page }) => {
  errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/crepe-collab/')
  await page.waitForFunction(() => !!window.__peers__)
})

test.afterEach(() => {
  expect(errors).toEqual([])
})

const editor = (page: Page, name: Name) => page.locator(`#${name} .editor`)

const markdownOf = (page: Page, name: Name) =>
  page.evaluate((name) => window.__peers__[name].crepe.getMarkdown(), name)

/// Expect the same markdown in both editors.
async function expectBoth(page: Page, markdown: string) {
  await expect.poll(() => markdownOf(page, 'a')).toBe(markdown)
  await expect.poll(() => markdownOf(page, 'b')).toBe(markdown)
}

async function setShared(page: Page, markdown: string) {
  await page.evaluate((markdown) => window.__setShared__(markdown), markdown)
}

/// Put the caret at the end of the text `text`.
async function clickEnd(page: Page, name: Name, text: string) {
  const block = editor(page, name).getByText(text, { exact: true })
  await block.click()
  // The caret of a click can be anywhere in the text.
  await pressLineEnd(page)
}

async function pressUndo(page: Page) {
  const up = await pressMetaKey(page)
  await page.keyboard.press('KeyZ')
  await up()
}

test('shows the text and the cursor of the other user', async ({ page }) => {
  await setShared(page, 'Hello')
  await clickEnd(page, 'a', 'Hello')
  await page.keyboard.type(' world')
  await expectBoth(page, 'Hello world\n')

  const label = editor(page, 'b').locator('.milkdown-collab-label')
  await expect(label).toHaveText('User a')
  await expect(label).toBeVisible()
  await expect(
    editor(page, 'a').locator('.milkdown-collab-cursor')
  ).toHaveCount(0)
})

test('undoes only the changes of this user', async ({ page }) => {
  await setShared(page, 'one\n\ntwo')
  await clickEnd(page, 'a', 'one')
  await page.keyboard.type('A')
  await clickEnd(page, 'b', 'two')
  await page.keyboard.type('B')
  await expectBoth(page, 'oneA\n\ntwoB\n')

  await editor(page, 'a').focus()
  await pressUndo(page)
  await expectBoth(page, 'one\n\ntwoB\n')
})

test('undoes only the changes of this user in a code block', async ({
  page,
}) => {
  await setShared(page, 'one\n\n```\ncode\n```')
  await page.locator('#a .cm-content').click()
  await page.keyboard.type('X')
  await clickEnd(page, 'b', 'one')
  await page.keyboard.type('B')
  await expect.poll(() => markdownOf(page, 'a')).toContain('X')
  await expect.poll(() => markdownOf(page, 'a')).toContain('oneB')

  await page.locator('#a .cm-content').focus()
  await pressUndo(page)
  await expectBoth(page, 'oneB\n\n```\ncode\n```\n')
})

test('reports the changes of both users with their origin', async ({
  page,
}) => {
  const last = (name: Name) =>
    page.evaluate((name) => window.__peers__[name].reports.at(-1), name)
  await setShared(page, 'one')
  for (const name of ['a', 'b'] as const)
    await expect
      .poll(() => last(name))
      .toEqual({ markdown: 'one\n', origins: ['remote'] })

  await clickEnd(page, 'a', 'one')
  await page.keyboard.type('A')
  await expect
    .poll(() => last('b'))
    .toEqual({ markdown: 'oneA\n', origins: ['remote'] })
  await expect.poll(async () => (await last('a'))?.markdown).toBe('oneA\n')
  // A local change has no origin.
  expect((await last('a'))!.origins).toEqual([undefined])
})

test('keeps the text of an input method in a heading', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can set a composition.')
  await setShared(page, '# Title')
  await clickEnd(page, 'a', 'Title')
  const client = await page.context().newCDPSession(page)
  for (const text of ['n', 'ni', 'nih', 'niha', 'nihao']) {
    await client.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
    await expect.poll(() => markdownOf(page, 'b')).toBe(`# Title${text}\n`)
    // The cursors change in this time. This must not end the composition.
    await page.waitForTimeout(150)
  }
  await client.send('Input.insertText', { text: '你好' })
  await expectBoth(page, '# Title你好\n')
  for (const name of ['a', 'b'] as const)
    await expect(editor(page, name).locator('h1')).toHaveAttribute(
      'id',
      'title你好'
    )
})

test('does not show the output of the AI before the user accepts it', async ({
  page,
}) => {
  await setShared(page, 'one\n\ntwo\n\nthree')
  await clickEnd(page, 'a', 'two')
  expect(await page.evaluate(() => window.__runAI__())).toBe(true)
  await page.evaluate(() => window.__sendChunk__(' by AI'))

  const panel = page.locator('#a .milkdown-ai-diff-actions')
  await expect(panel).toHaveAttribute('data-show', 'true')
  const accept = panel.locator('.milkdown-ai-diff-actions-btn-accept')
  await expect(accept).toBeDisabled()
  await expect(editor(page, 'a')).toContainText('by AI')

  await clickEnd(page, 'b', 'one')
  await page.keyboard.type('B')
  await expectBoth(page, 'oneB\n\ntwo\n\nthree\n')
  await expect(editor(page, 'b')).not.toContainText('by AI')

  await page.evaluate(() => window.__sendChunk__('\n\nnew'))
  await page.evaluate(() => window.__sendChunk__(null))
  await expect(accept).toBeEnabled()
  await expectBoth(page, 'oneB\n\ntwo\n\nthree\n')
  await accept.click()
  await expectBoth(page, 'oneB\n\ntwo by AI\n\nnew\n\nthree\n')
})

test('shows the range of a direct stream to the other user', async ({
  page,
}) => {
  await setShared(page, 'one\n\ntwo')
  await page.evaluate(() => {
    window.__startStreaming__({ insertAt: 4, mode: 'direct' })
    window.__pushChunk__(' streamed')
  })
  const range = editor(page, 'b').locator('.milkdown-collab-activity')
  await expect(range).toHaveText(' streamed')
  const label = editor(page, 'b').locator('.milkdown-collab-activity-label')
  await expect(label).toHaveText('User a')

  // The other user types while the stream runs.
  await clickEnd(page, 'b', 'two')
  await page.keyboard.type('B')
  await page.evaluate(() => window.__pushChunk__(' text'))
  await expect(range).toHaveText(' streamed text')
  await page.evaluate(() => window.__endStreaming__())
  await expect(label).toHaveCount(0)
  await expectBoth(page, 'one streamed text\n\ntwoB\n')
})

test('throws no error when the provider disconnects around the destroy', async ({
  page,
}) => {
  await setShared(page, 'one')
  await clickEnd(page, 'a', 'one')
  await page.evaluate(async () => {
    window.__disconnectAwareness__()
    await window.__peers__.a.crepe.destroy()
    window.__peers__.b.crepe.setReadonly(true)
    window.__peers__.a.awareness.destroy()
    window.__peers__.a.doc.destroy()
  })
  // An error of a late timer shows in this time. See `afterEach`.
  await page.waitForTimeout(100)
  await expect(
    editor(page, 'b').locator('.milkdown-collab-cursor')
  ).toHaveCount(0)
})

test('releases the document when the editor is destroyed before the disconnect', async ({
  page,
}) => {
  await setShared(page, 'one')
  await clickEnd(page, 'a', 'one')
  await page.evaluate(async () => {
    await window.__peers__.a.crepe.destroy()
    window.__disconnectAwareness__()
  })
  // The document of `a` still gets the changes of `b`.
  await clickEnd(page, 'b', 'one')
  await page.keyboard.type('B')
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__peers__.a.doc.getXmlFragment('prosemirror').toString()
      )
    )
    .toContain('oneB')
  // An error of a late timer shows in this time. See `afterEach`.
  await page.waitForTimeout(100)
})
