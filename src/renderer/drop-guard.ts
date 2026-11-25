// Without this, a file dropped outside a drop zone navigates the window to it.
export function installDropGuard(target: Window | Document): () => void {
  const guard = (event: Event) => {
    const { dataTransfer } = event as DragEvent;
    if (!dataTransfer || !Array.from(dataTransfer.types).includes("Files"))
      return;
    event.preventDefault();
    const inZone =
      event.target instanceof Element &&
      event.target.closest("[data-drop-zone]") !== null;
    if (event.type === "dragover" && !inZone) dataTransfer.dropEffect = "none";
  };
  target.addEventListener("dragover", guard);
  target.addEventListener("drop", guard);
  return () => {
    target.removeEventListener("dragover", guard);
    target.removeEventListener("drop", guard);
  };
}
