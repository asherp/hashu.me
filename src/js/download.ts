/**
 * The dev wallet (built with HASHU_CHANNEL=dev, served at dev.hashu.io)
 * puts "dev-" in front of every file it saves, so its backups and exports
 * can't overwrite or be mistaken for the released wallet's.
 */
export function channelFileName(
  name: string,
  channel = process.env.HASHU_CHANNEL
): string {
  return channel === "dev" ? `dev-${name}` : name;
}

/** Hand the user `text` as a file named `name`. */
export function downloadText(
  name: string,
  text: string,
  type = "application/json"
): void {
  const url = window.URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.download = channelFileName(name);
  a.href = url;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
