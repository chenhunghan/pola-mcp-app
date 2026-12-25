/** Something the person should hear; the message is written for their assistant. Any other error's text could hold personal data. */
export class Tell extends Error {}

/** The answer wasn't what this program knows. `got` holds only kinds of things, never what they say. `looks`: the names of its fields, for the person who helps with this program. */
export class Unexpected extends Tell {
  constructor(readonly got: string, looks?: string) {
    super(`Polar answered in a way this program doesn't understand (${got}${looks ? `: ${looks}` : ""}). Its interface may have changed. This doesn't mean that there's no data.`);
  }
}
