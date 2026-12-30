export class MilkdownError extends Error {
  /// The code of the error. It is a value of `ErrorCode`, or a code that
  /// a plugin gives to an error of its own.
  public readonly code: string
  public override cause?: unknown
  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'MilkdownError'
    this.code = code
    if (options?.cause !== undefined) {
      this.cause = options.cause
    }
  }
}
