import type { Editor } from '@milkdown/core'

import { callCommand } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import type { MdxComponentRender, MdxComponentsConfig } from '..'

import { mdxComponentsConfig, updateMdxJsxAttributesCommand } from '..'
import { viewOf, withEditor } from './test-utils'

const configOf = (config: MdxComponentsConfig) => (ctx: Editor['ctx']) =>
  ctx.set(mdxComponentsConfig.key, config)

describe('mdx component view', () => {
  it('shows a component that is not known with its tag and content', async () => {
    await withEditor(
      '<Callout title="<b>x</b>" count={3} {...rest} open>\n  text\n</Callout>\n',
      (editor) => {
        const dom = viewOf(editor).dom.querySelector<HTMLElement>(
          '[data-type="mdx-jsx-flow"]'
        )!
        const label = dom.querySelector('.milkdown-mdx-jsx-label')!

        expect(label.textContent).toBe(
          '<Callout title="<b>x</b>" count={3} open {...rest}>'
        )
        // The attributes are text, never elements.
        expect(label.children).toHaveLength(0)
        expect(label.getAttribute('contenteditable')).toBe('false')
        expect(
          dom.querySelector('.milkdown-mdx-jsx-content')!.textContent
        ).toBe('text')
      }
    )
  })

  it('shows an inline component in the line', async () => {
    await withEditor('a <Kbd>b</Kbd> c\n', (editor) => {
      const dom = viewOf(editor).dom.querySelector<HTMLElement>(
        '[data-type="mdx-jsx-text"]'
      )!

      expect(dom.tagName).toBe('SPAN')
      expect(dom.parentElement!.tagName).toBe('P')
      expect(dom.querySelector('.milkdown-mdx-jsx-content')!.textContent).toBe(
        'b'
      )
    })
  })

  it('shows a component with the render of the config', async () => {
    const render = vi.fn<MdxComponentRender>(({ props }) => {
      const dom = document.createElement('section')
      dom.className = `callout-${String(props.type)}`
      const contentDOM = document.createElement('div')
      dom.append(contentDOM)
      return { dom, contentDOM }
    })

    await withEditor(
      '<Callout type="info" n={1} {...rest}>\n  text\n</Callout>\n\na <Callout /> b\n',
      (editor) => {
        const dom = viewOf(editor).dom.querySelector('section.callout-info')!
        expect(dom.querySelector('div')!.textContent).toBe('text')

        expect(render).toHaveBeenCalledTimes(2)
        expect(render.mock.calls[0]![0]).toMatchObject({
          name: 'Callout',
          props: { type: 'info', n: { expression: '1' } },
          spreads: ['...rest'],
          inline: false,
        })
        expect(render.mock.calls[1]![0]).toMatchObject({ inline: true })
      },
      {
        config: configOf({
          components: { Callout: { content: 'block', render } },
        }),
      }
    )
  })

  it('shows any other component with the fallback of the config', async () => {
    const fallback: MdxComponentRender = ({ name }) => {
      const dom = document.createElement('aside')
      dom.textContent = `unknown ${name}`
      return { dom }
    }

    await withEditor(
      '<Other />\n',
      (editor) => {
        expect(viewOf(editor).dom.querySelector('aside')!.textContent).toBe(
          'unknown Other'
        )
      },
      { config: configOf({ components: {}, fallback }) }
    )
  })

  it('does not take a component from the members of an object', async () => {
    await withEditor('<constructor />\n', (editor) => {
      expect(
        viewOf(editor).dom.querySelector('.milkdown-mdx-jsx-label')!.textContent
      ).toBe('<constructor>')
    })
  })

  it('keeps the components of one editor away from another', async () => {
    await withEditor('', (editor) => {
      const config = editor.ctx.get(mdxComponentsConfig.key)
      config.components.Callout = { content: 'block' }
    })
    await withEditor('', (editor) => {
      expect(editor.ctx.get(mdxComponentsConfig.key).components).toEqual({})
    })
  })

  it('tells the view about new attributes', async () => {
    const update = vi.fn()
    const destroy = vi.fn()
    const render = vi.fn<MdxComponentRender>(() => ({
      dom: document.createElement('section'),
      update,
      destroy,
    }))

    await withEditor(
      '<Chart src="a" />\n',
      (editor) => {
        editor.action(
          callCommand(updateMdxJsxAttributesCommand.key, {
            pos: 0,
            props: { src: 'b' },
          })
        )

        expect(render).toHaveBeenCalledTimes(1)
        expect(update).toHaveBeenCalledWith({ src: 'b' }, [])
        expect(destroy).not.toHaveBeenCalled()
      },
      {
        config: configOf({
          components: { Chart: { content: 'none', render } },
        }),
      }
    )
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('makes a view with no update again for new attributes', async () => {
    const destroy = vi.fn()
    const render = vi.fn<MdxComponentRender>(({ props }) => {
      const dom = document.createElement('section')
      dom.textContent = String(props.src)
      return { dom, destroy }
    })

    await withEditor(
      '<Chart src="a" />\n',
      (editor) => {
        editor.action(
          callCommand(updateMdxJsxAttributesCommand.key, {
            pos: 0,
            props: { src: 'b' },
          })
        )

        expect(render).toHaveBeenCalledTimes(2)
        expect(destroy).toHaveBeenCalledTimes(1)
        expect(viewOf(editor).dom.querySelector('section')!.textContent).toBe(
          'b'
        )
      },
      {
        config: configOf({
          components: { Chart: { content: 'none', render } },
        }),
      }
    )
  })
})
