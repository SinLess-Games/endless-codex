/** Node-only module stand-in for importing the Worker entry point in Vitest.
 * Durable Object behavior must be tested in the Workers runtime, not here. */
export class DurableObject<Env> {
  constructor(
    protected ctx: unknown,
    protected env: Env,
  ) {}
}
