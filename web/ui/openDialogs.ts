/** The dialogs on the page, from the first to the one on top. */
export interface OpenDialog {
  /** null: something is going on, and the person has to wait. */
  leave: ((atOnce: boolean) => void) | null;
}
let open: readonly OpenDialog[] = [];
const listeners = new Set<() => void>();
const change = (next: readonly OpenDialog[]) => {
  open = next;
  for (const listener of listeners) listener();
};

export const openDialog = (dialog: OpenDialog) => change([...open, dialog]);
/** As soon as it starts to go away, it no longer counts. */
export const dialogLeft = (dialog: OpenDialog) => {
  if (open.includes(dialog)) change(open.filter((d) => d !== dialog));
};
export const countDialogs = () => open.length;
export function watchDialogs(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Closes those on top until this many are left. False, and all stay, when one of them has to wait. */
export function closeDialogs(left: number, atOnce: boolean) {
  const top = open.slice(left).reverse();
  if (top.some((d) => !d.leave)) return false;
  for (const { leave } of top) leave!(atOnce);
  return true;
}
