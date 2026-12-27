import {
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
  type StreamParser,
} from '@codemirror/language'
import { Prec } from '@codemirror/state'

import { createSemanticHighlight } from './semantic'

// The first word of a diagram tells its type.
const diagramType =
  /^(?:flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|mindmap|timeline|zenuml|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|kanban|architecture(?:-beta)?|radar(?:-beta)?|treemap(?:-beta)?)\b/

const keyword =
  /^(?:subgraph|end|direction|participant|actor|loop|alt|else|opt|par|and|critical|break|rect|note|over|left of|right of|activate|deactivate|autonumber|title|section|class|state|style|classDef|linkStyle|click|accTitle|accDescr|dateFormat|axisFormat|excludes|includes|todayMarker)\b/

// The links and arrows, such as `-->`, `==>`, `-.->`, `<|--`, `->>`
// and `--x`.
const arrow = /^(?:<\||[<*o}{|])?(?:[-=.]{2,}|-(?=[>x)]))[>x)|{}]*>?/

const parser: StreamParser<unknown> = {
  name: 'mermaid',
  token(stream) {
    if (stream.eatSpace()) return null
    if (stream.match('%%')) {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.match(/^"[^"]*"?/)) return 'string'
    if (stream.match(arrow)) return 'operator'
    if (stream.match(diagramType)) return 'keyword'
    if (stream.match(keyword)) return 'keyword'
    if (stream.match(/^\d+(?:\.\d+)?\b/)) return 'number'
    if (stream.match(/^\w+/)) return 'variableName'
    if (stream.match(/^[[\](){}]/)) return 'bracket'
    stream.next()
    return null
  },
  languageData: {
    commentTokens: { line: '%%' },
  },
}

/// Make the language of a mermaid code block in CodeMirror. It lets the
/// language picker list Mermaid. The language service of Mermaid
/// highlights the block. Until it is loaded, the stream parser
/// highlights the comments, the keywords and the arrows.
///
/// Each editor makes its own language, because the language holds the
/// language service of the editor.
export function createMermaidLanguage(): LanguageDescription {
  const semanticHighlight = createSemanticHighlight()
  return LanguageDescription.of({
    name: 'Mermaid',
    load: () =>
      Promise.resolve(
        new LanguageSupport(StreamLanguage.define(parser), [
          Prec.highest(semanticHighlight),
        ])
      ),
  })
}
