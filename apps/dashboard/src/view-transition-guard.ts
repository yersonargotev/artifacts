/**
 * Chrome skips a page's incoming view transition when its paint-holding timeout clears the previous page before the new one is revealed.
 * On a slow CPU the skip lands before any script of the page runs, so no script can reach the transition, and its rejected `ready` surfaces as an unhandled rejection.
 * The panel claims that one rejection from the first script in the head, which runs before Chrome reports it.
 */
export const viewTransitionGuard = "addEventListener('unhandledrejection', (event) => { if (event.reason?.message === 'Transition was aborted because of invalid state. Page already revealed') event.preventDefault(); });";
