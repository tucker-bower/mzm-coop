// The first visit: drop your ROM. Later visits take it from IndexedDB. It never leaves
// this browser (AGENTS.md).
import { identify, kvGet, kvSet } from "../rom.ts";

const $ = (id: string) => document.getElementById(id)!;
const NOTE = { retail: "Metroid Zero Mission (USA)", other: "Zero Mission (USA), randomized or modified" };

/** `invited`: opened from a join link. `prompt`: skip IndexedDB and show this message. */
export async function getRom(invited = false, prompt?: string): Promise<{ rom: Uint8Array; note: string }> {
  if (!prompt) {
    const stored = await kvGet<Uint8Array>("rom");
    if (stored) {
      const rom = new Uint8Array(stored);
      const id = await identify(rom);
      if (id.kind !== "wrong") return { rom, note: id.kind === "retail" ? NOTE.retail : NOTE.other };
    }
  }
  const drop = $("drop");
  const msg = $("drop-msg");
  if (prompt) {
    msg.textContent = prompt;
    drop.classList.add("bad");
  } else if (invited) {
    msg.textContent = "Your partner invited you. Drop your ROM and you'll join their room.";
  }
  drop.hidden = false;
  return new Promise((resolve) => {
    const input = $("file") as HTMLInputElement;
    const onOver = (e: DragEvent) => {
      e.preventDefault();
      drop.classList.add("over");
    };
    const onLeave = () => drop.classList.remove("over");
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      drop.classList.remove("over");
      const f = e.dataTransfer?.files?.[0];
      if (f) void take(f);
    };
    const cleanup = () => {
      input.onchange = null;
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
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
      drop.classList.remove("bad");
      drop.hidden = true;
      cleanup();
      resolve({ rom, note: id.kind === "retail" ? NOTE.retail : NOTE.other });
    };
    input.onchange = () => input.files?.[0] && void take(input.files[0]);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
  });
}
