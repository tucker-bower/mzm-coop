// Going to the partner from the map (D40, as sotn-coop's D30): L on the map, while a partner
// is linked, in place of Easy Sleep (module/world.c). The host says when a partner is linked
// (COOP_OPT_LINKED), tells the player the first time they open the map, and says why not
// when the partner can't be reached.
import * as G from "../generated/game.ts";

export class GoToPartner {
  notes: string[] = [];
  name = "your partner";
  stats = { went: 0, refused: 0 };
  private hinted = false;
  private wasMap = false;

  event(ev: { type: number; args: number[] }): void {
    if (ev.type !== G.COOP_EV_GO) return;
    if (ev.args[0]) {
      this.stats.went++;
    } else {
      this.stats.refused++;
      this.notes.push(`${cap(this.name)} can't be reached right now (loading, paused or down).`);
    }
  }

  /** Each frame: the game's main mode, and whether a partner is linked. */
  step(mainMode: number, linked: boolean): void {
    const map = mainMode === G.GM_MAP_SCREEN;
    if (map && !this.wasMap && linked && !this.hinted) {
      this.hinted = true;
      this.notes.push(`On the map, L takes you to ${this.name}.`);
    }
    this.wasMap = map;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
