// The app's display and loop: one canvas, drawn at a whole multiple of its pixel size,
// and one screen at a time. A screen is an object with update() and draw(); run() returns
// what the screen chose (SOTN Co-op's launcher/ui/screens pattern).
import { Surface } from "./surface.ts";
import { Input, type Action } from "./input.ts";
import type { Art, TitleBackdrop } from "../art.ts";
import type { Stored } from "../settings.ts";
import { AudioOut } from "../play/audio.ts";

export const UI_W = 480;
export const UI_H = 270;

export interface Screen<T> {
  /** Returns a value to leave the screen with it. */
  update(app: App, actions: Action[]): T | undefined;
  draw(app: App, s: Surface): void;
  /** Called every display frame while the screen is up, before update (for games). */
  tick?(app: App): void;
  /** The surface size this screen wants; defaults to the menus' 480x270. */
  size?(): [number, number];
  /** False if the menus' music and backdrop should stop (a game is running). */
  backdrop?: boolean;
}

export class App {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly input: Input;
  readonly art: Art;
  readonly audio: AudioOut;
  settings: Stored;
  backdrop: TitleBackdrop | null = null;
  surface: Surface;
  /** Display frames since the page started: animations key off this. */
  t = 0;
  private toastText = "";
  private toastUntil = 0;

  constructor(canvas: HTMLCanvasElement, art: Art, settings: Stored) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.art = art;
    this.settings = settings;
    this.input = new Input(window);
    this.audio = new AudioOut();
    this.surface = new Surface(UI_W, UI_H, art.font);
    this.input.attachMouse(canvas, (x, y) => {
      const r = canvas.getBoundingClientRect();
      return [Math.floor((x / r.width) * this.surface.w), Math.floor((y / r.height) * this.surface.h)];
    });
    window.addEventListener("resize", () => this.layout());
    this.layout();
  }

  /** Sizes the canvas: the largest whole multiple that fits, or fills the window. */
  layout(): void {
    const s = this.surface;
    if (this.canvas.width !== s.w || this.canvas.height !== s.h) {
      this.canvas.width = s.w;
      this.canvas.height = s.h;
    }
    const fit = Math.min(window.innerWidth / s.w, window.innerHeight / s.h);
    const pixelPerfect = this.settings.player.scale === 0;
    const k = pixelPerfect && fit >= 1 ? Math.floor(fit) : fit;
    this.canvas.style.width = `${Math.floor(s.w * k)}px`;
    this.canvas.style.height = `${Math.floor(s.h * k)}px`;
  }

  toast(text: string, frames = 180): void {
    this.toastText = text;
    this.toastUntil = this.t + frames;
  }

  /** The menus' background: the title screen's space, running, darkened a little. */
  drawBackdrop(s: Surface): void {
    if (this.backdrop) s.blitGame(this.backdrop.video(), 0, 0, s.w, s.h, 0.25);
    else s.clear([4, 6, 20]);
  }

  drawLogo(s: Surface, y: number, scale = 1): void {
    const logo = this.art.logo;
    s.blit(logo, Math.round((s.w - logo.w * scale) / 2), y, scale);
  }

  /** Runs a screen until it returns a value. */
  run<T>(screen: Screen<T>): Promise<T> {
    return new Promise((resolve) => {
      let last = performance.now();
      let acc = 0;
      const FRAME = 1000 / 59.7275;
      const frame = (now: number) => {
        // Step at the GBA's rate whatever the display's: 59.73 times a second.
        acc += Math.min(now - last, 100);
        last = now;
        let steps = 0;
        while (acc >= FRAME && steps < 3) {
          acc -= FRAME;
          steps++;
          this.t++;
          const [w, h] = screen.size?.() ?? [UI_W, UI_H];
          if (w !== this.surface.w || h !== this.surface.h) {
            this.surface = new Surface(w, h, this.art.font);
            this.layout();
          }
          const wantsBackdrop = screen.backdrop !== false;
          if (this.backdrop && wantsBackdrop) {
            this.backdrop.step();
            if (this.settings.player.menuMusic) this.audio.push(0, this.backdrop.game.audio(), this.backdrop.game.audioRate, 0.6);
            else this.backdrop.game.audio();
          }
          screen.tick?.(this);
          const result = screen.update(this, this.input.poll());
          this.input.mouse.clicked = false;
          this.input.mouse.moved = false;
          this.input.mouse.wheel = 0;
          if (result !== undefined) {
            resolve(result);
            return;
          }
        }
        if (steps > 0) {
          screen.draw(this, this.surface);
          if (this.t < this.toastUntil) {
            const s = this.surface, w = s.textWidth(this.toastText) + 16;
            s.panel(Math.round((s.w - w) / 2), s.h - 28, w, 22);
            s.textCentered(this.toastText, s.w / 2, s.h - 25, "hot");
          }
          this.ctx.putImageData(this.surface.image, 0, 0);
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
}
