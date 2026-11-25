// Without this, a file dropped outside a drop zone navigates the window to it.
export function installDropGuard(target: Window | Document): () => void {
  const guard = (event: Event) => {
    const types = (event as DragEvent).dataTransfer?.types;
    if (types && Array.from(types).includes("Files")) event.preventDefault();
  };
  target.addEventListener("dragover", guard);
  target.addEventListener("drop", guard);
  return () => {
    target.removeEventListener("dragover", guard);
    target.removeEventListener("drop", guard);
  };
}
