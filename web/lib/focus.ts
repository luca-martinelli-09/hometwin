/** What was pressed is about to go away with its row: the focus passes to the next button, or to the one before. */
export function passFocus(target: EventTarget | null) {
  const pressed = target as HTMLElement,
    row = pressed.closest("li") ?? pressed.parentElement!,
    around = pressed.closest("dialog, aside")!,
    others = [...around.querySelectorAll<HTMLElement>("button, a[href], m3e-button, m3e-icon-button")].filter(
      (b) => !row.contains(b) && !b.matches(":disabled, [disabled]") && b.checkVisibility(),
    ),
    next = others.find((b) => row.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  (next ?? others.at(-1))?.focus();
}
