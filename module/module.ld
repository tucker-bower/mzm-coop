/* The co-op module's layout: code and its header in unused cartridge space, its RAM
 * in the extension bank's 0-wait-state RAM (COOP_EXT_RAM + 0x100, after particle frames, #41).
 * The mailbox stays in EWRAM's free tail (coop.h). Game symbols come from syms.ld. */
INCLUDE syms.ld
MEMORY {
    rom (rx) : ORIGIN = 0x08C00000, LENGTH = 1M
    ram (rw) : ORIGIN = 0x01040100, LENGTH = 0x3FF00 /* COOP_EXT_RAM + 0x100..0x40000 */
}
SECTIONS {
    .text : {
        KEEP(*(.coop_header))
        gCoopCodeStart = .;
        *(.text*) *(.glue_7*) *(.vfp11_veneer) *(.v4_bx)
        gCoopCodeEnd = .;
        *(.rodata*)
    } > rom
    .bss (NOLOAD) : { *(.bss*) *(COMMON) gCoopRamEnd = .; } > ram
    .data : { *(.data*) } > ram AT > rom
    /DISCARD/ : { *(.comment) *(.ARM.attributes) *(.note*) }
}
ASSERT(SIZEOF(.data) == 0, "the module may not have initialised data: nothing copies it to RAM")
