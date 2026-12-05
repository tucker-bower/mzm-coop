// What every screen shares: the version and the title bar.
import type { App } from "../app.ts";
import type { Surface } from "../surface.ts";

export const VERSION = "0.1.0-prototype";

export function title(app: App, s: Surface, text: string): void {
  app.drawBackdrop(s);
  s.textCentered(text, s.w / 2, 10, "title");
  s.fill(s.w / 2 - 90, 28, 180, 1, [56, 176, 232]);
}
