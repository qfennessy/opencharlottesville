// Long work in small pieces (pace.mjs runs them a few a frame).
/** The result of work written in steps (a generator whose bare `yield` is a place to stop), done all at once. */
export function finish(steps) {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
