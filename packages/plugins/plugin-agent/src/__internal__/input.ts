import type { JSONSchema } from '../types'

/// The checks of a tool input against the schema of the tool. The checks
/// are hand-written and know only the keywords that the tools use.
///
/// The rules:
///
/// - The input must be a JSON object. `undefined` and `null` count as an
///   empty object, because some hosts send no input for a tool without
///   required properties.
/// - A property that is not in the schema is an error. A model that
///   writes `maxChars` for `max_chars` gets a message, not a silent
///   default.
/// - A property with the value `null` or `undefined` counts as a
///   missing property. This rule is the same for a required and an
///   optional property. Some models send `null` for an optional property.
/// - The length of a string counts Unicode code points, as JSON Schema
///   does, not UTF-16 code units.
/// - A value of the wrong type, or out of its range, is an error.

/// The result of a check. `error` is a message for the model.
export type InputCheck<T> =
  | { ok: true; value: T }
  | { ok: false; error: string }

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'string') return `the string ${JSON.stringify(value)}`
  if (typeof value === 'object') return 'an object'
  return `${typeof value} ${String(value)}`
}

/// Check that `input` is an object with only the properties of `schema`.
/// Returns the object without the properties that are `null` or
/// `undefined`.
export function checkObject(
  raw: unknown,
  schema: JSONSchema
): InputCheck<Record<string, unknown>> {
  const input = raw ?? {}
  if (typeof input !== 'object' || Array.isArray(input))
    return {
      ok: false,
      error: `The input must be a JSON object. Got ${describe(input)}.`,
    }

  const known = Object.keys(schema.properties ?? {})
  const value: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(input)) {
    if (!known.includes(key)) {
      const list = known.length > 0 ? known.join(', ') : 'none'
      return {
        ok: false,
        error: `The input has the unknown property "${key}". The known properties are: ${list}.`,
      }
    }
    if (item !== null && item !== undefined) value[key] = item
  }

  for (const key of schema.required ?? []) {
    if (!(key in value))
      return {
        ok: false,
        error: `The input must have the property "${key}".`,
      }
  }

  return { ok: true, value }
}

/// The number of Unicode code points in `value`. A surrogate pair is one
/// code point. A lone surrogate is also one code point.
function codePoints(value: string): number {
  const pairs = value.match(/[\ud800-\udbff][\udc00-\udfff]/g)
  return value.length - (pairs?.length ?? 0)
}

/// Check an optional string property. `minLength` and `maxLength` come
/// from the schema of the property and count code points.
export function checkString(
  input: Record<string, unknown>,
  key: string,
  schema: JSONSchema
): InputCheck<string | undefined> {
  const value = input[key]
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string')
    return {
      ok: false,
      error: `"${key}" must be a string. Got ${describe(value)}.`,
    }
  const { minLength = 0, maxLength = Infinity } = schema
  const length = codePoints(value)
  if (length < minLength)
    return {
      ok: false,
      error: `"${key}" must have at least ${minLength} character${minLength === 1 ? '' : 's'}.`,
    }
  if (length > maxLength)
    return {
      ok: false,
      error: `"${key}" must have at most ${maxLength} characters. It has ${length}.`,
    }
  return { ok: true, value }
}

/// Check an optional integer property. `minimum` and `maximum` come from
/// the schema of the property.
export function checkInteger(
  input: Record<string, unknown>,
  key: string,
  schema: JSONSchema
): InputCheck<number | undefined> {
  const value = input[key]
  if (value === undefined) return { ok: true, value: undefined }
  const { minimum = -Infinity, maximum = Infinity } = schema
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  )
    return {
      ok: false,
      error: `"${key}" must be an integer from ${minimum} to ${maximum}. Got ${describe(value)}.`,
    }
  return { ok: true, value }
}

/// Check an optional boolean property.
export function checkBoolean(
  input: Record<string, unknown>,
  key: string
): InputCheck<boolean | undefined> {
  const value = input[key]
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'boolean')
    return {
      ok: false,
      error: `"${key}" must be true or false. Got ${describe(value)}.`,
    }
  return { ok: true, value }
}
