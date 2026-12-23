# @milkdown/plugin-diff

Diff review plugin for [milkdown](https://milkdown.dev/). Compares two documents and lets users accept or reject individual changes.

## Usage

```typescript
import { diffComponent } from '@milkdown/kit/component/diff'
import { Editor } from '@milkdown/kit/core'
import { diff } from '@milkdown/kit/plugin/diff'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make()
  .use(commonmark)
  .use(diff)
  .use(diffComponent)
  .create()
```

### With Crepe

```typescript
import { Crepe, CrepeFeature } from '@milkdown/crepe'

const crepe = new Crepe({
  root: '#editor',
  features: {
    [CrepeFeature.AI]: true,
  },
})
await crepe.create()
```

## Starting a Diff Review

Pass the modified markdown to `startDiffReviewCmd`. The editor will show the differences and lock editing until the review is complete.

```typescript
import { startDiffReviewCmd } from '@milkdown/kit/plugin/diff'
import { callCommand } from '@milkdown/kit/utils'

editor.action(
  callCommand(startDiffReviewCmd.key, '# Updated content\n\nNew paragraph.')
)
```

You can also pass a pre-parsed ProseMirror `Node` directly using `startDiffReviewFromDocCmd`, which avoids the serialize→parse round-trip:

```typescript
import { startDiffReviewFromDocCmd } from '@milkdown/kit/plugin/diff'

editor.action(callCommand(startDiffReviewFromDocCmd.key, someDocNode))
```

## Accepting and Rejecting Changes

Users can click the Accept/Reject buttons on each change in the UI. You can also control this programmatically:

```typescript
import {
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
  acceptDiffChunkCmd,
  rejectDiffChunkCmd,
} from '@milkdown/kit/plugin/diff'
import { callCommand } from '@milkdown/kit/utils'

// Accept all remaining changes
editor.action(callCommand(acceptAllDiffsCmd.key))

// Clear the review (discard remaining changes, keep accepted ones)
editor.action(callCommand(clearDiffReviewCmd.key))

// Accept/reject a specific change by index
editor.action(callCommand(acceptDiffChunkCmd.key, 0))
editor.action(callCommand(rejectDiffChunkCmd.key, 0))
```

The diff automatically deactivates and unlocks the editor when all changes have been resolved.

### Rejected Deletions

A deletion has an empty range in the new doc. So the plugin tells a rejected deletion by its range of the current doc. `DiffState.rejectedRanges` keeps the range of the current doc of each reject, and the plugin maps it through each change of the doc. A deletion is rejected when its deleted range shares content with such a range. Thus a deletion of content that a reject kept stays rejected, also when a later diff puts it at another position of the new doc or splits it in two. `rejectDiffRangeCmd` rejects each deletion in its range of the current doc, also one at the edge of the range in the new doc. Two deletions that only touch do not share content, so a reject of one keeps the other pending. An empty range of the current doc, such as that of a rejected insert, keeps no content, so it rejects no deletion. A reject of the same range again adds nothing.

Known limits: a deletion that overlaps a rejected range is rejected as a whole, also the part outside the range. A change with content in the new doc is rejected when its range of the new doc overlaps a rejected range. So when a later diff joins a pending deletion to a rejected change, the deletion is rejected with it.

## Plugin Configuration

```typescript
import { diffConfig } from '@milkdown/kit/plugin/diff'

Editor.make()
  .config((ctx) => {
    ctx.update(diffConfig.key, (prev) => ({
      ...prev,
      // Ignore these attrs when diffing. This is the default: the id of a
      // heading, and the marker of a list.
      ignoreAttrs: {
        heading: ['id'],
        bullet_list: ['marker'],
        ordered_list: ['delimiter'],
      },
    }))
  })
  .use(diff)
  .use(diffComponent)
  .create()
```

## Component Configuration

The diff component handles the visual rendering of changes. It can be configured through `diffComponentConfig`:

```typescript
import { diffComponentConfig } from '@milkdown/kit/component/diff'

Editor.make()
  .config((ctx) => {
    ctx.update(diffComponentConfig.key, (prev) => ({
      ...prev,
      acceptLabel: 'Apply', // Accept button text (default: 'Accept')
      rejectLabel: 'Discard', // Reject button text (default: 'Reject')
      customBlockTypes: [
        // Node types using custom node views
        'table',
        'image-block',
        'code_block',
      ],
    }))
  })
  .use(diff)
  .use(diffComponent)
  .create()
```

### Custom Block Types

ProseMirror's inline decorations cannot penetrate custom node views. The `customBlockTypes` option tells the diff component which node types need block-level replacement handling instead of inline decorations.

When using Crepe, this is pre-configured with `['table', 'image-block', 'code_block']`.

## Styling

The diff component uses CSS classes that you need to style. When using Crepe, styles are included in the theme CSS automatically.

For standalone usage, the main CSS classes are:

| Class                           | Description                                |
| ------------------------------- | ------------------------------------------ |
| `.milkdown-diff-removed`        | Inline deletion (strikethrough)            |
| `.milkdown-diff-removed-block`  | Block-level deletion (node overlay)        |
| `.milkdown-diff-added`          | Inline insertion                           |
| `.milkdown-diff-added-block`    | Block-level insertion widget               |
| `.milkdown-diff-controls`       | Inline Accept/Reject button container      |
| `.milkdown-diff-controls-block` | Block-level Accept/Reject button container |
| `.milkdown-diff-accept`         | Accept button                              |
| `.milkdown-diff-reject`         | Reject button                              |

## Plugin

@diff
@diffPlugin
@diffPluginKey
@diffConfig

## Commands

@startDiffReviewCmd
@startDiffReviewFromDocCmd
@acceptDiffChunkCmd
@rejectDiffChunkCmd
@acceptDiffRangeCmd
@rejectDiffRangeCmd
@acceptAllDiffsCmd
@clearDiffReviewCmd

## Utilities

@computeDocDiff
@getPendingChanges
@isChangeRejected

## Types

@DiffState
@DiffConfig
@DiffRange
@RejectedRange
@DiffAction
@ComputeDocDiffOptions
@ComputeDiffRange
@DiffIgnoreAttrs
