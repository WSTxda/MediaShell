/**
 * @file cases.mjs
 * @module tests.cases
 *
 * Runs labeled cases of one test sequentially and names the failing case.
 *
 * A matrix inside one test keeps the test budget small without letting an
 * unlabeled assertion hide which input, state, or fixture broke. Every case
 * runs so independent failures cannot conceal one another.
 */

/** Runs named cases in order, collects every failure, and throws once. */
export async function runCases(cases) {
  const failures = [];
  for (const [label, callback] of cases) {
    try {
      await callback();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.push(new Error(`[${label}] ${detail}`, { cause: error }));
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    const details = failures
      .map(({ message }) => `- ${message.replaceAll("\n", "\n  ")}`)
      .join("\n");
    throw new AggregateError(
      failures,
      `${failures.length} labeled cases failed:\n${details}`,
    );
  }
}
