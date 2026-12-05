/* What the module's files share. Not part of the mailbox: the host never sees this. */
#ifndef MODULE_H
#define MODULE_H

#include "coop.h"

/* The game was built by agbcc, which pads every struct to a multiple of 4 bytes; GCC
 * doesn't. A struct of only u8s (struct Door: 9 bytes) is 12 in the game's tables, so we
 * step through such tables by the game's stride. Test `struct sizes` checks each one we
 * use against the game's own object sizes. */
#define COOP_DOOR_STRIDE 12

/* The module's own RAM (module.ld): after the mailbox. */
struct CoopState {
    u32 magic;
    u8 reported[8];   /* entries of each area's collected list already sent as COOP_EV_ITEM */
    u8 abilities[4];  /* beams, beamsOn, suit, suitOn as last sent */
    u8 abilitiesSent; /* abilities[] holds what was sent */
    u8 pad[3];
};
extern struct CoopState gCoopState;

/* coop.c */
boolu32 CoopEmit(u32 type, u32 a0, u32 a1, u32 a2, u32 a3, u32 a4, u32 a5);

/* partner.c */
void CoopDrawPartner(void);
void CoopRecolorSelf(void);

/* progress.c */
void CoopProgressReset(void);
void CoopProgressReport(void);
void CoopGrantAbilities(const u8* arg);
void CoopAddItem(const u8* arg);

/* world.c */
void CoopWarp(const u8* arg);

#endif
