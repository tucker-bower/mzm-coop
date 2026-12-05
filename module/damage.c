/* "Damage taken" (D36): what hits take off Samus's energy, as a share of the game's own.
 *
 * Between frames, a drop in energy since the last one is a hit (an enemy, a projectile, a
 * hazard); nothing else lowers it. We put back the part the setting spares, or take the
 * extra. This runs before Samus's own update, which is where the game sees a hurt Samus
 * at 0 energy and starts her death: so a hit the setting spares doesn't kill her, and one
 * it makes deadly does, the game's own way.
 */
#include "module.h"
#include "macros.h"
#include "gba.h"
#include "globals.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "structs/game_state.h"
#include "structs/samus.h"

void CoopDamageFrame(void) {
    struct CoopState* st = &gCoopState;
    u32 percent = gCoopLink.damageTaken, energy = gEquipment.currentEnergy, last = st->lastEnergy, took, scaled;

    if (gSubGameMode1 != SUB_GAME_MODE_PLAYING || gSamusData.pose == SPOSE_DYING) {
        st->energyKnown = FALSE; /* a room loading, a file loading, a death: not a hit */
        return;
    }
    if (st->energyKnown && energy < last && percent != 100 && percent != 0) {
        took = last - energy;
        scaled = took * percent + st->damageRest;
        st->damageRest = scaled % 100;
        scaled /= 100;
        energy = scaled >= last ? 0 : last - scaled;
        gEquipment.currentEnergy = energy;
    }
    st->lastEnergy = energy;
    st->energyKnown = TRUE;
}
