/* Game facts the host may READ, exported for web/src/generated/game.ts (tools/gen_game.ts).
 * Never linked into the module. Addresses come from the decompilation's symbols; these
 * are the struct offsets and constants that go with them, so TypeScript never hand-copies
 * a layout. Writes to game state go through the module's commands, not these. */
#include "types.h"
#include "constants/game_state.h"
#include "constants/samus.h"
#include "constants/sprite.h"
#include "structs/samus.h"
#include "structs/sprite.h"
#include "structs/bg_clip.h"
#include "constants/block.h"
#include "constants/clipdata.h"
#include "structs/clipdata.h"
#include "module.h"
#include "structs/connection.h"
#include "data/block_data.h"
#include "structs/projectile.h"
#include "constants/event.h"
#include "constants/cutscene.h"

#define EXPORT(name, value) __asm__(".global " #name "\n.equ " #name ", %c0" :: "i"(value))
#define OFFSET(name, type, member) EXPORT(name, __builtin_offsetof(type, member))

void Exports(void) {
    EXPORT(GM_TITLE, GM_TITLE);
    EXPORT(GM_FILE_SELECT, GM_FILE_SELECT);
    EXPORT(GM_INGAME, GM_INGAME);
    EXPORT(GM_MAP_SCREEN, GM_MAP_SCREEN);
    EXPORT(GM_CUTSCENE, GM_CUTSCENE);
    EXPORT(GM_COUNT, GM_DEBUG_MENU + 1);
    EXPORT(SUB_GAME_MODE_PLAYING, SUB_GAME_MODE_PLAYING);
    EXPORT(SPOSE_MORPH_BALL, SPOSE_MORPH_BALL);
    EXPORT(EQUIPMENT_SIZE, sizeof(struct Equipment));
    EXPORT(SAMUS_DATA_SIZE, sizeof(struct SamusData));
    EXPORT(SAMUS_PHYSICS_SIZE, sizeof(struct SamusPhysics));
    EXPORT(TANK_LIST_SIZE, sizeof(struct TankList));
    EXPORT(BG_POINTERS_SIZE, sizeof(struct BackgroundPointersAndDimensions));
    EXPORT(TILEMAP_CLIP_SIZE, sizeof(struct TilemapAndClipPointers));
    EXPORT(DOOR_STRIDE, COOP_DOOR_STRIDE);
    EXPORT(DOOR_SIZE, sizeof(struct Door));
    OFFSET(EQ_MAX_ENERGY, struct Equipment, maxEnergy);
    OFFSET(EQ_MAX_MISSILES, struct Equipment, maxMissiles);
    OFFSET(EQ_MAX_SUPERS, struct Equipment, maxSuperMissiles);
    OFFSET(EQ_MAX_PBS, struct Equipment, maxPowerBombs);
    OFFSET(EQ_CUR_ENERGY, struct Equipment, currentEnergy);
    OFFSET(EQ_CUR_MISSILES, struct Equipment, currentMissiles);
    OFFSET(EQ_BEAMS, struct Equipment, beamBombs);
    OFFSET(EQ_BEAMS_ON, struct Equipment, beamBombsActivation);
    OFFSET(EQ_SUIT, struct Equipment, suitMisc);
    OFFSET(EQ_SUIT_ON, struct Equipment, suitMiscActivation);
    OFFSET(SD_POSE, struct SamusData, pose);
    OFFSET(SD_X, struct SamusData, xPosition);
    OFFSET(SD_Y, struct SamusData, yPosition);
    EXPORT(SPRITE_SIZE, sizeof(struct SpriteData));
    EXPORT(PROJECTILE_SIZE, sizeof(struct ProjectileData));
    EXPORT(SPRITE_SLOTS, MAX_AMOUNT_OF_SPRITES);
    OFFSET(SP_STATUS, struct SpriteData, status);
    OFFSET(SP_Y, struct SpriteData, yPosition);
    OFFSET(SP_X, struct SpriteData, xPosition);
    OFFSET(SP_HEALTH, struct SpriteData, health);
    OFFSET(SP_ID, struct SpriteData, spriteId);
    OFFSET(SP_GFX_SLOT, struct SpriteData, spritesetGfxSlot);
    OFFSET(SP_PROPERTIES, struct SpriteData, properties);
    EXPORT(ITEMS_PER_AREA, MAX_AMOUNT_OF_ITEMS_PER_AREA);
    EXPORT(ITEM_TYPE_MISSILE, ITEM_TYPE_MISSILE);
    EXPORT(ITEM_TYPE_ENERGY, ITEM_TYPE_ENERGY);
    EXPORT(ITEM_TYPE_SUPER_MISSILE, ITEM_TYPE_SUPER_MISSILE);
    EXPORT(ITEM_TYPE_POWER_BOMB, ITEM_TYPE_POWER_BOMB);
    EXPORT(ITEM_TYPE_ABILITY, ITEM_TYPE_ABILITY);
    OFFSET(BG_CLIP_DECOMP, struct BackgroundPointersAndDimensions, pClipDecomp);
    OFFSET(BG_CLIP_WIDTH, struct BackgroundPointersAndDimensions, clipdataWidth);
    OFFSET(BG_CLIP_HEIGHT, struct BackgroundPointersAndDimensions, clipdataHeight);
    OFFSET(TC_CLIP_BEHAVIORS, struct TilemapAndClipPointers, pClipBehaviors);
    EXPORT(CLIP_BEHAVIOR_ENERGY_TANK, CLIP_BEHAVIOR_ENERGY_TANK);
    EXPORT(CLIP_BEHAVIOR_MISSILE_TANK, CLIP_BEHAVIOR_MISSILE_TANK);
    EXPORT(CLIP_BEHAVIOR_POWER_BOMB_TANK, CLIP_BEHAVIOR_POWER_BOMB_TANK);
    EXPORT(COOP_CMD_SESSION, COOP_CMD_SESSION);
    EXPORT(COOP_CMD_ABILITIES, COOP_CMD_ABILITIES);
    EXPORT(COOP_CMD_ITEM, COOP_CMD_ITEM);
    EXPORT(COOP_CMD_WARP, COOP_CMD_WARP);
    EXPORT(COOP_ITEM_REFILL, COOP_ITEM_REFILL);
    EXPORT(COOP_EV_ITEM, COOP_EV_ITEM);
    EXPORT(COOP_EV_ABILITIES, COOP_EV_ABILITIES);
    EXPORT(COOP_EV_GRANTED, COOP_EV_GRANTED);
    EXPORT(COOP_CMD_HIT, COOP_CMD_HIT);
    EXPORT(COOP_EV_HIT, COOP_EV_HIT);
    EXPORT(COOP_CMD_BOSS_HIT, COOP_CMD_BOSS_HIT);
    EXPORT(COOP_EV_BOSS_HIT, COOP_EV_BOSS_HIT);
    EXPORT(PSPRITE_KRAID, PSPRITE_KRAID);
    EXPORT(PSPRITE_IMAGO, PSPRITE_IMAGO);
    EXPORT(PSPRITE_IMAGO_COCOON, PSPRITE_IMAGO_COCOON);
    EXPORT(PSPRITE_MOTHER_BRAIN, PSPRITE_MOTHER_BRAIN);
    EXPORT(PSPRITE_MECHA_RIDLEY, PSPRITE_MECHA_RIDLEY);
    EXPORT(PSPRITE_DEOREM_FIRST_LOCATION, PSPRITE_DEOREM_FIRST_LOCATION);
    EXPORT(PSPRITE_ZEBETITE_ONE_AND_THREE, PSPRITE_ZEBETITE_ONE_AND_THREE);
    EXPORT(SSPRITE_IMAGO_COCOON_VINE, SSPRITE_IMAGO_COCOON_VINE);
    EXPORT(SSPRITE_MECHA_RIDLEY_PART, SSPRITE_MECHA_RIDLEY_PART);
    EXPORT(SPRITE_STATUS_IGNORE_PROJECTILES, SPRITE_STATUS_IGNORE_PROJECTILES);
    EXPORT(EVENT_KRAID_KILLED, EVENT_KRAID_KILLED);
    EXPORT(CUTSCENE_MOTHER_BRAIN_CLOSE_UP, CUTSCENE_MOTHER_BRAIN_CLOSE_UP);
    EXPORT(CUTSCENE_INTRO_TEXT, CUTSCENE_INTRO_TEXT);
    EXPORT(CUTSCENE_KRAID_RISING, CUTSCENE_KRAID_RISING);
    EXPORT(CUTSCENE_STATUE_OPENING, CUTSCENE_STATUE_OPENING);
    EXPORT(CUTSCENE_RIDLEY_IN_SPACE, CUTSCENE_RIDLEY_IN_SPACE);
    EXPORT(CUTSCENE_RIDLEY_LANDING, CUTSCENE_RIDLEY_LANDING);
    EXPORT(CUTSCENE_RIDLEY_SPAWNING, CUTSCENE_RIDLEY_SPAWNING);
    EXPORT(CUTSCENE_ENTER_TOURIAN, CUTSCENE_ENTER_TOURIAN);
    EXPORT(CUTSCENE_MECHA_RIDLEY_SEES_SAMUS, CUTSCENE_MECHA_RIDLEY_SEES_SAMUS);
    EXPORT(COOP_SELF_BOSS, COOP_SELF_BOSS);
    EXPORT(EVENT_ZEBETITE_ONE_DESTROYED, EVENT_ZEBETITE_ONE_DESTROYED);
    EXPORT(EVENT_IMAGO_KILLED, EVENT_IMAGO_KILLED);
    EXPORT(EVENT_MOTHER_BRAIN_KILLED, EVENT_MOTHER_BRAIN_KILLED);
    EXPORT(EVENT_MECHA_RIDLEY_KILLED, EVENT_MECHA_RIDLEY_KILLED);
    EXPORT(COOP_HIT_KILLED, COOP_HIT_KILLED);
    EXPORT(COOP_HIT_FROZEN, COOP_HIT_FROZEN);
    EXPORT(COOP_HIT_TAKEN, COOP_HIT_TAKEN);
    EXPORT(COOP_HIT_SECONDARY, COOP_HIT_SECONDARY);
    EXPORT(COOP_ROLE_ALONE, COOP_ROLE_ALONE);
    EXPORT(COOP_ROLE_AUTHORITY, COOP_ROLE_AUTHORITY);
    EXPORT(COOP_ROLE_GUEST, COOP_ROLE_GUEST);
    OFFSET(SP_POSE, struct SpriteData, pose);
    OFFSET(SP_FREEZE, struct SpriteData, freezeTimer);
    EXPORT(SP_PROPS_DESTROYED, SP_DESTROYED);
    EXPORT(SP_PROPS_SECONDARY, SP_SECONDARY_SPRITE);
    EXPORT(SPRITE_POSE_DESTROYED, SPRITE_POSE_DESTROYED);
}
