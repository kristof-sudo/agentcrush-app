/**
 * Works around a memory leak in Next.js 16.5.3 (Node 22), measured on agent pages on 28 December 2026.
 *
 * At the end of every page, React aborts the page's leftovers with a new Error. Until someone reads its stack, an
 * Error keeps the objects it was created in, here a timer that is linked to the timers of other visits. When visits
 * overlap, finished pages keep each other in memory until the site runs out of it. Reading the stack turns it into
 * text and lets go of those objects.
 *
 * To see if it's still needed after a Next.js update: load a few thousand agent pages, six at a time, without it.
 */
export function releaseAbortStacks(Controller = globalThis.AbortController) {
  const { abort } = Controller.prototype
  Controller.prototype.abort = function (...args) {
    if (args[0] instanceof Error) void args[0].stack
    return abort.apply(this, args)
  }
}
