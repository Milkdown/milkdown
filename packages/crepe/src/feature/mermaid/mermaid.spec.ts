import { LanguageDescription } from '@codemirror/language'
import { codeBlockConfig } from '@milkdown/kit/component/code-block'
import { describe, expect, test, vi } from 'vitest'

import type { CrepeConfig } from '../../core'

import { createCrepe } from '../../__test__/create-crepe'
import { getGroups } from '../block-edit/menu/config'
import { CrepeFeature } from '../index'
import { createMermaidLanguage } from './language'
import { createMermaidRenderer } from './render'

async function createEditor(config: CrepeConfig = {}) {
  const crepe = createCrepe({
    ...config,
    features: { [CrepeFeature.Mermaid]: true, ...config.features },
  })
  await crepe.create()
  return crepe
}

function preview(
  crepe: Awaited<ReturnType<typeof createEditor>>,
  language: string,
  content: string
) {
  const { renderPreview } = crepe.editor.ctx.get(codeBlockConfig.key)
  const applyPreview = vi.fn()
  const result = renderPreview(language, content, applyPreview)
  return { result, applyPreview }
}

const flowchart = 'flowchart LR\n  A[Start] --> B[End]'

describe('createMermaidRenderer', () => {
  const renderMermaid = (content: string, config?: object) =>
    createMermaidRenderer().render(content, config)

  test('draws a diagram with the colors of the Crepe theme', async () => {
    const html = await renderMermaid(flowchart)

    expect(html).toMatch(
      /^<div class="milkdown-mermaid milkdown-mermaid-themed"><svg /
    )
    expect(html).toContain('--mermaid-primaryColor')
  })

  test('keeps the theme of the host', async () => {
    const html = await renderMermaid(flowchart, { theme: 'dark' })

    expect(html).toMatch(/^<div class="milkdown-mermaid"><svg /)
  })

  test('gives each diagram its own id', async () => {
    const renderer = createMermaidRenderer()
    const first = await renderer.render(flowchart)
    const second = await renderer.render(flowchart)
    // The renderer of another editor on the same page.
    const other = await createMermaidRenderer().render(flowchart)

    const id = (html: string) => /<svg [^>]*id="([^"]+)"/.exec(html)?.[1]
    const ids = [first, second, other].map(id)
    ids.forEach((value) => expect(value).toBeDefined())
    expect(new Set(ids).size).toBe(3)
  })

  test('shows the error of a diagram that is not valid', async () => {
    const html = await renderMermaid('flowchart LR\n  A -->')

    expect(html).toMatch(
      /^<pre class="milkdown-mermaid milkdown-mermaid-error">/
    )
    expect(html).toContain('Expected a node id')
  })

  test('escapes the text of the error', async () => {
    const html = await renderMermaid('<img src=x onerror=alert(1)>')

    expect(html).not.toContain('<img')
  })
})

describe('mermaid feature', () => {
  test('previews a mermaid code block', async () => {
    const crepe = await createEditor()
    const { result, applyPreview } = preview(crepe, 'Mermaid', flowchart)

    // The preview is async.
    expect(result).toBeUndefined()
    await vi.waitFor(() => expect(applyPreview).toHaveBeenCalledOnce())
    expect(applyPreview.mock.calls[0]![0]).toContain('<svg ')
  })

  test('has no preview for an empty mermaid code block', async () => {
    const crepe = await createEditor()

    expect(preview(crepe, 'mermaid', '  \n').result).toBeNull()
  })

  test('keeps the preview of the other languages', async () => {
    const crepe = await createEditor()

    expect(preview(crepe, 'LaTeX', 'x^2').result).toContain('katex')
    expect(preview(crepe, 'js', 'const a = 1').result).toBeNull()
  })

  test('uses the config of the feature', async () => {
    const crepe = await createEditor({
      featureConfigs: {
        [CrepeFeature.Mermaid]: { mermaidConfig: { theme: 'dark' } },
      },
    })
    const { applyPreview } = preview(crepe, 'mermaid', flowchart)

    await vi.waitFor(() => expect(applyPreview).toHaveBeenCalledOnce())
    expect(applyPreview.mock.calls[0]![0]).toMatch(
      /^<div class="milkdown-mermaid"><svg /
    )
  })

  test('adds Mermaid to the languages', async () => {
    const crepe = await createEditor()
    const { languages } = crepe.editor.ctx.get(codeBlockConfig.key)

    const mermaid = languages.filter((language) =>
      language.alias.includes('mermaid')
    )
    expect(mermaid).toHaveLength(1)
    expect(mermaid[0]!.name).toBe('Mermaid')
  })

  test('keeps a Mermaid language of the host', async () => {
    const own = LanguageDescription.of({
      name: 'My Mermaid',
      alias: ['mermaid'],
      load: () => createMermaidLanguage().load(),
    })
    const crepe = await createEditor({
      featureConfigs: {
        [CrepeFeature.CodeMirror]: { languages: [own] },
      },
    })
    const { languages } = crepe.editor.ctx.get(codeBlockConfig.key)

    expect(languages).toEqual([own])
  })

  test('is off by default', async () => {
    const crepe = createCrepe()
    await crepe.create()

    expect(preview(crepe, 'mermaid', flowchart).result).toBeNull()
  })

  test('needs the CodeMirror feature', async () => {
    const crepe = createCrepe({
      features: {
        [CrepeFeature.Mermaid]: true,
        [CrepeFeature.CodeMirror]: false,
        [CrepeFeature.Latex]: false,
      },
    })

    await expect(crepe.create()).rejects.toThrow(/CodeMirror/)
  })
})

describe('mermaid slash menu item', () => {
  const itemKeys = (crepe: Awaited<ReturnType<typeof createEditor>>) =>
    crepe.editor.action((ctx) =>
      getGroups(undefined, undefined, ctx).groups.flatMap((group) =>
        group.items.map((item) => item.key)
      )
    )

  test('is in the menu when the feature is on', async () => {
    expect(itemKeys(await createEditor())).toContain('diagram')
  })

  test('is not in the menu when the feature is off', async () => {
    const crepe = createCrepe()
    await crepe.create()

    expect(itemKeys(crepe)).not.toContain('diagram')
  })
})
