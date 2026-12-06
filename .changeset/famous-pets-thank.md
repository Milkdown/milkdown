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

- feat(utils): take the plugins of a node out of a preset (#2593)
- feat(preset-commonmark): keep markdown the schema has no node for as text (#2592)
- feat(preset): make the parts of a preset a public API (#2591)
- feat(preset-commonmark): add a plugin for marks next to CJK text (#2590)
- feat(utils): read the document in macros without a view (#2579)
- feat(core): create an editor without a view (#2578)
- feat(crepe): let the host render the slash menu (#2572)
- feat(preset-gfm): add a checkbox plugin and a toggle command for tasks (#2571)
- feat: add a headless format state and toggle commands to the presets (#2569)
- feat: add isMarkActive and the stateUpdated listener event (#2568)
- feat: add setMarkdown and tell listeners where a change came from (#2564)
- feat(preset-commonmark): keep the marker of a parsed list (#2560)
- feat(transformer): keep the source of unchanged blocks when serializing (#2558)
- feat(core): return the original markdown when the document is not edited (#2557)

## Fix

- fix(components): keep code block preview mode and height across teardown (#2599)
- fix(preset-commonmark): keep the marker of a mark that reads back with it (#2598)
- fix: default behaviors that downstream projects patch (#2597)
- fix: small issues that downstream projects work around (#2596)
- fix(core): write a mark that ends in punctuation so that it reads back (#2588)
- fix(components): keep table drag handles working on prosemirror-view 1.43+ (#2561)

## Refactor

- refactor(preset-commonmark): keep the marker of a mark in remarkMarker (#2589)
- refactor(integrations): stop depending on crepe and kit at runtime (#2584)
- refactor(ctx): resolve a timer without a global event (#2577)
- refactor(crepe): read the format state and toggle through the headless API (#2570)

## Perf

- perf(crepe): create the toolbar and the link tooltip on first use (#2582)
- perf(crepe): create the block handle and the slash menu on first use (#2581)

## Test

- test(e2e): wait out the focus window before moving to the line start (#2600)
- test(crepe): destroy the editors that the specs create (#2565)

## Build

- build: make the plugins of a package tree-shakable (#2586)
- build: publish declarations that resolve under NodeNext (#2585)
