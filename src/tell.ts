/** Something the person should hear; the message is written for their assistant. Any other error's text could hold personal data. */
export class Tell extends Error {}

/** One request brought nothing that can be used. Another one may, so it isn't a pause and not about the sign-in */
export class Failed extends Tell {}

/** The answer wasn't what this program knows. `got` holds only kinds of things, never what they say. `looks`: the names of its fields, for the person who helps with this program. */
export class Unexpected extends Failed {
  constructor(
    readonly got: string,
    looks?: string,
    readonly status?: number,
  ) {
    super(`Polar answered in a way this program doesn't understand (${got}${looks ? `: ${looks}` : ""}). Its interface may have changed. This doesn't mean that there's no data.`);
  }
}
