/** Hand the user `text` as a file named `name`. */
export function downloadText(
  name: string,
  text: string,
  type = "application/json"
): void {
  const url = window.URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.download = name;
  a.href = url;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
