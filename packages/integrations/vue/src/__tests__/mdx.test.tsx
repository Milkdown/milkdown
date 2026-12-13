import type { MdxComponentSpec } from '@milkdown/kit/plugin/mdx'
import type { Component, PropType } from 'vue'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  rootCtx,
} from '@milkdown/kit/core'
import { mdx, mdxComponentsConfig } from '@milkdown/kit/plugin/mdx'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { render, screen, waitFor } from '@testing-library/vue'
import { expect, test } from 'vitest'
import { defineComponent, h, inject, nextTick, provide } from 'vue'

import type { MdxComponentProps } from '../mdx'

import { Milkdown, MilkdownProvider } from '../editor'
import { useMdxComponentRender } from '../mdx'
import { useEditor } from '../use-editor'
import { useInstance } from '../use-instance'

const themeKey = Symbol('theme')

const componentProps = {
  name: { type: String as PropType<MdxComponentProps['name']> },
  props: {
    type: Object as PropType<MdxComponentProps['props']>,
    required: true as const,
  },
  spreads: { type: Array as PropType<MdxComponentProps['spreads']> },
  inline: { type: Boolean },
  contentRef: {
    type: Function as PropType<MdxComponentProps['contentRef']>,
    required: true as const,
  },
}

const Callout = defineComponent({
  props: componentProps,
  setup: (props) => {
    const theme = inject(themeKey, 'none')
    return () =>
      h('div', { 'data-testid': 'callout', 'data-theme': theme }, [
        h(
          'div',
          { 'data-testid': 'callout-title' },
          String(props.props.title ?? '')
        ),
        props.props.plain
          ? h('section', { 'data-testid': 'callout-plain' })
          : h('div', {
              'data-testid': 'callout-content',
              ref: props.contentRef,
            }),
      ])
  },
})

const Kbd = defineComponent({
  props: componentProps,
  setup: (props) => () =>
    h('kbd', { 'data-testid': 'kbd', ref: props.contentRef }),
})

let getEditor: () => Editor | undefined = () => undefined

const TestEditor = defineComponent({
  props: { markdown: { type: String, required: true } },
  setup(props) {
    const renderOf = useMdxComponentRender()
    const spec = (content: MdxComponentSpec['content'], component: Component) =>
      // The render of the adapter fits the spec of the plugin.
      ({ content, render: renderOf(component) }) satisfies MdxComponentSpec

    useEditor((root) =>
      Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, root)
          ctx.set(defaultValueCtx, props.markdown)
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
    )
    const [, get] = useInstance()
    getEditor = get

    return () => <Milkdown />
  },
})

const TestApp = defineComponent({
  props: {
    markdown: { type: String, required: true },
    show: { type: Boolean, default: true },
  },
  setup(props) {
    provide(themeKey, 'dark')
    return () => (
      <MilkdownProvider>
        {() => (props.show ? <TestEditor markdown={props.markdown} /> : null)}
      </MilkdownProvider>
    )
  },
})

const markdown =
  '<Callout title="Careful">\n  The **content**\n</Callout>\n\nPress <Kbd>Ctrl</Kbd>\n'

test('shows an MDX element with a Vue component', async () => {
  render(TestApp, { props: { markdown } })

  const callout = await screen.findByTestId('callout')
  expect(screen.getByTestId('callout-title')).toHaveTextContent('Careful')
  // The component is in the editor, at the place of the element.
  expect(callout.closest('.editor')).not.toBeNull()
  expect(callout.parentElement).toHaveAttribute('data-type', 'mdx-jsx-flow')
})

test('gets what the app provides', async () => {
  render(TestApp, { props: { markdown } })

  expect(await screen.findByTestId('callout')).toHaveAttribute(
    'data-theme',
    'dark'
  )
})

test('keeps the children in the element with the ref', async () => {
  render(TestApp, { props: { markdown } })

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
  render(TestApp, { props: { markdown } })
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  getEditor()!.action((ctx) => {
    const view = ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setNodeAttribute(0, 'attributes', [
        { type: 'mdxJsxAttribute', name: 'title', value: 'Changed' },
      ])
    )
  })
  await nextTick()

  expect(screen.getByTestId('callout-title')).toHaveTextContent('Changed')
  // The same component, with its children.
  expect(
    screen.getByTestId('callout-content').querySelector('p strong')
  ).toHaveTextContent('content')
})

test('keeps the children on the screen when the component lets go of the ref', async () => {
  render(TestApp, { props: { markdown } })
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  const setAttributes = async (attributes: unknown[]) => {
    getEditor()!.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      view.dispatch(view.state.tr.setNodeAttribute(0, 'attributes', attributes))
    })
    await nextTick()
  }

  await setAttributes([{ type: 'mdxJsxAttribute', name: 'plain', value: null }])

  const callout = screen.getByTestId('callout')
  expect(screen.queryByTestId('callout-content')).toBeNull()
  // The children are before the component, as with no ref at all.
  const view = callout.parentElement!
  expect(view.querySelector('p strong')).toHaveTextContent('content')
  expect(view.firstElementChild).not.toBe(callout)

  await setAttributes([])
  expect(
    screen.getByTestId('callout-content').querySelector('p strong')
  ).toHaveTextContent('content')
})

test('takes the component away with its element', async () => {
  render(TestApp, { props: { markdown } })
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  getEditor()!.action((ctx) => {
    const view = ctx.get(editorViewCtx)
    const first = view.state.doc.child(0)
    view.dispatch(view.state.tr.delete(0, first.nodeSize))
  })
  await nextTick()

  expect(screen.queryByTestId('callout')).toBeNull()
  expect(screen.getByTestId('kbd')).toBeInTheDocument()
})

test('takes the components away with the editor', async () => {
  const view = render(TestApp, { props: { markdown } })
  await screen.findByTestId('callout')
  await waitFor(() => expect(getEditor()).toBeDefined())

  await view.rerender({ show: false })

  await waitFor(() => {
    expect(screen.queryByTestId('callout')).toBeNull()
    expect(screen.queryByTestId('kbd')).toBeNull()
  })
})
