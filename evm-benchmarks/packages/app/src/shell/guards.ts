/** Open Modals, oldest first; only the last one handles Escape. */
export const isTop = <T>(stack: readonly T[], t: T) => stack[stack.length - 1] === t
/** A late "close the drawer" (after a Remove) applies only while the selection is still that key. */
export const stillSel = (cur: string | undefined, key: string) => cur?.toLowerCase() === key.toLowerCase()
