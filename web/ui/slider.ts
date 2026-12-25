/** The library keeps every touch for itself: this way a vertical swipe scrolls the list, and the slider lets go. */
const swipe = new CSSStyleSheet();
swipe.replaceSync("* { touch-action: pan-y !important }");
export const letScroll = (e: Element | null) => void e?.shadowRoot?.adoptedStyleSheets.push(swipe);
