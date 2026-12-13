import type { Node } from '@milkdown/kit/prose/model'

import { editorViewCtx, schemaCtx } from '@milkdown/kit/core'
import {
  mdxComponentsConfig,
  mdxInvalidConfig,
  type MdxComponentRender,
} from '@milkdown/kit/plugin/mdx'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { MdxComponentSpec } from './index'

import { Crepe, CrepeBuilder, useCrepeFeatures } from '../../core'
import { CrepeFeature, defaultFeatures } from '../index'
import { mdx } from './index'

// jsdom has no IntersectionObserver. A code block waits for one before it
// mounts its editor, so a stub that never fires keeps the block unmounted.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const Callout: MdxComponentSpec = {
  content: 'block',
  props: { type: { type: 'string', default: 'info' } },
}
const Kbd: MdxComponentSpec = { content: 'inline' }

function typesOf(doc: Node) {
  const types = new Set<string>()
  doc.descendants((node) => {
    types.add(node.type.name)
  })
  return types
}

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async <T extends CrepeBuilder>(builder: T) => {
    editors.push(builder)
    await builder.create()
    return builder
  }
}

describe('mdx feature', () => {
  const create = useEditors()

  test('is off by default', async () => {
    expect(defaultFeatures[CrepeFeature.Mdx]).toBe(false)

    const crepe = await create(new Crepe({ defaultValue: '<Callout />' }))
    const { ctx } = crepe.editor
    expect(useCrepeFeatures(ctx).get()).not.toContain(CrepeFeature.Mdx)
    expect(ctx.get(schemaCtx).nodes.mdx_jsx_flow).toBeUndefined()
    expect(ctx.isInjected('mdxComponentsConfig')).toBe(false)
  })

  test('loads and writes back an MDX document unchanged', async () => {
    const markdown = [
      "import { Chart } from './chart'",
      '',
      "export const meta = { title: 'Doc' }",
      '',
      '# Title',
      '',
      '<Callout type="warning">',
      '  Some **bold** text.',
      '</Callout>',
      '',
      '<Unknown foo="bar" />',
      '',
      '{1 + 1}',
      '',
      'Inline {props.value} and <Kbd>Ctrl</Kbd>.',
      '',
      'a { b',
      '',
    ].join('\n')

    const builder = new CrepeBuilder({ defaultValue: markdown })
    builder.addFeature(mdx, { components: { Callout, Kbd } })
    await create(builder)

    const doc = builder.editor.ctx.get(editorViewCtx).state.doc
    expect([...typesOf(doc)]).toEqual(
      expect.arrayContaining([
        'mdx_esm',
        'mdx_jsx_flow',
        'mdx_flow_expression',
        'mdx_text_expression',
        'mdx_jsx_text',
        'mdx_invalid',
      ])
    )
    expect(builder.getMarkdown()).toBe(markdown)
  })

  test('gives its config to the MDX plugin', async () => {
    const fallback: MdxComponentRender = () => {
      const dom = document.createElement('div')
      dom.className = 'my-fallback'
      const contentDOM = document.createElement('div')
      dom.append(contentDOM)
      return { dom, contentDOM }
    }
    const formatMessage = vi.fn(() => 'Not valid')

    const builder = new CrepeBuilder({
      defaultValue: '<Unknown>\n  a\n</Unknown>\n\na { b\n',
    })
    builder.addFeature(mdx, {
      components: { Callout, Kbd },
      fallback,
      formatMessage,
    })
    await create(builder)
    const { ctx } = builder.editor

    expect(useCrepeFeatures(ctx).get()).toContain(CrepeFeature.Mdx)
    const config = ctx.get(mdxComponentsConfig.key)
    expect(Object.keys(config.components)).toEqual(['Callout', 'Kbd'])
    expect(config.fallback).toBe(fallback)
    expect(ctx.get(mdxInvalidConfig.key).formatMessage).toBe(formatMessage)

    const view = ctx.get(editorViewCtx)
    expect(view.dom.querySelector('.my-fallback')).not.toBeNull()
    expect(formatMessage).toHaveBeenCalled()
    const invalid = view.dom.querySelector('pre[data-type="mdx-invalid"]')
    expect(invalid?.getAttribute('data-message')).toBe('Not valid')
  })

  test('keeps the defaults of the MDX plugin without a config', async () => {
    const builder = new CrepeBuilder()
    builder.addFeature(mdx)
    await create(builder)
    const { ctx } = builder.editor

    expect(ctx.get(mdxComponentsConfig.key)).toEqual({ components: {} })
    expect(ctx.get(mdxInvalidConfig.key).formatMessage({ reason: 'x' })).toBe(
      'x'
    )
  })
})

// MDX reads markdown in another way. A document that uses every default
// feature shows where MDX and another feature do not agree.
describe('mdx with every default feature', () => {
  const create = useEditors()

  test('loads and writes back a document unchanged', async () => {
    const markdown = [
      '# Heading',
      '',
      'Some *text* with `code`, a [link](https://example.com) and $x^2$.',
      '',
      '- one',
      '- two',
      '  - nested',
      '',
      '1. first',
      '2. second',
      '',
      '- [ ] todo',
      '- [x] done',
      '',
      '| a | b |',
      '| - | - |',
      '| 1 |   |',
      '',
      '<br />',
      '',
      '```js',
      'const a = 1',
      '```',
      '',
      '$$',
      'E = mc^2',
      '$$',
      '',
      '![alt](https://example.com/a.png)',
      '',
      "import { Chart } from './chart'",
      '',
      '<Callout type="info">',
      '  Inside with $y$.',
      '</Callout>',
      '',
      '{1 + 1}',
      '',
      'Text {value} and <Kbd>Ctrl</Kbd>.',
      '',
    ].join('\n')

    const crepe = await create(
      new Crepe({
        defaultValue: markdown,
        features: { [CrepeFeature.Mdx]: true },
        featureConfigs: {
          [CrepeFeature.Mdx]: { components: { Callout, Kbd } },
        },
      })
    )

    const doc = crepe.editor.ctx.get(editorViewCtx).state.doc
    const types = typesOf(doc)
    expect(types).not.toContain('mdx_invalid')
    expect([...types]).toEqual(
      expect.arrayContaining([
        'table',
        'code_block',
        'math_inline',
        'image-block',
        'mdx_esm',
        'mdx_jsx_flow',
        'mdx_jsx_text',
        'mdx_flow_expression',
        'mdx_text_expression',
      ])
    )
    expect(crepe.getMarkdown()).toBe(markdown)
  })
})
