# @milkdown/plugin-mdx

## 7.26.1

### Patch Changes

- 496f7f9: Milkdown patch version release.

  ## Fix
  - fix(plugin-diff): settle the trailing empty paragraph when the diff is computed (#2682)
  - fix(plugin-clipboard): preserve marks when copying a single text node (#2676)
  - fix(crepe): guard top bar link item on LinkTooltip feature (#2679)
  - fix(crepe): guard toolbar link item on LinkTooltip feature (#2675)

- Updated dependencies [496f7f9]
  - @milkdown/core@7.26.1
  - @milkdown/ctx@7.26.1
  - @milkdown/preset-commonmark@7.26.1
  - @milkdown/prose@7.26.1
  - @milkdown/transformer@7.26.1
  - @milkdown/utils@7.26.1

## 7.26.0

### Minor Changes

- 324540f: Milkdown minor version release.

  ## Feat
  - feat(components): reach the table row and column buttons from the keyboard (#2669)
  - feat(crepe): lay the editor out for a narrow screen (#2666)
  - feat(crepe): make an editor without some formats with the exclude option (#2663)
  - feat(crepe): word the AI suggestions by the locale (#2659)
  - feat(crepe): change the locale of a created editor with setLocale (#2658)
  - feat(crepe): add a locale option for the texts of the UI (#2657)
  - feat(components,crepe): name the buttons of the link tooltip and the block handle (#2656)
  - feat(crepe): make the top bar, toolbar and tables usable from the keyboard and a screen reader (#2655)
  - feat(components): add an option to turn off resizing an image block (#2652)
  - feat(crepe): set the z-index of the floating menus with a CSS variable (#2653)
  - feat(crepe): edit an MDX expression in a line in a tooltip (#2639)
  - feat(crepe): edit the code of MDX with CodeMirror (#2638)
  - feat(crepe): add a panel for the props of an MDX element (#2636)
  - feat(crepe): add the MDX feature (#2635)
  - feat(plugin-mdx): make an element when its tag is typed (#2634)
  - feat(react,vue): show MDX elements with components of the framework (#2630)
  - feat(plugin-mdx): add an option to format the message of an invalid node (#2628)
  - feat(plugin-mdx): read an invalid node again when it is fixed (#2625)
  - feat(kit): export the MDX plugin, with docs and a story (#2623)
  - feat(plugin-mdx): add the component registry, the view and commands (#2622)
  - feat(plugin-mdx): keep empty lines and the source of unchanged blocks (#2621)
  - feat(plugin-mdx): keep text that is not valid MDX (#2620)
  - feat(plugin-mdx): add the plugin with the nodes of MDX (#2619)

  ## Fix
  - fix(components): focus the editor after a keyboard add on a pointer-opened table button (#2672)
  - fix(preset-gfm): limit the size of a table made by the input rule (#2667)
  - fix(plugin-mdx): read a number literal in linear time (#2665)
  - fix(preset-gfm): drop the span of a pasted table cell (#2664)
  - fix(crepe): highlight the active line of a code block only when it is focused (#2651)
  - fix(plugin-mdx): leave a click with Shift on an element to the editor (#2645)
  - fix(plugin-mdx): keep the indent of an expression of many lines in an element (#2647)
  - fix(plugin-mdx): select an element with no content by a click and keep it selected (#2644)
  - fix(plugin-mdx): do not read a large invalid node again when the selection leaves it (#2643)
  - fix: give the plugins that were left out of the inspector their metadata (#2633)
  - fix(plugin-mdx): keep the caret on its side of an inline element (#2631)
  - fix(core): keep a create and a destroy from running at the same time (#2632)
  - fix(core): destroy the editor when the view fails to destroy (#2627)
  - fix(transformer): keep marks around a node with content (#2618)

  ## Refactor
  - refactor(components): move the core of the code block view into CodeMirrorNodeView (#2637)

  ## Perf
  - perf(plugin-block): look for the hovered block one time for each frame (#2668)

  ## Test
  - test(plugin-mdx): check empty paragraphs in tight lists and recovery past its cap (#2642)
  - test(plugin-mdx): cover braces in the alt and the title of an image (#2641)
  - test(e2e): add tests for the MDX plugin (#2629)

### Patch Changes

- Updated dependencies [324540f]
  - @milkdown/core@7.26.0
  - @milkdown/ctx@7.26.0
  - @milkdown/preset-commonmark@7.26.0
  - @milkdown/prose@7.26.0
  - @milkdown/transformer@7.26.0
  - @milkdown/utils@7.26.0
