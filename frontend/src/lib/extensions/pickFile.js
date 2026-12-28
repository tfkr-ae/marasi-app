// The file picker of the Extensions page's +. Its input is on the body, not
// in the page: a project that loads in full while the picker is open
// remounts the page, and the file picked must still be answered.
let input = null;

/** Opens the picker, and calls `onPick(file)` once one is picked. `accept` is the input's. */
export function pickFile(onPick, { accept = "", doc = document } = {}) {
  input?.remove();
  const mine = (input = doc.createElement("input"));
  mine.type = "file";
  mine.accept = accept;
  mine.hidden = true;
  mine.dataset.testid = "extension-file";
  mine.addEventListener("change", () => {
    const file = mine.files?.[0];
    mine.remove();
    if (file) onPick(file);
  });
  doc.body.append(mine);
  mine.click();
}
