# List Item Component

The `listItemBlock` component provides custom renderer for ordered/bullet/todo list items.

> The component itself doesn't provide any styling.
>
> You need to write your own CSS to style it.

# Usage

```typescript
import {
  listItemBlockComponent,
  listItemBlockConfig,
} from '@milkdown/components/list-item-block'
import { Editor } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'

await Editor.make()
  .use(commonmark)
  .use(gfm)
  .use(listItemBlockComponent)
  .create()
```

::iframe{src="https://stackblitz.com/github/Milkdown/examples/tree/main/component-list-item"}

---

# Customization

You can write your own renderer for list items by updating the `listItemBlockConfig` ctx in `editor.config`.

## Configuration Options

| Option        | Type                                                                                                           | Default   | Description                                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderLabel` | `(props: { label: string; listType: string; readonly?: boolean; checked?: boolean; depth: number }) => string` | See below | Function to render the label for each list item. Must return a string. `depth` is the nesting level of the item: 1 for a top-level item, 2 for an item in a nested list, and so on. |

**Default:**

```typescript
;({ label, listType, checked }) => {
  const content =
    checked == null
      ? listType === 'bullet'
        ? '⦿'
        : label
      : checked
        ? '☑'
        : '□'
  return content
}
```

**Example:**

```typescript
import { listItemBlockConfig } from '@milkdown/components/list-item-block'

ctx.set(listItemBlockConfig.key, {
  renderLabel: ({ label, listType, checked, readonly }) => {
    if (checked == null) {
      if (listType === 'bullet') return '•'
      return label // e.g. '1.', '2.', ...
    }
    return checked ? '[x]' : '[ ]'
  },
})
```

**Example: a different marker for each level**

```typescript
const bullets = ['●', '■', '◆']

ctx.set(listItemBlockConfig.key, {
  renderLabel: ({ label, listType, checked, depth }) => {
    if (checked != null) return checked ? '☑' : '□'
    if (listType === 'bullet') return bullets[(depth - 1) % bullets.length]!
    return label
  },
})
```

## Nested ordered list numbering

`formatOrderedLabel(label, depth, markers?)` formats an ordered label, such as `3.`, with a different numbering style for each level. By default it cycles through `decimal`, `lower-alpha` and `lower-roman` (`1.` → `a.` → `i.`). The available styles are `decimal`, `lower-alpha`, `upper-alpha`, `lower-roman` and `upper-roman`. Numbers that a style cannot show, such as 0, stay decimal.

This only changes the display. The markdown output keeps decimal numbers.

```typescript
import {
  formatOrderedLabel,
  listItemBlockConfig,
} from '@milkdown/components/list-item-block'

ctx.set(listItemBlockConfig.key, {
  renderLabel: ({ label, listType, checked, depth }) => {
    if (checked != null) return checked ? '☑' : '□'
    if (listType === 'bullet') return '•'
    return formatOrderedLabel(label, depth, ['decimal', 'upper-alpha'])
  },
})
```
