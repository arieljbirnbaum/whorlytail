import iconsSprite from "./icons.svg?raw";

export function mountIconSprite(document: Document): void {
  if (document.getElementById("wt-icon-sprite") !== null) return;
  const host = document.createElement("div");
  host.id = "wt-icon-sprite";
  host.hidden = true;
  host.innerHTML = iconsSprite;
  document.body.append(host);
}
