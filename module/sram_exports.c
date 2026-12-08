/* SRAM SaveFile offsets compiled with agbcc's 32-bit struct boundary (D24, #42).
 * Separated from exports.c because Coop* structs use GCC's default alignment while
 * MZM's Sram/SaveFile structs in mzm_us.elf are compiled by agbcc. */
#include "types.h"
#include "structs/save_file.h"

#define EXPORT(name, value) __asm__(".global " #name "\n.equ " #name ", %c0" :: "i"(value))
#define OFFSET(name, type, member) EXPORT(name, __builtin_offsetof(type, member))

void CoopSramExports(void) {
    OFFSET(SRAM_FILES, struct Sram, files);
    EXPORT(SRAM_FILE_SIZE, sizeof(struct SaveFile));
    OFFSET(SF_HAS_SAVED, struct SaveFile, hasSaved);
    OFFSET(SF_AREA, struct SaveFile, currentArea);
    OFFSET(SF_DIFFICULTY, struct SaveFile, difficulty);
    OFFSET(SF_EQUIPMENT, struct SaveFile, equipment);
    OFFSET(SF_IGT, struct SaveFile, inGameTimer);
}
