import type { Page } from '@playwright/test'

import fs from 'node:fs/promises'
import path from 'node:path'

export async function focusEditor(page: Page) {
  const editor = page.locator('.editor')
  await editor.focus()
}

export async function getMarkdown(page: Page) {
  return await page.evaluate(() => {
    return window.__getMarkdown__()
  })
}

export async function setMarkdown(page: Page, markdown: string) {
  await page.evaluate((markdown: string) => {
    window.__setMarkdown__(markdown)
  }, markdown)
}

export async function loadFixture(filePath: string) {
  return await fs.readFile(path.join(__dirname, '../data', filePath), 'utf-8')
}

export async function pressMetaKey(page: Page) {
  const isMac = process.platform === 'darwin'
  const key = isMac ? 'Meta' : 'Control'
  await page.keyboard.down(key)
  return () => page.keyboard.up(key)
}

/// Move the caret to the start of the line. Playwright gives a macOS
/// browser the native key bindings of macOS, where Home only scrolls.
export async function pressLineStart(page: Page) {
  const isMac = process.platform === 'darwin'
  await page.keyboard.press(isMac ? 'Meta+ArrowLeft' : 'Home')
}

/// Move the caret to the end of the line. Playwright gives a macOS
/// browser the native key bindings of macOS, where End only scrolls.
export async function pressLineEnd(page: Page) {
  const isMac = process.platform === 'darwin'
  await page.keyboard.press(isMac ? 'Meta+ArrowRight' : 'End')
}

export async function selectAll(page: Page) {
  const up = await pressMetaKey(page)
  await page.keyboard.press('KeyA')
  await up()
}

export async function paste(
  page: Page,
  payload: Record<string, string>,
  selector = '.editor'
) {
  await page.evaluate(
    async ({ payload, selector }) => {
      const pasteEvent = Object.assign(
        new Event('paste', { bubbles: true, cancelable: true }),
        {
          clipboardData: {
            getData: (key: string) => (payload[key] ? payload[key] : ''),
          },
        }
      )
      const editor = document.querySelector(selector)
      editor?.dispatchEvent(pasteEvent)
    },
    { payload, selector }
  )
}

export async function getSelectionSnapshot(page: Page) {
  return await page.evaluate(() => {
    return window.__getSelectionSnapshot__()
  })
}

export async function setCaretByTextOffset(page: Page, offset: number) {
  await page.evaluate((offset: number) => {
    window.__setCaretByTextOffset__(offset)
  }, offset)
}

/// Press a key repeatedly and collect a selection snapshot before the first
/// press and after every press, so a whole caret walk asserts as one array.
/// Waits a frame after each press: native caret motion reaches ProseMirror
/// through the asynchronous selectionchange event.
export async function traceKey(page: Page, key: string, times: number) {
  const snapshots: string[] = [await getSelectionSnapshot(page)]
  for (let i = 0; i < times; i += 1) {
    await page.keyboard.press(key)
    await waitNextFrame(page)
    snapshots.push(await getSelectionSnapshot(page))
  }
  return snapshots
}

/// Put a text selection from `from` to `to` in the document, and focus
/// the editor. The keys Home and End do not move the caret in WebKit on
/// macOS, so a test puts the caret with this.
export async function select(page: Page, from: number, to = from) {
  await page.evaluate(({ from, to }) => window.__setSelection__(from, to), {
    from,
    to,
  })
}

/// The names of the top-level nodes of the document.
export async function topLevel(page: Page) {
  return page.evaluate(() => {
    const names: string[] = []
    window.__view__.state.doc.forEach((node) => names.push(node.type.name))
    return names
  })
}

/// The text of the frontmatter node, or `null` when there is none.
export async function frontmatterText(page: Page) {
  return page.evaluate(() => {
    const first = window.__view__.state.doc.firstChild
    return first?.type.name === 'frontmatter' ? first.textContent : null
  })
}

export async function waitNextFrame(page: Page) {
  await page.evaluate(() => {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve()
        })
      })
    })
  })
}
