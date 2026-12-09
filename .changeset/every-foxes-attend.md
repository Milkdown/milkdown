---
'@milkdown/components': minor
'@milkdown/core': minor
'@milkdown/crepe': minor
'@milkdown/ctx': minor
'@milkdown/exception': minor
'@milkdown/kit': minor
'@milkdown/plugin-automd': minor
'@milkdown/plugin-block': minor
'@milkdown/plugin-clipboard': minor
'@milkdown/plugin-collab': minor
'@milkdown/plugin-cursor': minor
'@milkdown/plugin-diff': minor
'@milkdown/plugin-emoji': minor
'@milkdown/plugin-highlight': minor
'@milkdown/plugin-history': minor
'@milkdown/plugin-indent': minor
'@milkdown/plugin-listener': minor
'@milkdown/plugin-prism': minor
'@milkdown/plugin-slash': minor
'@milkdown/plugin-streaming': minor
'@milkdown/plugin-tooltip': minor
'@milkdown/plugin-trailing': minor
'@milkdown/plugin-upload': minor
'@milkdown/preset-commonmark': minor
'@milkdown/preset-gfm': minor
'@milkdown/prose': minor
'@milkdown/react': minor
'@milkdown/theme-nord': minor
'@milkdown/transformer': minor
'@milkdown/utils': minor
'@milkdown/vue': minor
---

Milkdown minor version release.

## Feat

- feat(components): add an option to turn off table cell selection on click (#2612)
- feat(crepe): number nested ordered lists by level (#2606)
- feat(components): pass list nesting depth to renderLabel (#2605)

## Fix

- fix(preset-commonmark): keep the block after an empty paragraph in a tight list item (#2614)
- fix(transformer): read trailing blank text without a polynomial regex (#2613)
- fix(crepe): keep the slash menu open when a block is added in a list item (#2609)
- fix(preset-gfm): keep a table readable after a nested block in a tight list item (#2608)
- fix(crepe): keep inline math when a dollar sign is typed after it (#2604)
- fix(doc): typo in README.md for theme-nord (#2615)
