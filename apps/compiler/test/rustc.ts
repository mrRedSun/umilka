/** Lines as rustc 1.100.1 prints them with `--error-format json`. */
const line = (level: string, message: string, code: string | undefined, spans: ReadonlyArray<unknown>) =>
  JSON.stringify({
    $message_type: "diagnostic",
    message,
    code: code === undefined ? null : { code, explanation: "long text" },
    level,
    spans,
    children: [],
    rendered: `${level}: ${message}`,
  })

export const placed = (level: string, message: string, code?: string, file = "main.rs") =>
  line(level, message, code, [
    { file_name: file, line_start: 1, line_end: 1, column_start: 1, column_end: 2, is_primary: false },
    { file_name: file, line_start: 2, line_end: 2, column_start: 5, column_end: 9, is_primary: true },
  ])

export const unplaced = (level: string, message: string) => line(level, message, undefined, [])
