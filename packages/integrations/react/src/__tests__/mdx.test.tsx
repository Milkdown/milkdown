import type { MdxComponentSpec } from '@milkdown/kit/plugin/mdx'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  rootCtx,
} from '@milkdown/kit/core'
import { mdx, mdxComponentsConfig } from '@milkdown/kit/plugin/mdx'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { act, render, screen, waitFor } from '@testing-library/react'
import React, { createContext, useContext, type FC } from 'react'
import { expect, test } from 'vitest'

import type { MdxComponentProps } from '../mdx'

import { Milkdown, MilkdownProvider } from '../editor'
import { useMdxComponentRender } from '../mdx'
import { useEditor } from '../use-editor'
import { useInstance } from '../use-instance'

const themeContext = createContext('none')

const Callout: FC<MdxComponentProps> = ({ props, contentRef }) => {
  const theme = useContext(themeContext)
  return (
    <div data-testid="callout" data-theme={theme}>
      <div data-testid="callout-title">{String(props.title ?? '')}</div>
      <div data-testid="callout-content" ref={contentRef} />
    </div>
  )
}

const Kbd: FC<MdxComponentProps> = ({ contentRef }) => (
  <kbd data-testid="kbd" ref={contentRef} />
)

let getEditor: () => Editor | undefined = () => undefined

const TestEditor: FC<{ markdown: string }> = ({ markdown }) => {
  const renderOf = useMdxComponentRender()
  useEditor((root) => {
    const spec = (
      content: MdxComponentSpec['content'],
      component: FC<MdxComponentProps>
    ) =>
      // The render of the hook fits the spec of the plugin.
      ({ content, render: renderOf(component) }) satisfies MdxComponentSpec

    return Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.set(defaultValueCtx, markdown)
        ctx.update(mdxComponentsConfig.key, (prev) => ({
          ...prev,
          components: {
            ...prev.components,
            Callout: spec('block', Callout),
            Kbd: spec('inline', Kbd),
          },
        }))
      })
      .use(commonmark)
      .use(mdx)
  })
  const [, get] = useInstance()
  getEditor = get

  return <Milkdown />
}

const TestApp: FC<{ markdown: string; show?: boolean }> = ({
  markdown,
  show = true,
}) => (
  <themeContext.Provider value="dark">
    <MilkdownProvider>
      {show ? <TestEditor markdown={markdown} /> : null}
    </MilkdownProvider>
  </themeContext.Provider>
)

const markdown =
  '<Callout title="Careful">\n  The **content**\n</Callout>\n\nPress <Kbd>Ctrl</Kbd>\n'

test('shows an MDX element with a React component', async () => {
  render(<TestApp markdown={markdown} />)

  const callout = await screen.findByTestId('callout')
  expect(screen.getByTestId('callout-title')).toHaveTextContent('Careful')
  // The component is in the editor, at the place of the element.
  expect(callout.closest('.editor')).not.toBeNull()
  expect(callout.parentElement).toHaveAttribute('data-type', 'mdx-jsx-flow')
})

test('reads the contexts of the app', async () => {
  render(<TestApp markdown={markdown} />)

  expect(await screen.findByTestId('callout')).toHaveAttribute(
    'data-theme',
    'dark'
  )
})

test('keeps the children in the element with the ref', async () => {
  render(<TestApp markdown={markdown} />)

  const content = await screen.findByTestId('callout-content')
  await waitFor(() => {
    expect(content.querySelector('p strong')).toHaveTextContent('content')
  })
  expect(screen.getByTestId('kbd')).toHaveTextContent('Ctrl')
  expect(screen.getByTestId('kbd').parentElement).toHaveAttribute(
    'data-type',
    'mdx-jsx-text'
  )
})

test('gives the component the new attributes', async () => {
  render(<TestApp markdown={markdown} />)
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  act(() => {
    getEditor()!.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      view.dispatch(
        view.state.tr.setNodeAttribute(0, 'attributes', [
          { type: 'mdxJsxAttribute', name: 'title', value: 'Changed' },
        ])
      )
    })
  })

  expect(screen.getByTestId('callout-title')).toHaveTextContent('Changed')
  // The same component, with its children.
  expect(
    screen.getByTestId('callout-content').querySelector('p strong')
  ).toHaveTextContent('content')
})

test('takes the component away with its element', async () => {
  render(<TestApp markdown={markdown} />)
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  act(() => {
    getEditor()!.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const first = view.state.doc.child(0)
      view.dispatch(view.state.tr.delete(0, first.nodeSize))
    })
  })

  expect(screen.queryByTestId('callout')).toBeNull()
  expect(screen.getByTestId('kbd')).toBeInTheDocument()
})

test('takes the components away with the editor', async () => {
  const view = render(<TestApp markdown={markdown} />)
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  view.rerender(<TestApp markdown={markdown} show={false} />)

  await waitFor(() => {
    expect(screen.queryByTestId('callout')).toBeNull()
    expect(screen.queryByTestId('kbd')).toBeNull()
  })
})
