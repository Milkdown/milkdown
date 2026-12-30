export class MilkdownError extends Error {
  /// The code of the error. It is a value of `ErrorCode`, or a code that
  /// a plugin gives to an error of its own.
  public readonly code: string
  /// The name of the thing that the error is about, such as a slice, a
  /// timer or a registry, when the error is about one.
  public readonly subject?: string
  public override cause?: unknown
  constructor(
    code: string,
    message: string,
    options?: { cause?: unknown; subject?: string }
  ) {
    super(message, options)
    this.name = 'MilkdownError'
    this.code = code
    if (options?.subject !== undefined) {
      this.subject = options.subject
    }
    if (options?.cause !== undefined) {
      this.cause = options.cause
    }
  }
}
