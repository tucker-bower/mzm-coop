// The first visit: drop your ROM. Later visits take it from IndexedDB. It never leaves
// this browser (AGENTS.md).
import { identify, kvGet, kvSet } from "../rom.ts";

const $ = (id: string) => document.getElementById(id)!;
const NOTE = { retail: "Metroid Zero Mission (USA)", other: "Zero Mission (USA), randomized or modified" };

export async function getRom(): Promise<{ rom: Uint8Array; note: string }> {
  const stored = await kvGet<Uint8Array>("rom");
  if (stored) {
    const rom = new Uint8Array(stored);
    const id = await identify(rom);
    if (id.kind !== "wrong") return { rom, note: id.kind === "retail" ? NOTE.retail : NOTE.other };
  }
  const drop = $("drop");
  const msg = $("drop-msg");
  drop.hidden = false;
  return new Promise((resolve) => {
    const take = async (file: File) => {
      msg.textContent = "Checking…";
      const rom = new Uint8Array(await file.arrayBuffer());
      const id = await identify(rom);
      if (id.kind === "wrong") {
        msg.textContent = id.message;
        drop.classList.add("bad");
        return;
      }
      await kvSet("rom", rom);
      drop.hidden = true;
      resolve({ rom, note: id.kind === "retail" ? NOTE.retail : NOTE.other });
    };
    const input = $("file") as HTMLInputElement;
    input.onchange = () => input.files?.[0] && void take(input.files[0]);
    window.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    window.addEventListener("dragleave", () => drop.classList.remove("over"));
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      const f = e.dataTransfer?.files?.[0];
      if (f) void take(f);
    });
  });
}
