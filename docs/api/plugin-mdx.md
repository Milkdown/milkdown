# @milkdown/plugin-mdx

[MDX](https://mdxjs.com/) support for [milkdown](https://milkdown.dev/). JSX elements are nodes of the document, and the markdown in them stays markdown that can be edited.

## Usage

```typescript
import { Editor } from '@milkdown/kit/core'
import { mdx } from '@milkdown/kit/plugin/mdx'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make().use(commonmark).use(mdx).create()
```

@mdx

## MDX Is Not Markdown

MDX is a dialect. It is not a superset of markdown, so turn it on only for documents that are MDX.

| Change                 | What it means                                                                    |
| ---------------------- | -------------------------------------------------------------------------------- |
| HTML is read as JSX    | `<div>` is a JSX element. A tag that is not closed, such as `<br>`, is an error. |
| No indented code       | Indented code is a paragraph. Fenced code works as usual.                        |
| No autolinks           | `<https://example.com>` is an error. The serializer writes `[text](url)`.        |
| `{` and `<` are syntax | The serializer escapes them in text.                                             |
| The parser can fail    | See [Text That Is Not Valid MDX](#text-that-is-not-valid-mdx).                   |

The alt of an image is plain text, as in markdown. MDX reads `![a {x}](a.png)` with the alt `a x`: an expression in the label gives its source without the braces, and an element gives the text in it. MDX compilers put that alt on the `<img>`, and the editor keeps the same alt. The serializer writes the alt and not the label, so the image is written as `![a x](a.png)`, which means the same. With `preserveSourceCtx` on, an image in a block that is not edited keeps its text.

## Nodes

| MDX                              | Node                  |
| -------------------------------- | --------------------- |
| `import` and `export` statements | `mdx_esm`             |
| `{expression}` between blocks    | `mdx_flow_expression` |
| `{expression}` in a line of text | `mdx_text_expression` |
| `<Callout>` between blocks       | `mdx_jsx_flow`        |
| `<Kbd>` in a line of text        | `mdx_jsx_text`        |
| Text that is not valid MDX       | `mdx_invalid`         |

The JSX nodes have two attributes: `name`, which is `null` for a fragment `<>`, and `attributes`, a list of `MdxJsxAttributeNode`. An element with no content is written as `<Callout />`.

An element that is alone on its line and has its content on that same line, such as `<a>b</a>`, is an element in a paragraph. That is how MDX reads it.

The editor never runs the JavaScript of a document. Statements and expressions are text.

## Components

Tell the editor about your components with `mdxComponentsConfig`. Each editor has its own config.

```typescript
import type { MdxComponentSpec } from '@milkdown/kit/plugin/mdx'

import { mdxComponentsConfig } from '@milkdown/kit/plugin/mdx'

const Callout: MdxComponentSpec = {
  content: 'block',
  props: {
    type: { type: 'enum', options: ['info', 'warning'], default: 'info' },
    title: { type: 'string' },
  },
  render: ({ props }) => {
    const dom = document.createElement('div')
    dom.className = 'callout'
    dom.dataset.variant = typeof props.type === 'string' ? props.type : 'info'
    const contentDOM = document.createElement('div')
    dom.append(contentDOM)
    return { dom, contentDOM }
  },
}

editor.config((ctx) => {
  ctx.update(mdxComponentsConfig.key, (prev) => ({
    ...prev,
    components: { ...prev.components, Callout },
  }))
})
```

| Field                          | What it does                                                           |
| ------------------------------ | ---------------------------------------------------------------------- |
| `content`                      | Says how a new element of the component is made.                       |
| `props`                        | The default values for a new element. A UI can build a form from them. |
| `render`                       | The view of the component in the editor.                               |
| `label`, `icon`, `description` | For a UI that lists the components, such as a slash menu.              |

Three things to know:

- **The children are not passed to `render`.** They are content of the document. Give the editor a `contentDOM` element to put them in. A component from your site needs a version for the editor.
- **Expressions are not evaluated.** `title="x"` is the string `'x'`, an attribute with no value is `true`, and `count={3}` is `{ expression: '3' }`. Use `parseMdxLiteral` to read a literal.
- **The config has nothing to do with `import`.** The editor looks a component up by the name of its tag. It does not read the statements of the document, and it adds none.

A component that is not in the config gets a view with its tag and its content. Set `fallback` to replace that view.

The values in `props` come from the document. Do not put them in `innerHTML`.

@mdxComponentsConfig
@MdxComponentsConfig
@MdxComponentSpec
@MdxPropSpec
@MdxPropValue
@MdxComponentRender
@MdxComponentRenderContext
@MdxComponentRendered
@defaultMdxComponentRender

## React And Vue

`@milkdown/react` and `@milkdown/vue` have `useMdxComponentRender`. It gives a function that makes the `render` of a component from a React or a Vue component. The components are shown in the tree of `MilkdownProvider`, so they read the same contexts as the rest of the app.

The component gets `name`, `props`, `spreads` and `inline`, and `contentRef`. Give `contentRef` as the `ref` of the element that holds the children. When no element has the ref, the children are before the elements of the component.

A React component that throws shows nothing, and the error is logged. The editor and the other components stay, and the component is tried again when its attributes change.

```tsx
import type { MdxComponentProps } from '@milkdown/react'

import { Milkdown, useEditor, useMdxComponentRender } from '@milkdown/react'

const Callout: FC<MdxComponentProps> = ({ props, contentRef }) => (
  <div className="callout" data-variant={String(props.type ?? 'info')}>
    <div ref={contentRef} />
  </div>
)

const MilkdownEditor: FC = () => {
  const render = useMdxComponentRender()
  useEditor((root) =>
    Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.update(mdxComponentsConfig.key, (prev) => ({
          ...prev,
          components: {
            ...prev.components,
            Callout: { content: 'block', render: render(Callout) },
          },
        }))
      })
      .use(commonmark)
      .use(mdx)
  )
  return <Milkdown />
}
```

With Vue, `useMdxComponentRender` is called in `setup`, and the component declares the five props.

```tsx
import { Milkdown, useEditor, useMdxComponentRender } from '@milkdown/vue'

const Callout = defineComponent({
  props: ['name', 'props', 'spreads', 'inline', 'contentRef'],
  setup: (props) => () =>
    h('div', { class: 'callout' }, [h('div', { ref: props.contentRef })]),
})

const MilkdownEditor = defineComponent({
  setup() {
    const render = useMdxComponentRender()
    useEditor((root) =>
      Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, root)
          ctx.update(mdxComponentsConfig.key, (prev) => ({
            ...prev,
            components: {
              ...prev.components,
              Callout: { content: 'block', render: render(Callout) },
            },
          }))
        })
        .use(commonmark)
        .use(mdx)
    )
    return () => h(Milkdown)
  },
})
```

The framework shows the component a moment after the editor makes the element. Until then, the element has only its children.

## Commands

```typescript
import {
  insertMdxJsxCommand,
  updateMdxJsxAttributesCommand,
} from '@milkdown/kit/plugin/mdx'
import { callCommand } from '@milkdown/kit/utils'

editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Callout' }))
editor.action(
  callCommand(updateMdxJsxAttributesCommand.key, {
    props: { type: 'warning' },
  })
)
```

@insertMdxJsxCommand
@InsertMdxJsxPayload
@updateMdxJsxAttributesCommand
@UpdateMdxJsxAttributesPayload

## Typing A Tag

`insertMdxJsxInputRule` is part of `mdx`. When the self-closing tag of a component in the config is typed, such as `<Chart />` or `<Chart/>`, the tag becomes an element. A tag of a name that is not in the config stays text, and so does a tag with attributes or an opening tag such as `<Chart>`.

Where the element goes depends on the line:

| What is typed                                                      | What it makes                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| The tag is all the text of a paragraph, and `content` is `'block'` | An element between blocks, with an empty paragraph that the cursor goes in. |
| The tag is all the text of a paragraph, and `content` is `'none'`  | An element between blocks, and an empty paragraph after it for the cursor.  |
| There is other text in the line, or `content` is `'inline'`        | An element in the line. The cursor goes after it.                           |

The element gets the default values of `props`, as with `insertMdxJsxCommand`. Nothing happens in a code block or in inline code.

An inline element that is alone on its line is read back as an element between blocks, since that is how MDX reads it. The markdown stays the same.

A component with the name `br` and no default props is not made from a `<br />` that is alone in its line. The editor writes an empty paragraph as `<br />`, and reads that element back as an empty paragraph, so the tag stays text.

@insertMdxJsxInputRule

## Text That Is Not Valid MDX

Editing the document never makes invalid MDX: the serializer escapes `{` and `<` in text. Invalid MDX comes from outside, when a document is loaded, pasted or streamed.

The parser of MDX throws on it. `remarkMdxRecoverPlugin` catches that. The lines around the error, up to the next blank line on each side, become an `mdx_invalid` node. Text that is indented after a blank line stays with the item of a list above it, so an error in a list item takes the item and what is indented below it. The node keeps the text as it is and the serializer writes it back unchanged. Its `message` attribute has what the parser said. The text around it is parsed as usual.

An error in a component takes the tags of the component with it:

```markdown
<Callout>

a { b

</Callout>
```

This document loads as three `mdx_invalid` nodes. The tags are errors too once the text between them is gone.

The text of the node can be edited. `mdxInvalidUpgradePlugin` reads it again after every edit. Once all of the text is valid, the node becomes the nodes it parses into, and the cursor stays where it is in the text. An undo takes back the edit together with the new nodes, so the node comes back with the text it had before.

When the selection leaves a node that was edited, or the editor loses focus, the plugin also takes a part of the text that is valid and leaves the rest as an `mdx_invalid` node. The editor loses focus when the focus goes to an element that is not in the editor, such as a field of a tooltip that is mounted out of it. A move of the focus within the editor is not a loss. A node view with an element of its own that takes the focus, such as an input, has to let the `focusout` event through its `stopEvent`, so the plugin sees the focus leave from it.

With `upgradeWhileTyping: false` in `mdxInvalidConfig`, the plugin does not replace a node while it is typed in, which is a change to the text while the selection is in the node. It still keeps track of the node and reads it again when the selection leaves it or the editor loses focus. This is for a node view that edits the text in an editor of its own, which the replacement would take away under the cursor.

```typescript
import { mdxInvalidConfig } from '@milkdown/kit/plugin/mdx'

editor.config((ctx) => {
  ctx.update(mdxInvalidConfig.key, (prev) => ({
    ...prev,
    upgradeWhileTyping: false,
  }))
})
```

When a node is valid again, the plugin also reads it together with the `mdx_invalid` nodes around it. In the example above, fixing `a { b` makes the three nodes one `Callout` again.

The plugin does not read a text that is longer than 10000 characters. Text with errors is read once more for each error, so reading a long piece again on every edit or every time the selection leaves it could block the editor for seconds. A node with a longer text stays an `mdx_invalid` node with the message it has, even when the text is valid. Nothing of the text is lost: it is read again when the document is loaded again from its markdown, for example with `replaceAll` or with a `defaultValue` that is markdown. A document that is loaded from JSON or from HTML keeps its nodes as they are, so the node stays an `mdx_invalid` node there. To read it again, write the document as markdown and load that. When the plugin reads nodes together with the `mdx_invalid` nodes around them, the limit is on the markdown of all of them, so a `Callout` with more than 10000 characters inside does not join again until the document is loaded again from its markdown.

Each error costs one more pass over the text around it. After `maxAttempts` errors, 32 by default, the text that still fails is kept as one node.

```typescript
import { remarkMdxRecoverPlugin } from '@milkdown/kit/plugin/mdx'

editor.config((ctx) => {
  ctx.set(remarkMdxRecoverPlugin.options.key, { maxAttempts: 8 })
})
```

The parser gives its messages in English. With `formatMessage` of `mdxInvalidConfig` the message of a node can be in another language, or say less. It gets the message of the parser as `reason`. When the parser gives them, it also gets `ruleId`, the kind of the error, and `source`, the package that raised it. The message is made when the text is parsed, so a node keeps the message it has when the option changes later. When `formatMessage` throws, the node gets the message of the parser. It runs while the document is parsed, so it must not call the parser of the same editor.

```typescript
import { mdxInvalidConfig } from '@milkdown/kit/plugin/mdx'

const messages: Record<string, string> = {
  'unexpected-eof': 'The tag or the expression is not closed.',
  'end-tag-mismatch': 'A tag has no closing tag.',
}

editor.config((ctx) => {
  ctx.update(mdxInvalidConfig.key, (prev) => ({
    ...prev,
    formatMessage: ({ reason, ruleId }) =>
      (ruleId && messages[ruleId]) || reason,
  }))
})
```

@remarkMdxRecoverPlugin
@MdxRecoverOptions
@mdxInvalidConfig
@MdxInvalidConfig
@MdxInvalidError
@mdxInvalidUpgradePlugin

## Existing HTML Nodes

With MDX the parser makes no `html` node. A document can still get one, for example from HTML that is pasted. The serializer writes the HTML as it is, and HTML is not always valid JSX. Such a piece is an `mdx_invalid` node the next time the markdown is loaded.

The empty line placeholder `<br />` is valid JSX. `remarkMdxEmptyLinePlugin` reads it back as an empty paragraph, also inside a component.

## Attributes

@MdxJsxAttributeNode
@MdxJsxAttributeValue
@attributesToProps
@propsToAttributes
@mergeProps
@parseMdxLiteral

## Schemas

@mdxEsmSchema
@mdxFlowExpressionSchema
@mdxTextExpressionSchema
@mdxJsxFlowSchema
@mdxJsxTextSchema
@mdxInvalidSchema

## Views

@mdxJsxFlowView
@mdxJsxTextView

## The Caret At An Inline Element

An inline element such as `<Kbd>Ctrl</Kbd>` has content that can be edited, so there are two places for the caret at each of its edges: one in the element and one out of it. A browser shows one caret for both, and it does not always take the place that the editor has.

`mdxCaretPlugin` is part of `mdx`. With it:

- Text that is typed goes where the caret of the editor is. At the end of `Press <Kbd>Ctrl</Kbd>`, the text is in the element or after it, as the caret is.
- The left and right arrow keys stop on both sides of an edge. To go out of an element at the end of a line, press the right arrow key once more: the caret does not move on the screen, and the next text is after the element.

An element whose view has no `contentDOM` shows no content, so there is no place for the caret in it. The plugin leaves the arrow keys at such an element to the editor.

@mdxCaretPlugin
@mdxSelectPlugin

## Remark Plugins

@remarkMdxPlugin
@remarkMdxEmptyLinePlugin
@remarkMdxExpressionIndentPlugin
@mdxBlockContainer
