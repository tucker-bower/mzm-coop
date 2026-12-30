// Sweep: going to the partner from the map (L, D40) between every pair of areas, and while the
// partner is in each awkward state (mid-door, morph ball, riding an elevator, down, paused,
// saving, in a banner), and from awkward places (an elevator, a boss room, Chozodia, the Zero
// Suit, an escape). Each go is watched every frame and clipped.
//   node harness/playthrough/sys_warps.ts [matrix|states|places]...
import { G, Key, warp, playing, AREA, OUTDIR, gear, LATE, pos, room, poseOf, mode, watchedPair, logger, Clip, setEvent, sprites, type Watch } from "./sys_lib.ts";

const { log } = logger("sys_warps");
const which = process.argv.slice(2);
const want = (s: string) => !which.length || which.includes(s);

/** An ordinary room per area: both can stand in it after its first door. */
const ROOM: [number, number][] = [[0, 4], [1, 4], [2, 3], [3, 3], [4, 3], [5, 1], [6, 10]];
const onMap = (g: any) => g.read16(G.gMainGameMode) === G.GM_MAP_SCREEN && g.read8(G.gSubGameModeStage) === G.PAUSE_RUNNING &&
  g.read8(G.gNonGameplayRam + G.PAUSE_STATE) === G.PAUSE_STATE_MAP;
const music = (g: any) => g.read16(G.gMusicInfo + G.MUSIC_TRACK);

const results: { what: string; ok: boolean; note: string }[] = [];
function result(what: string, ok: boolean, note: string): void {
  results.push({ what, ok, note });
  log(`${ok ? "ok  " : "FAIL"} ${what}: ${note}`);
}

/** A opens the map (Start) and waits for it. */
function openMap(w: Watch): boolean {
  w.run(3, Key.Start);
  return w.until(() => onMap(w.p.a.game), 300) >= 0;
}

interface Go { went: boolean; refused: boolean; room: string; dx: number; dy: number; frames: number; settled: boolean; why: string }
/** A presses L on the map (once); returns what happened. `during`: B's keys meanwhile. */
function pressGo(w: Watch, during: (i: number) => number = () => 0, clip?: Clip): Go {
  const A = w.p.a.game, B = w.p.b.game;
  const went0 = w.p.a.go.stats.went, ref0 = w.p.a.go.stats.refused;
  if (clip) w.clipA = clip;
  w.step(Key.L, during(0));
  w.step(0, during(1));
  let f = 0;
  for (; f < 900; f++) {
    if (w.p.a.go.stats.refused > ref0) break;
    if (w.p.a.go.stats.went > went0 && playing(A) && f > 20) break;
    w.step(0, during(f + 2));
  }
  const went = w.p.a.go.stats.went > went0, refused = w.p.a.go.stats.refused > ref0;
  let settled = true, why = "";
  if (went) {
    // Settle: standing (not falling through the room), the room's music, in play.
    const y0 = pos(A).y;
    w.run(90, 0, 0);
    if (!playing(A)) { settled = false; why = `not in play after (${mode(A)})`; }
    if (Math.abs(pos(A).y - y0) > 48) { settled = false; why += ` fell ${pos(A).y - y0 | 0}px`; }
    if (music(A) !== A.read16(G.gCurrentRoomEntry + G.ROOM_ENTRY_MUSIC) && !w.p.b.game.read16(G.gCurrentRoomEntry + G.ROOM_ENTRY_MUSIC))
      why += ` music ${music(A)}`;
  }
  w.clipA = null;
  const a = pos(A), b = pos(B);
  return { went, refused, room: room(A), dx: a.x - b.x, dy: a.y - b.y, frames: f, settled, why };
}

/** Back to the map closed and in play (a refused go leaves it open). */
function closeMap(w: Watch): void {
  if (w.p.a.game.read16(G.gMainGameMode) === G.GM_MAP_SCREEN) {
    w.run(3, Key.Start);
    w.until(() => playing(w.p.a.game), 400);
  }
  w.run(10);
}

async function fresh(): Promise<Watch> {
  const w = await watchedPair({}, undefined, log);
  gear(w.p.a.game, LATE);
  gear(w.p.b.game, LATE);
  return w;
}

/** Both into their rooms; B walks a little, so it has a spot standing there. */
function place(w: Watch, a: [number, number], b: [number, number], bWalk = Key.Right): void {
  for (const g of [w.p.a.game, w.p.b.game]) g.write16(G.gEquipment + G.EQ_CUR_ENERGY, g.read16(G.gEquipment + G.EQ_MAX_ENERGY)); // set-up: full
  warp(w.p.b.game, b[0], b[1], 0xff, () => w.step());
  w.run(40, 0, bWalk);
  w.run(40);
  warp(w.p.a.game, a[0], a[1], 0xff, () => w.step());
  w.run(30);
}

// ---------------------------------------------------------------------------------------------
if (want("matrix")) {
  log("== matrix: A in each area goes to B in each area");
  const w = await fresh();
  for (const [ai, ar] of ROOM.entries()) for (const [bi, br] of ROOM.entries()) {
    const bRoom: [number, number] = ai === bi ? [br[0], ar[1] === 4 ? 5 : 4] : br; // same area: another room
    w.label = `go ${AREA[ai]}->${AREA[bi]}`;
    place(w, ar, bRoom);
    const bAt = room(w.p.b.game);
    if (!openMap(w)) { result(w.label, false, "map never opened"); closeMap(w); continue; }
    const bState = `B pose ${poseOf(w.p.b.game)} ${mode(w.p.b.game)} at ${pos(w.p.b.game).x | 0},${pos(w.p.b.game).y | 0}`;
    const clip = ai === bi || (ai + bi) % 5 === 0 ? new Clip(400) : undefined;
    const g = pressGo(w, () => 0, clip);
    if (clip) clip.sheet(`sys_go_${ai}_${bi}`, 6, 0, 200);
    const ok = g.went && g.room === bAt && Math.abs(g.dx) <= 32 && Math.abs(g.dy) <= 32 && g.settled;
    result(w.label, ok, `${bState}: ${g.went ? "went" : g.refused ? "refused" : "nothing"} to ${g.room} (B in ${bAt}), off by ${g.dx | 0},${g.dy | 0} in ${g.frames}f ${g.why}`);
    closeMap(w);
  }
  w.p.done();
}

// ---------------------------------------------------------------------------------------------
if (want("states")) {
  log("== states: B in an awkward state as A presses L (A in Norfair, B in Brinstar)");
  const cases: { name: string; expect: "go" | "refuse" | "either"; setup: (w: Watch) => void; keys?: (i: number) => number }[] = [
    {
      name: "B in the morph ball, rolled away", expect: "go",
      setup: (w) => { w.run(4, 0, Key.Down); w.run(6); w.run(4, 0, Key.Down); w.run(6); w.run(30, 0, Key.Right); },
    },
    {
      name: "B mid-door (in the door's transition as L is pressed)", expect: "either",
      setup: (w) => {
        // B shoots the right hatch open and walks through; L as B's door transition starts.
        const f = w.until(() => w.p.b.game.read16(G.gSubGameMode1) === G.SUB_GAME_MODE_DOOR_TRANSITION, 600, 0, (i) => Key.Right | (i % 20 < 2 ? Key.B : 0));
        log(`   B in a door transition after ${f}f (${room(w.p.b.game)} ${mode(w.p.b.game)})`);
      },
      keys: () => Key.Right,
    },
    {
      name: "B paused on the map", expect: "refuse",
      setup: (w) => { w.run(3, 0, Key.Start); w.until(() => onMap(w.p.b.game), 300); },
    },
    {
      name: "B down (dying)", expect: "refuse",
      setup: (w) => {
        // Set-up: B low, beside Brinstar 4's Skrees (as save.ts does); the Skree's hit is real.
        w.p.b.game.write16(G.gEquipment + G.EQ_CUR_ENERGY, 1);
        for (let i = 0; i < 900 && w.p.b.game.read16(G.gSubGameMode1) !== G.SUB_GAME_MODE_DYING; i++) {
          w.p.b.game.write16(G.gSamusData + G.SD_X, 39 * 64 + 32);
          w.step();
        }
        w.run(30); // well into the death
      },
    },
  ];
  for (const c of cases) {
    const w = await fresh();
    w.label = `state ${c.name}`;
    place(w, [2, 3], [0, 4], 0);
    if (!openMap(w)) { result(w.label, false, "map never opened"); w.p.done(); continue; }
    c.setup(w);
    const bAt = room(w.p.b.game), bMode = mode(w.p.b.game), bPose = poseOf(w.p.b.game);
    const clip = new Clip(600);
    const g = pressGo(w, c.keys, clip);
    clip.sheet(`sys_state_${c.name.split(" ")[1]}`, 6, 0, 240);
    const landed = g.went && g.room === room(w.p.b.game);
    const ok = c.expect === "go" ? landed && g.settled : c.expect === "refuse" ? g.refused && onMap(w.p.a.game) : (g.refused || (landed && g.settled));
    result(w.label, ok, `B ${bAt} mode ${bMode} pose ${bPose}: ${g.went ? `went to ${g.room} (B now ${room(w.p.b.game)}), off ${g.dx | 0},${g.dy | 0}` : g.refused ? "refused" : "nothing"} ${g.why}`);
    closeMap(w);
    w.run(120);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
}

// ---------------------------------------------------------------------------------------------
if (want("places")) {
  log("== places: going from and to awkward places");
  // Elevator: B rides the Brinstar->Kraid elevator (0:8, platform at block 9) as A presses L.
  {
    const w = await fresh();
    w.label = "B riding an elevator";
    place(w, [2, 3], [0, 8], 0);
    // B walks onto the elevator platform and presses Down.
    w.until(() => Math.abs(pos(w.p.b.game).x - 152) < 3, 300, 0, (i) => (pos(w.p.b.game).x < 152 ? Key.Right : Key.Left));
    w.run(20);
    w.run(10, 0, Key.Down);
    const riding = w.until(() => poseOf(w.p.b.game) === G.SPOSE_USING_AN_ELEVATOR, 120);
    openMap(w);
    const g = pressGo(w);
    result(w.label, riding >= 0 && (g.refused || (g.went && g.settled)), `riding ${riding >= 0} B pose ${poseOf(w.p.b.game)} ${room(w.p.b.game)}: ${g.went ? `went ${g.room}` : g.refused ? "refused" : "nothing"} ${g.why}`);
    closeMap(w);
    // B arrives in Kraid's area; A goes now.
    w.until(() => playing(w.p.b.game) && w.p.b.game.read8(G.gCurrentArea) === 1 && poseOf(w.p.b.game) !== G.SPOSE_USING_AN_ELEVATOR, 1500);
    w.run(60);
    openMap(w);
    const g2 = pressGo(w);
    result("go to B just off an elevator", g2.went && g2.room === room(w.p.b.game) && g2.settled, `B ${room(w.p.b.game)}: ${g2.went ? `went ${g2.room} off ${g2.dx | 0},${g2.dy | 0}` : "refused"} ${g2.why}`);
    // Now A, standing on the elevator platform with B, goes... B goes back to Norfair; A on the platform goes to B.
    closeMap(w);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
  // From the Kraid elevator platform (A on it), to B in Norfair.
  {
    const w = await fresh();
    w.label = "A on an elevator platform goes";
    place(w, [1, 0], [2, 3]);
    w.run(60);
    openMap(w);
    const g = pressGo(w);
    result(w.label, g.went && g.room === room(w.p.b.game) && g.settled, `${g.went ? `went ${g.room}` : "refused"} off ${g.dx | 0},${g.dy | 0} ${g.why}`);
    // And back: B goes to A on the elevator (B's map).
    closeMap(w);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
  // From a boss room after the boss (Kraid's, 1:30, Kraid dead), and into it.
  {
    const w = await fresh();
    for (const g of [w.p.a.game, w.p.b.game]) setEvent(g, G.EVENT_KRAID_KILLED);
    w.label = "A in Kraid's room (beaten) goes to B";
    place(w, [1, 30], [0, 4]);
    openMap(w);
    const g = pressGo(w);
    result(w.label, g.went && g.room === "0:4" && g.settled, `${g.went ? `went ${g.room}` : "refused"} off ${g.dx | 0},${g.dy | 0} ${g.why}`);
    closeMap(w);
    w.label = "A goes to B in Kraid's room (beaten)";
    place(w, [0, 4], [1, 30], Key.Left);
    openMap(w);
    const clip = new Clip(400);
    const g2 = pressGo(w, () => 0, clip);
    clip.sheet("sys_go_into_kraid", 6, 0, 240);
    result(w.label, g2.went && g2.room === "1:30" && g2.settled, `${g2.went ? `went ${g2.room}` : "refused"} off ${g2.dx | 0},${g2.dy | 0} ${g2.why}`);
    closeMap(w);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
  // Into a live boss fight: B in Kraid's room with Kraid alive (the pull brings A in anyway, D35).
  {
    const w = await fresh();
    w.label = "A goes to B in a live boss room";
    warp(w.p.a.game, 2, 3, 0xff, () => w.step());
    w.run(30);
    warp(w.p.b.game, 1, 30, 0xff, () => w.step());
    const pulled = w.until(() => room(w.p.a.game) === "1:30" && playing(w.p.a.game), 900);
    result("B walks into Kraid: A is pulled in", pulled >= 0, `A ${room(w.p.a.game)} after ${pulled}f`);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
  // Chozodia, and the Zero Suit (both suitless; then one suited, one not: refused, #16).
  {
    const w = await fresh();
    w.label = "Chozodia <-> Crateria";
    place(w, [6, 10], [5, 1]);
    openMap(w);
    let g = pressGo(w);
    result("A in Chozodia goes to B in Crateria", g.went && g.room === room(w.p.b.game) && g.settled, `${g.went ? `went ${g.room}` : "refused"} off ${g.dx | 0},${g.dy | 0} ${g.why}`);
    closeMap(w);
    place(w, [5, 1], [6, 12]);
    openMap(w);
    g = pressGo(w);
    result("A in Crateria goes to B in Chozodia", g.went && g.room === room(w.p.b.game) && g.settled, `${g.went ? `went ${g.room}` : "refused"} off ${g.dx | 0},${g.dy | 0} ${g.why}`);
    closeMap(w);
    for (const x of [w.p.a.game, w.p.b.game]) { x.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_SUITLESS); gear(x, { misc: 0, beams: 0 }); }
    w.label = "Zero Suit both";
    place(w, [6, 10], [6, 12]);
    openMap(w);
    const clip = new Clip(400);
    g = pressGo(w, () => 0, clip);
    clip.sheet("sys_go_zero_suit", 6, 0, 240);
    result("Zero Suit: A goes to B (both suitless)", g.went && g.room === room(w.p.b.game) && g.settled, `${g.went ? `went ${g.room}` : "refused"} off ${g.dx | 0},${g.dy | 0} ${g.why}; suits A ${w.p.a.game.read8(G.gEquipment + G.EQ_SUIT_TYPE)} B ${w.p.b.game.read8(G.gEquipment + G.EQ_SUIT_TYPE)}, B ${room(w.p.b.game)} pose ${poseOf(w.p.b.game)} ${mode(w.p.b.game)}`);
    closeMap(w);
    w.p.b.game.write8(G.gEquipment + G.EQ_SUIT_TYPE, G.SUIT_FULLY_POWERED);
    w.run(30);
    place(w, [6, 10], [6, 12]);
    openMap(w);
    g = pressGo(w);
    result("Zero Suit: A suitless, B suited: refused", g.refused && onMap(w.p.a.game), `${g.went ? `went ${g.room}` : g.refused ? "refused" : "nothing"}`);
    closeMap(w);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
  // The escape: both escaping Tourian (timer running), A goes to B in Crateria.
  {
    const w = await fresh();
    for (const g of [w.p.a.game, w.p.b.game]) setEvent(g, G.EVENT_MOTHER_BRAIN_KILLED);
    const startEscape = (g: any) => {
      for (let i = 0; i < G.PARTICLE_SLOTS; i++) {
        const at = G.gParticleEffects + i * G.PARTICLE_SIZE;
        if (g.read8(at + G.PARTICLE_STATUS) & 1) continue;
        g.write8(at + G.PARTICLE_EFFECT, G.PE_ESCAPE); g.write8(at + G.PARTICLE_STAGE, 0); g.write8(at + G.PARTICLE_STATUS, 1);
        return;
      }
    };
    place(w, [4, 3], [5, 1]);
    startEscape(w.p.a.game);
    startEscape(w.p.b.game);
    w.run(30);
    const timer = () => w.p.a.game.read8(G.gCurrentEscapeStatus);
    w.label = "escape go";
    openMap(w);
    const g = pressGo(w);
    result("escaping: A goes to B (another area)", (g.went && g.room === room(w.p.b.game) && g.settled) || g.refused, `${g.went ? `went ${g.room}` : g.refused ? "refused" : "nothing"} off ${g.dx | 0},${g.dy | 0} escape ${timer()} ${g.why}`);
    closeMap(w);
    w.run(60);
    result("escaping: the escape still runs after the go", timer() !== 0, `escape status A ${timer()} B ${w.p.b.game.read8(G.gCurrentEscapeStatus)}`);
    for (const f of w.failures) log(`   watch: ${f.key} ${f.what}`);
    w.p.done();
  }
}

log("\n== summary");
for (const r of results) log(`${r.ok ? "ok  " : "FAIL"} ${r.what}: ${r.note}`);
log(`${results.filter((r) => !r.ok).length} of ${results.length} failed`);
process.exit(0);
