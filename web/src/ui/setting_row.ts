// A setting as a row of the settings list (screens/settings.ts): its value, help and tag.
import type { Item } from "./widgets.ts";
import { describe, type SettingDef } from "../settings.ts";

/** Shown for a setting that's always on (SettingDef.always). */
export const ALWAYS_ON = "Always on";

/** The row for one setting. `readOnlyBy` names the host whose World settings these are. */
export function settingRow(d: SettingDef, value: number, readOnlyBy?: string): Item {
  const note = d.always ? " Always on in co-op: it isn't a switch yet." : d.live ? "" : " (Coming in a later milestone.)";
  return {
    label: d.label,
    value: d.always ? ALWAYS_ON : describe(d, value),
    help: readOnlyBy ? `${d.help} (Controlled by ${readOnlyBy}.)` : d.help + note,
    tag: d.live ? undefined : "SOON",
    disabled: !d.live,
    fixed: Boolean(readOnlyBy) || d.always,
    id: d.id,
  };
}
