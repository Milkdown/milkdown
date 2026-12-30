# @milkdown/transformer

Transformer APIs are used to transform between the editor's prosemirror state and the markdown AST.
In most cases, you don't need to use these APIs directly.
You only need to learn how to use the
[ParserState](#class-parserstate-extends-stack) and [SerializerState](#class-serializerstate-extends-stack)
when writing syntax plugins.

## Parser

@ParserState

@Parser
@ParseResult
@NodeParserSpec
@MarkParserSpec

## Serializer

@SerializerState

@Serializer
@SerializedDocument
@SerializedSegments
@remarkSegments
@NodeSerializerSpec
@MarkSerializerSpec

## Source

@MarkdownSource
@SourceLayout
@SourceBlock
@DetachedSource

@recordDetachedSource
@DetachedSourceRecord
@SourceUse

@preserveSource
@PreserveSourceOptions

@ParsedSources

@createDocumentSerializer
@DocumentSerializerOptions
@DocumentSerializer
@MarkdownSourceState

---

## Schema

@NodeSchema
@MarkSchema

## Remark

@createRemark
@createRemarkStringifyOptions
@RemarkStringifyOptions

## Utility Types

@RemarkPlugin
@RemarkParser
@MarkdownNode

## Stack

@Stack
@StackElement
