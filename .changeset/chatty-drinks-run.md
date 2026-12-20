---
'@milkdown/components': patch
'@milkdown/core': patch
'@milkdown/crepe': patch
'@milkdown/ctx': patch
'@milkdown/exception': patch
'@milkdown/kit': patch
'@milkdown/plugin-automd': patch
'@milkdown/plugin-block': patch
'@milkdown/plugin-clipboard': patch
'@milkdown/plugin-collab': patch
'@milkdown/plugin-cursor': patch
'@milkdown/plugin-diff': patch
'@milkdown/plugin-emoji': patch
'@milkdown/plugin-highlight': patch
'@milkdown/plugin-history': patch
'@milkdown/plugin-indent': patch
'@milkdown/plugin-listener': patch
'@milkdown/plugin-mdx': patch
'@milkdown/plugin-prism': patch
'@milkdown/plugin-slash': patch
'@milkdown/plugin-streaming': patch
'@milkdown/plugin-tooltip': patch
'@milkdown/plugin-trailing': patch
'@milkdown/plugin-upload': patch
'@milkdown/preset-commonmark': patch
'@milkdown/preset-gfm': patch
'@milkdown/prose': patch
'@milkdown/react': patch
'@milkdown/theme-nord': patch
'@milkdown/transformer': patch
'@milkdown/utils': patch
'@milkdown/vue': patch
---

Milkdown patch version release.

## Fix

- fix(plugin-diff): settle the trailing empty paragraph when the diff is computed (#2682)
- fix(plugin-clipboard): preserve marks when copying a single text node (#2676)
- fix(crepe): guard top bar link item on LinkTooltip feature (#2679)
- fix(crepe): guard toolbar link item on LinkTooltip feature (#2675)
