import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import {
  codeBlockConfig,
  moveIntoCodeWithArrowKey,
} from '@milkdown/kit/component/code-block'
import { commandsCtx, editorHistoryCtx } from '@milkdown/kit/core'
import {
  findFrontmatterIssues,
  frontmatterSchema,
  remarkFrontmatterPlugin,
  setFrontmatterCommand,
} from '@milkdown/kit/plugin/frontmatter'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

import type { FrontmatterViewMode, FrontmatterViewTexts } from './node-view'
import type { PropertyType } from './properties/model'

import { useCrepeFeatures } from '../../core/slice'
import { withMeta } from '../../utils'
import { CrepeFeature } from '../index'
import { FrontmatterCodeView } from './code-view'
import { FrontmatterView } from './node-view'

const key = new PluginKey<FenceMarks>('CREPE_FRONTMATTER_VIEW')

// The marks of the lines that end the frontmatter, in the text that the
// editor manages. `stale` marks were only moved by a change in a
// composition, and do not show the text.
interface FenceMarks {
  set: DecorationSet
  stale: boolean
}

const fenceMark = { class: 'frontmatter-fence-line' }

/// What `frontmatterView` reads for each view that it makes.
export interface FrontmatterViewConfig {
  texts: FrontmatterViewTexts
  defaultView: FrontmatterViewMode
}

/// The view of the frontmatter: a table of its properties, or its source.
/// See `FrontmatterView`.
///
/// The source is edited in CodeMirror when the CodeMirror feature is
/// enabled, with the extensions and the theme of the code blocks. The
/// language is the one of the `languages` of `codeBlockConfig` whose
/// name is the format, such as `yaml` or `toml`. When there is none, the
/// text has no highlighting. Without the CodeMirror feature, the source
/// is the text of the node.
///
/// A line that ends the frontmatter early, such as a `---` line in YAML,
/// is marked in the source, and the header shows a warning. So does a
/// text that ends with a lone CR or has a U+0000. The check is the one of
/// `setFrontmatterCommand`: see `findFrontmatterIssues`. The warning
/// changes no text and adds no step to the history. When it makes the
/// table go while the table has the focus, the focus goes to the source,
/// as for a reason, and that can move the selection.
///
/// `getConfig` gives the texts and the first view, with the ctx of the
/// editor to read the locale from. It is called for each view, so a view
/// that is made again after `setLocale` has the new texts.
export function frontmatterView(
  getConfig: (ctx: Ctx) => FrontmatterViewConfig
): MilkdownPlugin {
  const plugin = $prose((ctx) => {
    const codeMirror = useCrepeFeatures(ctx)
      .get()
      .includes(CrepeFeature.CodeMirror)
    const configSlice = codeMirror ? ctx.use(codeBlockConfig.key) : null

    // Each language is loaded once for the editor, when the first view
    // needs it. A load that fails is not tried again.
    const languages = new Map<string, Promise<LanguageSupport | null>>()
    const loadLanguage = (format: string) => {
      let language = languages.get(format)
      if (!language) {
        language = (async () => {
          const description = LanguageDescription.matchLanguageName(
            configSlice?.get().languages ?? [],
            format,
            false
          )
          if (!description) return null
          return description.support ?? (await description.load())
        })().catch((error: unknown) => {
          console.error(error)
          return null
        })
        languages.set(format, language)
      }
      return language
    }

    const type = frontmatterSchema.type(ctx)
    // The editor reads the options once, when it is created.
    const matterOptions = ctx.get(remarkFrontmatterPlugin.options.key)
    const findIssues = (format: string, text: string) =>
      findFrontmatterIssues(matterOptions, format, text) ?? []
    const fenceOffsets = (format: string, text: string) =>
      findIssues(format, text).flatMap((issue) =>
        issue.kind === 'fence' ? [issue.from] : []
      )

    // The marks of the text that the editor manages, without CodeMirror.
    const fenceMarks = (state: EditorState): DecorationSet => {
      const node = state.doc.firstChild
      if (node?.type !== type) return DecorationSet.empty
      const issues = findIssues(String(node.attrs.format), node.textContent)
      const marks = issues.flatMap((issue) =>
        issue.kind === 'fence'
          ? [Decoration.inline(1 + issue.from, 1 + issue.to, fenceMark)]
          : []
      )
      return DecorationSet.create(state.doc, marks)
    }
    // The views of this editor, and what each node showed last.
    const views = new Set<FrontmatterView>()
    // What the views that went ask to run after the update, with the
    // editor view of each: see `afterUpdate` of `FrontmatterView`. The
    // editor runs them when it updates or makes its plugin views, after
    // its DOM. A task of another editor view is dropped. A task that
    // throws does not stop the tasks after it.
    let tasks: Array<{ view: EditorView; run: () => void }> = []
    const runTasks = (view: EditorView) => {
      const list = tasks
      tasks = []
      const runFrom = (index: number) => {
        const task = list[index]
        if (!task) return
        try {
          if (task.view === view) task.run()
        } finally {
          runFrom(index + 1)
        }
      }
      runFrom(0)
    }
    const memory = new WeakMap<Node, FrontmatterViewMode>()
    const hints = new Map<string, PropertyType>()
    // The view of the node at position 0 now: the frontmatter of the
    // document, when it has one.
    const current = () => {
      for (const view of views) if (view.getPos() === 0) return view
      return null
    }

    // The editor of the plugin, to know whether a composition is going on.
    let editorView: EditorView | null = null
    // The marks that the last read of stale marks gave, for its document.
    let fresh: { doc: Node; set: DecorationSet } | null = null
    const marksOf = (state: EditorState) => {
      const marks = key.getState(state)
      if (!marks?.stale || editorView?.composing !== false) return marks?.set
      // The composition is done: read the marks from the document. This
      // changes no state, and dispatches nothing.
      if (fresh?.doc !== state.doc)
        fresh = { doc: state.doc, set: fenceMarks(state) }
      return fresh.set
    }

    // A caret that comes into the text of the frontmatter while the table
    // shows goes to the table.
    const enterTable = (view: EditorView, prevState: EditorState) => {
      const { selection, doc } = view.state
      if (selection.eq(prevState.selection) || !view.hasFocus()) return
      const first = doc.firstChild
      if (first?.type !== type) return
      if (selection.from < 1 || selection.to > first.nodeSize - 1) return
      current()?.enter()
    }

    return new Plugin<FenceMarks>({
      key,
      // CodeMirror marks its own lines.
      state: configSlice
        ? undefined
        : {
            init: (_, state) => ({ set: fenceMarks(state), stale: false }),
            apply: (tr, prev, _old, state) => {
              // A change in a composition only moves the marks, so that
              // the text of the input method stays as it is. The marks
              // are read again when the composition is done: see
              // `marksOf`, and the next change.
              if (tr.getMeta('composition') != null)
                return tr.docChanged
                  ? { set: prev.set.map(tr.mapping, tr.doc), stale: true }
                  : prev
              if (!tr.docChanged && !prev.stale) return prev
              // Only the first child can be a frontmatter.
              if (!prev.stale && tr.before.firstChild === state.doc.firstChild)
                return prev
              return { set: fenceMarks(state), stale: false }
            },
          },
      view: (view) => {
        editorView = view
        runTasks(view)
        return {
          destroy: () => {
            // The editor is destroyed, or its plugins change. A view that
            // goes with the editor adds no task: see `afterUpdate` below.
            // When the plugins change, the new plugin view runs the tasks
            // of the update.
            editorView = null
            fresh = null
          },
          update: (view, prevState) => {
            for (const frontmatter of views) frontmatter.sync()
            enterTable(view, prevState)
            runTasks(view)
          },
        }
      },
      props: {
        decorations: marksOf,
        nodeViews: {
          [type.name]: (node, view, getPos) => {
            const { texts, defaultView } = getConfig(ctx)
            const frontmatter = new FrontmatterView(node, view, getPos, {
              texts,
              defaultView,
              memory,
              hints,
              findIssues,
              onDestroy: (frontmatter) => views.delete(frontmatter),
              current,
              afterUpdate: (task) => {
                // The plugin view is gone when the editor is destroyed.
                if (editorView) tasks.push({ view: editorView, run: task })
              },
              createCodeView: configSlice
                ? (owner) =>
                    new FrontmatterCodeView(owner.node, view, getPos, {
                      extensions: configSlice.get().extensions,
                      watchExtensions: (onChange) =>
                        configSlice.on(({ extensions }) =>
                          onChange(extensions)
                        ),
                      getHistory: () => ctx.get(editorHistoryCtx),
                      loadLanguage,
                      label: texts.label,
                      fenceOffsets,
                      describedBy: owner.warningId,
                    })
                : null,
              closed: () => !ctx.isInjected(commandsCtx),
              setText: (value) => {
                const command = ctx
                  .get(commandsCtx)
                  .get(setFrontmatterCommand.key)
                // Each change of the table is a step of its own in the
                // history.
                const history = ctx.get(editorHistoryCtx)
                return command({ value })(view.state, (tr) =>
                  view.dispatch(history?.closeGroup(tr) ?? tr)
                )
              },
            })
            views.add(frontmatter)
            return frontmatter
          },
        },
        // A press of the mouse in the body writes the text of the table
        // that is not written first. ProseMirror reads the place of the
        // press before the blur of the field writes it, and the write can
        // move the text. A press with Shift from the table puts the caret
        // at the press. See `beforeBodyPress`. A press in the table or in
        // CodeMirror does not come here: see `stopEvent`.
        handleDOMEvents: {
          mousedown: (_view, event) => {
            current()?.beforeBodyPress(event)
            return false
          },
        },
        // The arrow keys move from the body into the table, or into
        // CodeMirror. The text that the editor manages needs nothing.
        handleKeyDown: (view, event) => {
          const frontmatter = current()
          if (!frontmatter || frontmatter.managesText) return false
          return moveIntoCodeWithArrowKey(
            view,
            event,
            (nodeType) => nodeType === type
          )
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<frontmatterView>',
    group: 'Frontmatter',
  })
}
