const NOTICE = "casa-notice";

/** Something to tell after the page has opened again. */
export function leaveNotice(text: string) {
  try {
    sessionStorage.setItem(NOTICE, text);
  } catch {
    /* the house is there all the same */
  }
}
export function takeNotice() {
  try {
    const text = sessionStorage.getItem(NOTICE);
    sessionStorage.removeItem(NOTICE);
    return text;
  } catch {
    return null;
  }
}
