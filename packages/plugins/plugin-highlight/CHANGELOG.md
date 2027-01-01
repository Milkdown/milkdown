# @milkdown/plugin-highlight

## 8.0.0

### Major Changes

- bc19a23: Milkdown major version release.

  ## Breaking Changes
  - feat(plugin-emoji)!: use the shortcode names of GitHub (#2871)
  - feat(plugin-cursor)!: remove the dropCursorConfig alias (#2870)
  - feat(core)!: give the inspection of an editor one structure with events (#2864)
  - feat(core)!: name the plugins in the error of a create that fails (#2863)
  - feat(ctx)!: give each plugin a kind and a target in its metadata (#2861)
  - feat(core)!: close each registry when the step that uses it reads it (#2858)
  - feat(core)!: give the ProseMirror state of the editor one owner (#2857)
  - feat(core)!: remove the slices and the timers that a plugin leaves behind (#2855)
  - feat(ctx)!: add slices that have no default value (#2854)
  - refactor(exception)!: keep the errors of a plugin in the plugin (#2852)
  - refactor(core)!: export each item by name, in five classes (#2851)
  - feat(preset-gfm)!: store the alignment of a table column in the header cell only (#2846)
  - feat(plugin-emoji)!: store emoji as text (#2847)
  - feat(crepe)!: remove the CommonJS output (#2849)
  - feat(plugin-prism)!: remove the package (#2845)
  - feat(preset-commonmark)!: keep the label of a list item out of the document (#2848)
  - feat(utils)!: remove the per-editor properties of composables (#2843)
  - feat(kit)!: export plugin-collab from @milkdown/kit/plugin/collab (#2834)
  - feat(plugin-collab)!: take the place of the undo history while connected (#2833)
  - feat!: add a contract for the undo history of the editor (#2832)
  - feat(plugin-listener)!: report changes that name their origin (#2831)
  - feat(plugin-collab)!: convert shared documents to markdown and check the schema (#2830)
  - feat(plugin-streaming)!: add a review mode that does not change the document (#2829)
  - feat(plugin-streaming)!: keep remote changes while a stream runs (#2828)
  - feat(preset-commonmark)!: keep the id of a heading out of the document (#2827)

  ## Feat
  - feat(crepe): suggest emoji after a colon (#2874)
  - feat(crepe): add the emoji feature (#2873)
  - feat(kit): export the emoji plugin (#2872)
  - feat(core): add editor.describe to tell what an editor has (#2865)
  - feat(utils): give each plugin a target, and add withMeta (#2862)
  - feat(core): do not count the time of a config for the timeouts (#2856)
  - feat(crepe): add a collab feature (#2835)
  - feat: do not normalize the document after a remote change (#2826)
  - feat(plugin-diff): let remote changes through the review lock by default (#2824)
  - feat(plugin-collab): name the origin of transactions that come from Yjs (#2823)

  ## Fix
  - fix(components): give list items the listitem role (#2879)
  - fix(scripts): put breaking commits in their own group of the changelog (#2878)
  - fix(collab): respect host undo shortcut priority (#2869)
  - fix(plugin-diff): preserve reviews across remote edits on both sides (#2868)
  - fix(core): drop a transaction that comes after the view is destroyed (#2850)
  - fix(plugin-diff): return false from a diff command that a plugin blocks (#2844)
  - fix(plugin-automd): find a half-typed strong mark around an emphasis (#2841)
  - fix(plugin-diff): review whole words (#2839)
  - fix(components): keep the caret that a key moves right after a click in a table cell (#2840)
  - fix(plugin-collab): do not dispatch to a destroyed editor (#2825)

  ## Chore
  - chore: bump up oxfmt version to ^0.85.0 (#2877)
  - chore: check the package layers in the lint and write the rules down (#2859)

  ## Refactor
  - refactor(transformer): take the markdown algorithms from core (#2853)

  ## Test
  - test(e2e): add a page with two Crepe editors that share a document (#2836)

### Patch Changes

- Updated dependencies [bc19a23]
  - @milkdown/core@8.0.0
  - @milkdown/ctx@8.0.0
  - @milkdown/utils@8.0.0

## 7.28.1

### Patch Changes

- 8089896: Milkdown patch version release.

  ## Fix
  - fix(preset-gfm): add the missing cells of a short table row (#2816)
  - fix(plugin-automd): keep a half-typed strong mark until the next character (#2815)

- Updated dependencies [8089896]
  - @milkdown/core@7.28.1
  - @milkdown/ctx@7.28.1
  - @milkdown/utils@7.28.1

## 7.28.0

### Minor Changes

- 1613ba2: Milkdown minor version release.

  ## Feat
  - feat(crepe): let the CodeMirror theme follow the theme of the editor (#2812)
  - feat(crepe): add the theme option and setTheme (#2811)
  - feat(crepe): select the theme with the data-crepe-theme attribute (#2810)
  - feat(crepe): highlight mermaid code with the language service (#2807)
  - feat(crepe): add the mermaid feature (#2806)
  - feat(plugin-agent): let a host refuse a write with a reason (#2778)
  - feat(plugin-agent): refuse a write in a read-only editor (#2766)
  - feat(crepe): support an agent session in the AI feature (#2762)
  - feat(plugin-agent): add the review mode (#2761)
  - feat(plugin-agent): add the format helpers, custom tools and the docs (#2756)
  - feat(plugin-agent): add the tools that change the document (#2755)
  - feat(plugin-agent): add the session and the tools that read the document (#2754)
  - feat(plugin-agent): add the package with the table of block references (#2753)
  - feat(plugin-streaming): add an optional session id (#2783)

  ## Fix
  - fix(components): drop the old language support of a code block (#2809)
  - fix(components): keep the newest async preview of a code block (#2805)
  - fix(crepe): read the markdown between two prices (#2794)
  - fix(crepe): escape the pipes of inline math in a table cell (#2793)
  - fix(preset-gfm): follow the GFM delimiter rules in the strikethrough input rule (#2804)
  - fix(plugin-streaming): replace a block in a blockquote or a list item (#2801)
  - fix(preset-gfm): do not add a row before the header row (#2800)
  - fix(plugin-automd): keep the text typed after a link out of the link (#2802)
  - fix(preset-commonmark): keep the nodes inside an inline code mark (#2780)
  - fix(plugin-upload): remove the placeholder when the upload fails (#2786)
  - fix(preset-commonmark): only split on trailing hardbreak at block end (#2785)
  - fix(preset-commonmark): update the whole link in updateLinkCommand (#2784)
  - fix(components): preserve pointer selection after a list item mounts (#2781)
  - fix(crepe): do not run the AI flow in a read-only editor (#2767)
  - fix(crepe): keep inline code inline in an added block of a diff (#2765)
  - fix(components): keep the code language picker in view (#2779)
  - fix(crepe): stop the AI session when the editor is destroyed (#2777)
  - fix(components): filter the selected code block language with the other results (#2768)
  - fix(preset-commonmark): write no node for an empty paragraph without the placeholder (#2775)
  - fix(preset-commonmark): keep shared attributes when the block type changes (#2776)
  - fix(transformer): read the line ending of preserveSource from the separators (#2774)
  - fix(core): give the sibling nodes to safe in the text handler (#2773)
  - fix(components): keep clicks in the table button group from the drag handle (#2760)
  - fix(components): keep table button clicks from activating the drag handle (#2758)
  - fix(plugin-diff): keep units and controls valid after a reject (#2751)
  - fix(plugin-diff): preserve collaborative edits during review (#2741)
  - fix(plugin-collab): fix the collab service and use the types of y-prosemirror (#2750)

  ## Chore
  - chore: bump up prosemirror-highlight version to ^0.18.2 (#2787)

  ## Docs
  - docs(crepe): document the switch of the theme at runtime (#2813)
  - docs: forbid bulk AI-generated edge case fix pull requests (#2795)

  ## Test
  - test: add the stories and the end-to-end tests of the agent session (#2763)
  - test(plugin-diff): test collaborative review with real Yjs docs (#2764)

### Patch Changes

- Updated dependencies [1613ba2]
  - @milkdown/core@7.28.0
  - @milkdown/ctx@7.28.0
  - @milkdown/utils@7.28.0

## 7.27.0

### Minor Changes

- f6045e3: Milkdown minor version release.

  ## Feat
  - feat(crepe): warn about a line that ends the frontmatter (#2730)
  - feat(crepe): reorder the properties of the frontmatter (#2729)
  - feat(crepe): add, remove and rename the properties of the frontmatter (#2728)
  - feat(crepe): show the frontmatter as a table of properties (#2727)
  - feat(crepe): add the frontmatter feature (#2725)
  - feat(kit): export the frontmatter plugin, with docs and a story (#2724)
  - feat(plugin-frontmatter): add the input rule, paste and selection handling (#2723)
  - feat(plugin-frontmatter): add the commands and the getFrontmatter macro (#2722)
  - feat(plugin-frontmatter): add the frontmatter node and syntax (#2721)
  - feat(preset-commonmark): make the doc schema extensible (#2720)
  - feat(preset-commonmark): keep the meta of a fenced code block (#2705)
  - feat(crepe): add a menu to reference a footnote again (#2692)
  - feat(crepe): edit a footnote in its tooltip (#2689)
  - feat(preset-gfm): keep pasted footnotes apart and add a renumber command (#2688)
  - feat(crepe): add footnote tooltip and definition buttons (#2687)
  - feat(preset-gfm): add footnote navigation and repair commands (#2686)
  - feat(crepe): style footnotes and add footnote items (#2685)
  - feat(preset-gfm): add footnote input rules, command and plugin (#2684)

  ## Fix
  - fix(preset-commonmark): keep no break in a heading of level 3 to 6 (#2742)
  - fix(preset-commonmark): keep one break for a CRLF of a code block (#2744)
  - fix(preset-commonmark): drop marked blank text after a trailing break (#2743)
  - fix(preset-commonmark): keep the lines of a block that turns into a code block (#2740)
  - fix(plugin-block): hide the handle when the document changes after the pointer left (#2739)
  - fix(crepe): keep the focus in the editor when the frontmatter view goes (#2735)
  - fix(plugin-diff): accept and reject touching changes as one unit (#2733)
  - fix(plugin-diff): refine the rules for a rejected deletion (#2732)
  - fix(plugin-streaming): keep a frontmatter when a stream makes it (#2731)
  - fix(plugin-frontmatter): keep the type of the frontmatter node (#2726)
  - fix(plugin-diff): reject a change that only deletes content (#2713)
  - fix(transformer): give every closed mdast parent a children array (#2738)
  - fix(components): do not unwrap a code block on Backspace when readonly (#2718)
  - fix(components): keep table handles visible on header row horizontal edges (#2717)
  - fix(components): size the table drag preview and add lines for CSS zoom (#2714)
  - fix(docs): show the full types in the api pages (#2709)
  - fix(preset-commonmark): register updateCodeBlockLanguageCommand (#2711)
  - fix(docs): stop the build when an api page is not complete (#2708)
  - fix(crepe): put the selection back after a command that changes only the document (#2706)
  - fix(crepe): do not put a blob URL in the document without ImageBlock (#2704)
  - fix(components): keep a diff button in place when it is pressed (#2702)
  - fix(components): key diff widgets by layout and keep review ids per editor (#2703)
  - fix(components): key diff widgets by the change they draw (#2701)
  - fix(plugin-clipboard): keep a pasted code block or heading as a block (#2700)
  - fix(core): keep the cleanup of a plugin when it is used again (#2698)
  - fix(utils): fix $commandAsync deadlock and deprecate $command run (#2693)
  - fix: fix input rule edge cases across commonmark, gfm, and code-block (#2678)
  - fix(preset-commonmark): support balanced parentheses in insertImageInputRule (#2677)

  ## Chore
  - chore: bump up marocchino/sticky-pull-request-comment action to v4.0.2 (#2748)
  - chore(storybook): deploy storybook to Cloudflare Workers (#2747)
  - chore: bump rollup to v5 and replace rollup-plugin-esbuild (#2699)
  - chore: bump up all non-major dependencies (#2681)

  ## Test
  - test(e2e): cover the frontmatter end to end (#2734)
  - test(e2e): make the tests pass on WebKit on macOS (#2737)

  ## Build
  - build(docs): replace builddocs with an own markdown renderer (#2707)

  ## Ci
  - ci(e2e): run e2e shards in the Playwright container image (#2696)

### Patch Changes

- Updated dependencies [f6045e3]
  - @milkdown/core@7.27.0
  - @milkdown/ctx@7.27.0
  - @milkdown/utils@7.27.0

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
  - @milkdown/utils@7.26.0

## 7.25.0

### Minor Changes

- 743c896: Milkdown minor version release.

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

### Patch Changes

- Updated dependencies [743c896]
  - @milkdown/core@7.25.0
  - @milkdown/ctx@7.25.0
  - @milkdown/utils@7.25.0

## 7.24.0

### Minor Changes

- 7802385: Milkdown minor version release.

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

### Patch Changes

- Updated dependencies [7802385]
  - @milkdown/core@7.24.0
  - @milkdown/ctx@7.24.0
  - @milkdown/utils@7.24.0

## 7.23.1

### Patch Changes

- 0d6d45f: Milkdown patch version release.

  ## Fix
  - fix(crepe): use the arrays in featureConfigs instead of merging them (#2550)
  - fix(crepe): let the CodeMirror theme color the code editor (#2549)
  - fix(core): escape text that ends with a space (#2548)
  - fix(components): do not show the old picture in a new image (#2547)
  - fix(components): recover when a code block fails to initialize (#2545)
  - fix(crepe): keep inline math with spaces at its ends as math after a reload (#2540)
  - fix(components): keep the alt text of a standalone image (#2521)
  - fix(plugin-slash): cancel pending debounced update in SlashProvider.hide() (#2532)
  - fix(components): restore the list item selection only onto its own document (#2522)
  - fix(components): block handle follow layout (#2523)
  - fix(utils): do not throw in insertPos block mode at top-level positions (#2530)
  - fix(components): keep newer selection when deferred table cell click fires (#2517)
  - fix(preset-gfm): preserve outer strikethrough in nested delete (#2536)
  - fix(transformer): keep the longer mark outside when two marks open together (#2537)
  - fix(preset-commonmark): preserve outer emphasis and strong marks (#2526)
  - fix(preset-commonmark): normalize moved list items at document positions (#2524)
  - fix(crepe): keep inline math followed by a digit when markdown is reopened (#2533)
  - fix(components): ignore a stale proxyDomURL answer after the src changes (#2515)

  ## Docs
  - docs: ✏️ correct $node factory parameter description (#2518)

  ## Test
  - test(crepe): mock DOM APIs that jsdom does not implement (#2512)

- Updated dependencies [0d6d45f]
  - @milkdown/core@7.23.1
  - @milkdown/ctx@7.23.1
  - @milkdown/utils@7.23.1

## 7.23.0

### Minor Changes

- 8068e9c: Milkdown patch version release.

  ## Feat
  - feat(crepe): switch the code block theme at runtime (#2489)

  ## Fix
  - fix(preset-commonmark): keep hardbreak attrs and map the step range when clearing marks (#2498)
  - fix(preset-commonmark): keep remarkLineBreak linear on long runs of spaces (#2504)
  - fix(crepe): keep prices like $5 and $10 from becoming inline math (#2497)
  - fix(crepe): show the top bar items again after a readonly round trip (#2496)

  ## Chore
  - chore: bump up postcss-nested version to v9 (#2500)

  ## Ci
  - ci: key the Playwright browser cache on the runner image (#2509)

### Patch Changes

- Updated dependencies [8068e9c]
  - @milkdown/core@7.23.0
  - @milkdown/ctx@7.23.0
  - @milkdown/utils@7.23.0

## 7.22.3

### Patch Changes

- ed370e3: Milkdown patch version release.

  ## Fix
  - fix(components): stop non-interactive list markers from swallowing pointer events (#2471)
  - fix(deps): update markdown serializer for stable autolinks (#2482)
  - fix(preset-commonmark): read an absent image title as an empty string (#2478)
  - fix(plugin-tooltip): a throttled update must not skip a real state change (#2485)

  ## Chore
  - chore: bump up all non-major dependencies (#2479)

  ## Perf
  - perf(components): restore list item caret once per view per frame (#2484)

- Updated dependencies [ed370e3]
  - @milkdown/core@7.22.3
  - @milkdown/ctx@7.22.3
  - @milkdown/utils@7.22.3

## 7.22.2

### Patch Changes

- 0c2f425: Milkdown patch version release.

  ## Feat
  - feat(preset-commonmark): make block container types extensible via ctx (#2465)

  ## Fix
  - fix(ctx): clear the timeout when a timer settles (#2473)
  - fix: keep user-authored inline br when loading markdown (#2463)
  - fix(plugin-streaming): parse inline math in streamed content (#2464)

  ## Chore
  - chore: bump up all dependencies (#2459)
  - chore: bump up prosemirror-highlight version to ^0.16.0 (#2460)
  - chore: bump up vitest version to v4.1.11 [SECURITY] (#2474)

  ## Docs
  - docs: apply a comment writing standard across the repo (#2468)

  ## Test
  - test(preset-commonmark): pin fragment serialization semantics (#2466)

- Updated dependencies [0c2f425]
  - @milkdown/core@7.22.2
  - @milkdown/ctx@7.22.2
  - @milkdown/utils@7.22.2

## 7.22.1

### Patch Changes

- 2c5f128: Milkdown patch version release.

  ## Fix
  - fix(components): sync readonly code block updates (#2455)
  - fix: keep the dragged node on view.dragging when using the block handle (#2452)
  - fix(preset-commonmark): make the inline code mark not inclusive (#2451)
  - fix(prose): respect inline code in mark input rules (#2445)

  ## Chore
  - chore: Lock file maintenance (#2453)
  - chore: bump up pkg-pr-new version to ^0.0.87 (#2450)
  - chore: bump up dompurify version to v3.4.13 [SECURITY] (#2448)
  - chore: bump up all non-major dependencies (#2444)
  - chore: bump up pnpm to v11.19.0 (#2443)

- Updated dependencies [2c5f128]
  - @milkdown/core@7.22.1
  - @milkdown/ctx@7.22.1
  - @milkdown/utils@7.22.1

## 7.22.0

### Minor Changes

- bd890e0: Milkdown minor release.

  ## Feat
  - feat(crepe): expose the AI feature to a custom toolbar (#2438)
  - feat(crepe): derive toolbar shortcuts from keymaps (#2437)
  - feat(crepe): give toolbar items an accessible name (#2435)
  - feat(crepe): add --crepe-base-font-size theme variable (#2432)
  - feat(crepe): allow configuring slash menu root and floating options (#2426)

  ## Fix
  - fix(docs): pin builddocs to 1.x to fix api docs build (#2442)
  - fix(prism): re-highlight non-first code blocks on language change (#2440)
  - fix(preset): anchor mark input rules to the cursor to prevent paste corruption (#2433)
  - fix: preserve schema registration order in extendSchema (#2370) (#2429)
  - fix: track innerView.value for reactive re-render in latex inline tooltip (#2425)
  - fix: give internal input elements a unique id (#2416) (#2424)
  - fix: store list spread attribute as boolean (#2419) (#2423)
  - fix: use TextSelection.between for list item cursor placement (#2422)
  - fix: resolve list item selection against current doc (#2412)

  ## Refactor
  - refactor(crepe): forward block handle options explicitly (#2427)

  ## Perf
  - perf: reduce per-keystroke cost in keepTableAlignPlugin and prismPlugin (#2436)

  ## Build
  - build: upgrade to typescript 7 native compiler (#2418)

  ## Ci
  - ci(e2e): cache Playwright browsers and merge shard reports (#2431)

### Patch Changes

- Updated dependencies [bd890e0]
  - @milkdown/core@7.22.0
  - @milkdown/ctx@7.22.0
  - @milkdown/utils@7.22.0

## 7.21.3

### Patch Changes

- 95b07b9: Milkdown fix version release.

  ## Feat
  - feat: add getMarkRange and selection snapshot test DSL to prose toolkit (#2406)

  ## Fix
  - fix: cancel list item RAF on destroy (#2409)
  - fix: sanitize unsafe link hrefs and emoji html to prevent stored XSS (#2410)
  - fix: serialize marks spanning multiple nodes as one continuous span (#2405)
  - fix: renovate config

- Updated dependencies [95b07b9]
  - @milkdown/core@7.21.3
  - @milkdown/ctx@7.21.3
  - @milkdown/utils@7.21.3

## 7.21.2

### Patch Changes

- 3a54037: Milkdown patch version release.

  ## Fix
  - fix: import Fragment in image-input to fix paste link error (#2325) (#2386)
  - fix: link tooltip empty-selection insert and outside-click dismiss (#2385)
  - fix: cancel pending listener debounce on editor destroy (#2356) (#2384)
  - fix: avoid importing katex in toolbar when latex feature is disabled (#2383)

- Updated dependencies [3a54037]
  - @milkdown/core@7.21.2
  - @milkdown/ctx@7.21.2
  - @milkdown/utils@7.21.2

## 7.21.1

### Patch Changes

- a612984: Milkdown patch version release.

  ## Fix
  - fix(crepe): avoid polynomial ReDoS when normalizing provider baseURL (#2366)
  - fix(components): lazy-init SVG sanitizer to keep preview-panel SSR-safe (#2365)

  ## Chore
  - chore(deps): bump fast-uri to 3.1.2 to patch GHSA-v39h-62p7-jpjc (#2367)
  - chore: Pin dependencies (#2364)
  - chore: config renovate to pin github actions (#2363)

- Updated dependencies [a612984]
  - @milkdown/core@7.21.1
  - @milkdown/ctx@7.21.1
  - @milkdown/utils@7.21.1

## 7.21.0

### Minor Changes

- 9fc90c6: Milkdown minor version release.

  The integration of AI features into the Milkdown editor.

  ## Feat
  - feat(crepe): add OpenAI and Anthropic AI providers (#2355)
  - feat: ship UI surfaces for the AI feature (#2350)
  - feat: expose onError callback for AI feature (#2338)
  - feat: replace-selection mode for streaming plugin (#2335)
  - feat: merge Diff+Streaming into CrepeFeature.AI with provider integration (#2330)
  - feat: per-block diff for the range option (#2329)
  - feat: per-block diff via LCS matching (#2328)
  - feat: add insert-at-cursor mode for streaming plugin (#2318)
  - feat: add support for diff rendering, apply and reject (#2312)

  ## Fix
  - fix(crepe): preserve marks in AI selection for single-paragraph ranges (#2359)
  - fix(inline-latex): should not show edit tooltip for readonly mode (#2348)
  - fix(components): allow foreignObject in code block preview for Mermaid v11+ flowcharts (#2332)
  - fix: improve diff rendering for cross-boundary changes, empty widgets, and block deletions (#2324)

  ## Docs
  - docs(crepe): document built-in OpenAI / Anthropic providers (#2357)
  - docs(crepe): document AI feature UI surfaces and config (#2354)
  - docs: ✏️ fix crepe mismatch

  ## Refactor
  - refactor: remove broken config options from diff and streaming plugins (#2333)

  ## Perf
  - perf: lazy initialize CodeMirror for off-screen code blocks (#2313)

### Patch Changes

- Updated dependencies [9fc90c6]
  - @milkdown/core@7.21.0
  - @milkdown/ctx@7.21.0
  - @milkdown/utils@7.21.0

## 7.20.0

### Minor Changes

- e137982: Milkdown minor version release.

  ## Feat
  - feat: add support for top bar (#2300)
  - feat(crepe): integrate upload plugin in crepe (#2301)
  - feat(image-block): add maxWidth and maxHeight config options (#2291)

  ## Fix
  - fix(preset-commonmark): ordered list label ignores start attribute (#2302)
  - fix(prose): fix Enter key in lists on Chrome Android (#2293)
  - fix(preset-commonmark): preserve ordered list custom start number (#2292)

  ## Refactor
  - refactor: fix some useless checks (#2298)
  - refactor: use a meaningful function to explain why we need h and fragment (#2297)

  ## Ci
  - ci: remove eslint (#2290)

### Patch Changes

- Updated dependencies [e137982]
  - @milkdown/core@7.20.0
  - @milkdown/ctx@7.20.0
  - @milkdown/utils@7.20.0

## 7.19.2

### Patch Changes

- 39f9064: Milkdown patch version release.

  ## Fix
  - fix(plugin-clipboard, preset-gfm): fix pasting multiple tables from Google Docs (#2286)

- Updated dependencies [39f9064]
  - @milkdown/core@7.19.2
  - @milkdown/ctx@7.19.2
  - @milkdown/utils@7.19.2

## 7.19.1

### Patch Changes

- b22143f: Milkdown patch version release.

  ## Fix
  - fix(preset-gfm): incorrect table parsing when pasting from Google Docs (#2283)
  - fix(transformer): inline code with bold/italic marks produces wrong markdown (#2281)
  - fix(preset-gfm): add empty content guard to table_header_row serializer (#2279)
  - fix(plugin-listener): listener bug regards to debounce in react (#2268)

  ## Chore
  - chore: bump up sugar-high version to v1 (#2280)
  - chore: bump up dompurify version to v3.3.2 [SECURITY] (#2267)

- Updated dependencies [b22143f]
  - @milkdown/core@7.19.1
  - @milkdown/ctx@7.19.1
  - @milkdown/utils@7.19.1

## 7.19.0

### Minor Changes

- cf36326: Milkdown minor version release.

  ## Feat
  - feat: 🎸 add optional onImageLoadError callback for image-block (#2251)

  ## Fix
  - fix: exports of crepe package point at incorrect path (#2252)

### Patch Changes

- Updated dependencies [cf36326]
  - @milkdown/core@7.19.0
  - @milkdown/ctx@7.19.0
  - @milkdown/utils@7.19.0

## 7.18.0

### Minor Changes

- 3abf96e: Milkdown minor release.

  ## Feat
  - feat: implement robust email autolinking with new regexps and comprehensive E2E tests (#2217)
  - feat: tooltip auto update (#2204)

  ## Fix
  - fix: handle dom tables properly when copy pasting (#2206)
  - fix(plugin-block): add dragend event listener to block handle element (#2199)
  - fix: simplify icon rendering by removing unnecessary ref and using innerHTML directly (#2200)
  - fix: storybook vite config (#2198)

### Patch Changes

- Updated dependencies [3abf96e]
  - @milkdown/core@7.18.0
  - @milkdown/ctx@7.18.0
  - @milkdown/utils@7.18.0

## 7.17.3

### Patch Changes

- 1b7dcbc: Milkdown patch version release.

  ## Feat
  - feat: add extra params & config for uploader (#2184)

  ## Fix
  - fix: previewLabel was always hidden (#2192)
  - fix: use divs instead of nested buttons (#2189)
  - fix: listener triggered when stored marks set (#2181)

- Updated dependencies [1b7dcbc]
  - @milkdown/core@7.17.3
  - @milkdown/ctx@7.17.3
  - @milkdown/utils@7.17.3

## 7.17.2

### Patch Changes

- 998d472: Milkdown patch version release.

  ## Feat
  - feat: upgrade prosemirror packages versions (#2177)

  ## Fix
  - fix: 🐛 Submit button on the inline edit confirm button (#2163)

- Updated dependencies [998d472]
  - @milkdown/core@7.17.2
  - @milkdown/ctx@7.17.2
  - @milkdown/utils@7.17.2

## 7.17.1

### Patch Changes

- bf8b561: Milkdown patch version release

  ## Ci
  - ci: 🎡 release with OIDC

  This version does not contain any user-facing changes.
  We've migrated our release workflow to use OpenID Connect (OIDC) for authentication. This change enhances security by eliminating the need for long-lived personal access tokens, thereby reducing the risk of token leakage. The new setup allows GitHub Actions to securely authenticate with our package registry using short-lived tokens, ensuring a more robust and secure release process.

- Updated dependencies [bf8b561]
  - @milkdown/core@7.17.1
  - @milkdown/ctx@7.17.1
  - @milkdown/utils@7.17.1

## 7.17.0

### Minor Changes

- 4ced9da: Milkdown minor release.

  ## Feat
  - feat: 🎸 add paste rule (#2126)
  - feat: support to render async preview in code block (#2117)

### Patch Changes

- Updated dependencies [4ced9da]
  - @milkdown/core@7.17.0
  - @milkdown/ctx@7.17.0
  - @milkdown/utils@7.17.0

## 7.16.0

### Minor Changes

- 1d330d7: Milkdown minor version release.

  ## Feat
  - feat: add drop indicator plugin (#2097)
  - feat: add new highlight plugin (#2067)

  ## Fix
  - fix: 🐛 image proxy time sequence (#2110)
  - fix: 🐛 missing doc tag for highlight plugin

  ## Chore
  - chore: 🤖 enable knip and remove dead code and export (#2099)

  ## Refactor
  - refactor: 💡 use api from prosemirror-tables (#2083)

  ## Test
  - test: 💍 improve unit test of transformer (#2109)

  ## Ci
  - ci: 🎡 add pkg-pr-new (#2082)

### Patch Changes

- Updated dependencies [1d330d7]
  - @milkdown/core@7.16.0
  - @milkdown/ctx@7.16.0
  - @milkdown/utils@7.16.0
