// A play session: one game (solo, online) or two (the couch), each beside its host.
// It's a Screen: the app steps it every frame and draws it.
import type { App, Screen } from "../ui/app.ts";
import type { Surface } from "../ui/surface.ts";
import type { Action, Device } from "../ui/input.ts";
import { List, prompts } from "../ui/widgets.ts";
import { SettingsScreen } from "../ui/screens/settings.ts";
import type { Values } from "../settings.ts";
import { CoopHost, AREA_NAMES } from "../link/host.ts";
import { pump, type Link } from "../link/protocol.ts";
import { buildReport, pngOf, reportName, logLine, gzip, sendReport, mailtoUrl, REPORT_RELAY } from "./report.ts";
import { download } from "./saves.ts";
import { VERSION } from "../ui/screens/common.ts";
import { kvGet, kvSet } from "../rom.ts";

export interface Seat {
  host: CoopHost;
  device: Device;
  /** Where this game's cartridge save is kept. */
  saveKey: string;
  /** Where it was kept before, read if there's nothing at saveKey yet. */
  oldKeys?: string[];
  label: string;
}

/** Savestates for a bug report: one every 5 seconds, the last two kept. */
const HISTORY_EVERY = 300;
const NOTE_MAX = 300;

/** Opens the player's mail app, without leaving the page. */
function openMail(url: string): void {
  if (typeof document === "undefined") return;
  const a = document.createElement("a");
  a.href = url;
  a.click();
}

export type SessionEnd = { kind: "quit" } | { kind: "left"; reason: string };

export interface SessionWorldMenu {
  isHost: boolean;
  hostName?: string;
  worldName?: string;
  onSaveRules?: (rules: Values) => void;
}

export class Session implements Screen<SessionEnd> {
  backdrop = false;
  seats: Seat[];
  links: Link[];
  roomCode: string | null;
  private worldMenu?: SessionWorldMenu;
  private menu: List | null = null;
  private subScreen: SettingsScreen | null = null;
  private lastSave: number[] = [];
  private result: SessionEnd | undefined;
  private fpsT = performance.now();
  private fpsN = 0;
  private fps = 60;
  /** Couch: which game's sound plays (0, 1, or 2 for both). */
  sound = 0;
  /** Each game's savestates from the last 10 seconds, for a bug report (one every 5). */
  private history: { frame: number; states: Uint8Array[] }[] = [];
  private frames = 0;
  /** A bug report taken, waiting for the player's note (null when none is). */
  private report: { name: string; json: string; note: string } | null = null;
  private wasOnline: boolean;

  constructor(seats: Seat[], links: Link[], roomCode: string | null, sound = 0, worldMenu?: SessionWorldMenu) {
    this.seats = seats;
    this.links = links;
    this.roomCode = roomCode;
    this.sound = sound;
    this.worldMenu = worldMenu;
    this.wasOnline = seats.length === 1 && (links.length > 0 || roomCode !== null);
  }

  /** Loads each game's save from this browser. */
  async loadSaves(): Promise<void> {
    for (const seat of this.seats) {
      let data = await kvGet<Uint8Array>(seat.saveKey);
      for (const k of seat.oldKeys ?? []) data ??= await kvGet<Uint8Array>(k);
      if (data) seat.host.game.restoreSaveData(new Uint8Array(data));
      this.lastSave.push(checksum(seat.host.game.saveData()));
    }
  }

  size(): [number, number] {
    if (this.subScreen) return [480, 270];
    if (this.seats.length === 1) return [240, 160];
    return this.stacked ? [240, 320] : [480, 160];
  }

  private stacked = false;

  setLayout(stacked: boolean): void {
    this.stacked = stacked;
  }

  tick(app: App): void {
    const paused = this.menu !== null || this.subScreen !== null;
    for (const seat of this.seats) {
      // The co-op menu never pauses the game itself: online, the partner plays on.
      const keys = paused || this.report ? 0 : app.input.gbaKeys(seat.device, app.settings.controls);
      seat.host.predict = app.settings.player.predict !== 0;
      seat.host.partnerSounds = (app.settings.player.partnerSounds ?? 1) !== 0 && !(this.seats.length > 1 && this.sound === 2);
      seat.host.step(keys);
    }
    for (const l of this.links) pump(l);
    if (++this.frames % HISTORY_EVERY === 0) {
      this.history.push({ frame: this.frames, states: this.seats.map((seat) => seat.host.game.saveState()) });
      if (this.history.length > 2) this.history.shift();
    }
    this.seats.forEach((seat, i) => {
      const audio = seat.host.game.audio();
      const audible = this.seats.length === 1 || this.sound === 2 || this.sound === i;
      if (audible) app.audio.push(10 + i, audio, seat.host.game.audioRate, this.sound === 2 ? 0.6 : 1);
    });
    // Saves are kept in the browser: at once after a save at a station (or the partner's),
    // and otherwise when they change, every ten seconds.
    const saved = this.seats.some((seat) => seat.host.jointSave.saveNow);
    if (saved || app.t % 600 === 0) {
      for (const seat of this.seats) seat.host.jointSave.saveNow = false;
      void this.writeSaves();
    }
    this.fpsN++;
    const now = performance.now();
    if (now - this.fpsT >= 1000) {
      this.fps = (this.fpsN * 1000) / (now - this.fpsT);
      this.fpsN = 0;
      this.fpsT = now;
    }
  }

  async writeSaves(): Promise<void> {
    await Promise.all(this.seats.map(async (seat, i) => {
      const data = seat.host.game.saveData();
      const c = checksum(data);
      if (c !== this.lastSave[i]) {
        if (await kvSet(seat.saveKey, data)) this.lastSave[i] = c;
      }
    }));
  }

  partnerLeft(reason: string): void {
    if (!this.links.length) return;
    for (const l of this.links) l.onClose = () => {};
    this.links = [];
    for (const s of this.seats) s.host.link = null;
    this.result = undefined;
    this.leftReason = reason;
  }

  leftReason: string | null = null;

  /** Takes a bug report (F9, or the co-op menu), and asks for a note: report.ts. */
  takeReport(app: App): void {
    const mode = this.seats.length > 1 ? "couch" : this.wasOnline ? "online" : "solo";
    const seats = this.seats.map((seat, i) => ({
      ...seat,
      earlier: this.history.map((h) => ({ framesAgo: this.frames - h.frame, state: h.states[i] })),
    }));
    const json = buildReport(seats, app.settings, VERSION, mode, pngOf);
    this.report = { name: reportName(), json, note: "" };
    this.menu = null;
    app.input.typed.splice(0);
    logLine(`report taken: ${this.report.name}`);
  }

  /** Sends the report: saved to downloads, and emailed (or the mail app opened for it). */
  private async sendReport(app: App, r: { name: string; json: string; note: string }): Promise<void> {
    const json = r.note ? r.json.replace(/"what": ""/, () => `"what": ${JSON.stringify(r.note)}`) : r.json;
    let gz: Uint8Array;
    try {
      gz = await gzip(json);
    } catch (e) {
      logLine(`report: gzip failed: ${String(e)}`);
      app.toast("Couldn't pack the bug report.", 360);
      return;
    }
    download(`${r.name}.json.gz`, gz);
    if (!REPORT_RELAY) {
      app.toast("Bug report saved. Please email it to us: your mail app is opening.", 420);
      openMail(mailtoUrl(r.name, VERSION, r.note));
      return;
    }
    app.toast("Sending the bug report...", 600);
    const error = await sendReport(r.name, VERSION, r.note, gz);
    logLine(`report ${r.name}: ${error ?? "sent"}`);
    if (!error) app.toast("Bug report sent. Thank you!", 300);
    else {
      app.toast(`Not sent (${error}). It's in your downloads: please email it to us.`, 480);
      openMail(mailtoUrl(r.name, VERSION, r.note));
    }
  }

  /** The note box: typed, Enter (or A) sends, Esc (or B) sends with no note. */
  private updateReport(app: App, actions: Action[]): void {
    const r = this.report!;
    app.input.textMode = true;
    let done = false;
    for (const ch of app.input.typed.splice(0)) {
      if (ch === "\n") done = true;
      else if (ch === "\b") r.note = r.note.slice(0, -1);
      else if (r.note.length < NOTE_MAX && ch.length === 1 && ch >= " ") r.note += ch;
    }
    if (actions.includes("ok") || actions.includes("back") || app.input.takeMenuPress()) done = true;
    if (!done) return;
    app.input.textMode = false;
    this.report = null;
    void this.sendReport(app, r);
  }

  update(app: App, actions: Action[]): SessionEnd | undefined {
    for (const seat of this.seats) {
      const note = seat.host.notes.shift();
      if (note) {
        logLine(`${seat.label}: ${note}`);
        app.toast(this.seats.length > 1 ? `${seat.label}: ${note}` : note, 240);
      }
    }
    if (this.report) {
      this.updateReport(app, actions);
      return this.result;
    }
    if (app.input.pressed("F9")) this.takeReport(app);
    if (this.seats.length > 1 && app.input.pressed("F1")) {
      this.sound = (this.sound + 1) % 3;
      app.toast(`Sound: ${["Player 1", "Player 2", "Both"][this.sound]}`, 120);
    }
    if (this.leftReason) {
      logLine(`link: ${this.leftReason}`);
      app.toast(`${this.leftReason} You're playing on solo.`, 300);
      this.leftReason = null;
    }
    if (this.subScreen) {
      const done = this.subScreen.update(app, actions);
      if (done !== undefined) {
        this.subScreen = null;
        if (this.worldMenu?.isHost) {
          const rules = { ...this.seats[0].host.rules };
          for (const seat of this.seats) seat.host.rules = { ...rules };
          for (const l of this.links) l.sendReliable({ t: "rules", rules });
          this.worldMenu.onSaveRules?.(rules);
        }
      }
      return this.result;
    }
    if (app.input.takeMenuPress()) {
      if (this.menu) this.menu = null;
      else this.openMenu();
      return undefined;
    }
    if (this.menu) {
      const menu = this.menu;
      const ev = menu.update(app, actions);
      if (ev?.kind === "back") this.menu = null;
      if (ev?.kind === "ok") {
        const id = menu.items[ev.index].id;
        if (id === "resume") this.menu = null;
        else if (id === "world") {
          this.menu = null;
          const wm = this.worldMenu;
          this.subScreen = new SettingsScreen(app, "world", {
            values: this.seats[0].host.rules,
            readOnlyBy: wm && !wm.isHost ? (wm.hostName ?? "Host") : undefined,
            subtitle: wm?.worldName,
          });
        } else if (id === "code" && this.roomCode) {
          void navigator.clipboard?.writeText(this.roomCode).catch(() => {});
          app.toast(app.settings.player.streamer ? "Room code copied." : `Room code ${this.roomCode} copied.`);
        } else if (id === "sound") {
          this.sound = (this.sound + 1) % 3;
          this.openMenu();
        } else if (id === "report") {
          this.takeReport(app);
        } else if (id === "layout") {
          this.stacked = !this.stacked;
          this.menu = null;
        } else if (id === "quit") {
          this.writeSaves();
          for (const l of this.links) l.close("quit");
          return { kind: "quit" };
        }
      }
    }
    if (actions.includes("menu") && !this.menu) this.openMenu();
    return this.result;
  }

  private openMenu(): void {
    const items = [{ label: "Resume", id: "resume" }];
    if (this.worldMenu) {
      items.push({ label: this.worldMenu.isHost ? "World settings" : "World settings (view)", id: "world" });
    }
    if (this.roomCode) items.push({ label: "Copy room code", id: "code" });
    if (this.seats.length > 1) {
      items.push({ label: `Sound: ${["Player 1", "Player 2", "Both"][this.sound]}`, id: "sound" });
      items.push({ label: this.stacked ? "Side by side" : "Stacked", id: "layout" });
    }
    items.push({ label: "Send a bug report (F9)", id: "report" });
    items.push({ label: "Quit to menu", id: "quit" });
    const [w, h] = this.size();
    this.menu = new List(items, Math.round(w / 2 - 80), Math.round(h / 2 - (items.length * List.ROW) / 2 - 4), 160, items.length);
  }

  draw(app: App, s: Surface): void {
    if (this.subScreen) {
      this.subScreen.draw(app, s);
      return;
    }
    const [w] = this.size();
    this.seats.forEach((seat, i) => {
      const ox = this.stacked ? 0 : i * 240, oy = this.stacked ? i * 160 : 0;
      s.blitGame(seat.host.game.video(), ox, oy, 240, 160, this.menu ? 0.45 : 0);
      this.drawFinder(s, seat, ox, oy);
      if (seat.host.together.held) {
        // The game is held for the partner (D35): say so, or it looks frozen.
        const t = `WAITING FOR ${(seat.host.partner?.name ?? "your partner").toUpperCase()}…`;
        const tw = s.textWidth(t);
        s.fill(ox + 120 - tw / 2 - 6, oy + 4, tw + 12, 16, [0, 0, 0], 0.65);
        s.text(t, ox + 120 - tw / 2, oy + 4, "title");
      }
    });
    if (this.seats.length === 2 && !this.stacked) s.fill(239, 0, 2, 160, [0, 0, 0]);
    if (app.settings.player.showFps) {
      const h = this.seats[0].host;
      const t = `${this.fps.toFixed(0)} FPS${h.link ? ` ${h.rttMs.toFixed(0)} MS` : ""}`;
      s.fill(w - s.textWidth(t) - 6, 0, s.textWidth(t) + 6, 16, [0, 0, 0], 0.6);
      s.textRight(t, w - 3, 0, "dim");
    }
    if (this.menu) {
      this.menu.draw(app, s);
      prompts(s, app.input.promptDevice, [["ok", "Confirm"], ["back", "Close"]]);
    }
    if (this.report) this.drawReport(app, s, w);
  }

  /** The note box over the games, while a bug report waits for one. */
  private drawReport(app: App, s: Surface, w: number): void {
    const r = this.report!;
    s.fill(0, 36, w, 76, [0, 0, 0], 0.8);
    s.textCentered("BUG REPORT TAKEN", w / 2, 40, "title");
    s.textCentered("What went wrong? Type it, or skip.", w / 2, 58, "dim");
    let shown = r.note;
    while (shown && s.textWidth(shown + "_") > w - 16) shown = shown.slice(1);
    s.text(shown + (app.t % 40 < 20 ? "_" : " "), 8, 74, "hot");
    s.textCentered("Enter, Esc or a button: send", w / 2, 92, "dim");
  }

  /** Where the partner is, when they're not on this screen (adventure setting "Partner finder"). */
  private drawFinder(s: Surface, seat: Seat, ox: number, oy: number): void {
    const host = seat.host;
    const p = host.partnerPresence;
    if (!p || !host.rules.partnerHud) return;
    const me = host.self();
    if (!me.valid) return;
    const name = (host.partner?.name ?? "Partner").toUpperCase();
    if (p.area !== me.area || p.room !== me.room) {
      const where = p.area !== me.area ? AREA_NAMES[p.area] ?? "Somewhere" : "Nearby room";
      const t = `${name}: ${where}`;
      const tw = s.textWidth(t);
      s.fill(ox + 240 - tw - 8, oy + 144, tw + 8, 16, [0, 0, 0], 0.55);
      s.text(t, ox + 240 - tw - 4, oy + 144, p.area !== me.area ? "dim" : "title");
      return;
    }
    // Same room: an arrow at the screen's edge while they're out of view.
    const x = (p.x - me.camX) / 4, y = (p.y - me.camY) / 4;
    if (x >= 0 && x < 240 && y >= 0 && y < 160) return;
    const cx = Math.max(6, Math.min(234, x)), cy = Math.max(6, Math.min(150, y - 16));
    const t = x < 0 ? "◀" : x >= 240 ? "▶" : y < 0 ? "▲" : "▼";
    s.text(t, ox + cx - 3, oy + cy - 8, "hot");
  }
}

function checksum(d: Uint8Array): number {
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)), 16777619);
  return h >>> 0;
}
