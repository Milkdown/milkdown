# Table Block Component

The `tableBlock` component provides a lot of features for working with tables.

It provides the following features:

- [x] Row and column drag and drop
- [x] Row and column insert and delete
- [x] Text alignment in columns

> The component itself doesn't provide any styling.
>
> You need to write your own CSS to style it.

# Usage

```typescript
import { tableBlock, tableBlockConfig } from '@milkdown/components/table-block'
import { Editor } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'

await Editor.make().use(commonmark).use(gfm).use(tableBlock).create()
```

::iframe{src="https://stackblitz.com/github/Milkdown/examples/tree/main/component-table-block"}

---

# Configuration

You can configure the component by updating the `tableBlockConfig` ctx in `editor.config`.

## Configuration Options

| Option              | Type                                 | Default   | Description                                                                                                    |
| ------------------- | ------------------------------------ | --------- | -------------------------------------------------------------------------------------------------------------- |
| `renderButton`      | `(renderType: RenderType) => string` | See below | Function to render the button for each table action. Must return a string.                                     |
| `selectCellOnClick` | `boolean`                            | `true`    | Whether the first click in a cell selects the cell. When `false`, a click puts the caret in the cell directly. |
| `renderLabel`       | `(renderType: RenderType) => string` | See below | The accessible name of each button, rendered as `title` and `aria-label`. Use it to localize the names.        |

Where `RenderType` is one of:

- `'add_row'`
- `'add_col'`
- `'delete_row'`
- `'delete_col'`
- `'align_col_left'`
- `'align_col_center'`
- `'align_col_right'`
- `'col_drag_handle'`
- `'row_drag_handle'`

**Default:**

```typescript
;(renderType) => {
  switch (renderType) {
    case 'add_row':
      return '+'
    case 'add_col':
      return '+'
    case 'delete_row':
      return '-'
    case 'delete_col':
      return '-'
    case 'align_col_left':
      return 'left'
    case 'align_col_center':
      return 'center'
    case 'align_col_right':
      return 'right'
    case 'col_drag_handle':
      return '='
    case 'row_drag_handle':
      return '='
  }
}
```

The default `renderLabel` is the exported `defaultTableBlockLabel`. It returns English names such as `'Add row'`, `'Delete column'` and `'Align column left'`. The drag handles are not buttons, so their names are not rendered.

**Example:**

```typescript
import { tableBlockConfig } from '@milkdown/components/table-block'

ctx.update(tableBlockConfig.key, (defaultConfig) => ({
  ...defaultConfig,
  renderButton: (renderType) => {
    switch (renderType) {
      case 'add_row':
        return '➕ Row'
      case 'add_col':
        return '➕ Col'
      case 'delete_row':
        return '🗑️ Row'
      case 'delete_col':
        return '🗑️ Col'
      case 'align_col_left':
        return '⬅️'
      case 'align_col_center':
        return '↔️'
      case 'align_col_right':
        return '➡️'
      case 'col_drag_handle':
        return '||'
      case 'row_drag_handle':
        return '=='
    }
  },
}))
```

## Cell Selection on Click

By default, the first click in a cell selects the cell, and typing then replaces its content. A click in the selected cell puts the caret in it.

Set `selectCellOnClick` to `false` to put the caret in a cell on the first click.

```typescript
import { tableBlockConfig } from '@milkdown/components/table-block'

ctx.update(tableBlockConfig.key, (defaultConfig) => ({
  ...defaultConfig,
  selectCellOnClick: false,
}))
```

# Keyboard

A pointer shows the buttons with a move over the table. The `tableBlock` plugin also has a keymap, so the buttons can be used without a pointer. The caret must be in a table.

| Key             | Action                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Alt-F10`       | Select the column of the caret. The focus moves to the align and delete buttons of the column. The last button adds a column after. |
| `Alt-Shift-F10` | Select the row of the caret. The focus moves to the delete button of the row. The last button adds a row after.                     |
| `Tab`           | On a button: move the focus to the next button.                                                                                     |
| `Shift-Tab`     | On a button: move the focus to the previous button.                                                                                 |
| `Enter`/`Space` | On a button: run the button. The focus then moves back to the editor.                                                               |
| `Escape`        | On a button: move the focus back to the editor.                                                                                     |

The header row cannot be deleted, so it has only the button that adds a row.

You can change the two shortcuts through the `tableBlockKeymap` ctx.

```typescript
import { tableBlockKeymap } from '@milkdown/components/table-block'

ctx.update(tableBlockKeymap.key, (keymap) => ({
  ...keymap,
  ColumnTools: { shortcuts: 'Mod-Alt-k' },
  RowTools: { shortcuts: 'Mod-Alt-j' },
}))
```
