/* The co-op module's layout: code and its header in unused cartridge space, its RAM
 * after the mailbox in the free tail of EWRAM (coop.h). Game symbols come from syms.ld,
 * generated from the decompilation's ELF by module/build.sh. */
INCLUDE syms.ld
MEMORY {
    rom (rx) : ORIGIN = 0x08C00000, LENGTH = 1M
    ram (rw) : ORIGIN = 0x0203FD40, LENGTH = 0x2C0 /* COOP_MAILBOX + COOP_MAILBOX_MAX */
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
