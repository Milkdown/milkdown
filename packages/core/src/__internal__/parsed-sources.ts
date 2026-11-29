import type { Node } from '@milkdown/prose/model'
import type { MarkdownSource } from '@milkdown/transformer'

import { createSlice } from '@milkdown/ctx'

/// The markdown that the documents of one editor stand for.
///
/// It knows the source of each document that was loaded from markdown,
/// and of each top-level node of that document. A node that an edit did
/// not touch is still the same object later, also after an undo, so the
/// nodes of a document lead back to the source they came from, however
/// many loads lie in between. The entries live as long as the nodes do.
export class ParsedSources {
  #sources = new WeakMap<Node, MarkdownSource>()
  #revision = 0
  #quiet = 0

  /// A number that changes whenever a node gets or loses a source. What
  /// was worked out from the sources is good for as long as it stays the
  /// same.
  get revision() {
    return this.#revision
  }

  /// The source of a document, or of a top-level node of a document.
  get = (node: Node): MarkdownSource | undefined => this.#sources.get(node)

  /// Whether the parser should remember what it parses.
  get recording() {
    return this.#quiet === 0
  }

  /// Parse something only to look at the result. What the parser makes
  /// inside `fn` is not remembered.
  quietly = <T>(fn: () => T): T => {
    this.#quiet++
    try {
      return fn()
    } finally {
      this.#quiet--
    }
  }

  /// Remember the source of the document that the parser made from it.
  record = (source: MarkdownSource): void => {
    if (this.recording) this.attach(source.doc, source)
  }

  /// Forget every source, also the ones of documents that an undo could
  /// bring back.
  clear = (): void => {
    this.#sources = new WeakMap()
    this.#revision++
  }

  /// Make a document and its top-level nodes stand for `source`, or for
  /// no source at all.
  attach = (doc: Node, source: MarkdownSource | null): void => {
    const set = (node: Node) => {
      if (source) this.#sources.set(node, source)
      else this.#sources.delete(node)
    }
    set(doc)
    doc.forEach(set)
    this.#revision++
  }
}

/// The sources of this editor. Every editor has an instance of its own:
/// the parser plugin injects a new one, so two editors on a page never see
/// the sources of each other.
export const parsedSourcesCtx = createSlice(
  new ParsedSources(),
  'parsedSources'
)
