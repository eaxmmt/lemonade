/** What went wrong, without what Electron and JavaScript put in front. */
export function describeError(cause: unknown): string {
  return String(cause).replace(/^(.*Error invoking remote method '\w+': )?(Error: )?/, '')
}
