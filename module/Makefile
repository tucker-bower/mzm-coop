# The co-op module: C and a little assembly, against the decompilation's headers and
# symbols. `make` from module/build.sh; outputs in $(OUT). Header dependencies are
# tracked automatically (-MMD -MP); warnings are errors.
ROOT    := $(abspath ..)
MZM     := $(ROOT)/.env/src/mzm
OUT     := $(ROOT)/.env/out/module
CC      := arm-none-eabi-gcc
CFLAGS  := -mthumb -mcpu=arm7tdmi -mthumb-interwork -mlong-calls -Os -ffreestanding -fno-builtin \
           -nostdlib -fno-strict-aliasing -fno-common -Wall -Werror -Wno-unused-function \
           -I$(MZM)/include -I$(ROOT)/module -MMD -MP
SRCS    := coop.c partner.c partner_body.c shots.c sounds.c progress.c enemies.c bosses.c damage.c revive.c save.c world.c shared_world.c locked_rooms.c map_partner.c broken_blocks.c escape.c aim.c latch.c on_screen.c ext.c power_bomb.c rando.c item_taken.c
OBJS    := $(SRCS:%.c=$(OUT)/%.o) $(OUT)/hooks.o

all: $(OUT)/coop.bin $(OUT)/exports.o $(OUT)/sram_exports.o

$(OUT)/syms.ld: $(MZM)/mzm_us.elf | $(OUT)
	arm-none-eabi-readelf -sW $< | awk '$$5=="GLOBAL" && $$7!="UND" && $$8 ~ /^[A-Za-z_][A-Za-z0-9_]*$$/ { printf "%s = 0x%s;\n", $$8, $$2 }' > $@

$(OUT)/sram_exports.o: sram_exports.c Makefile | $(OUT)
	$(CC) $(CFLAGS) -Wno-error -mstructure-size-boundary=32 -c $< -o $@

$(OUT)/%.o: %.c Makefile | $(OUT)
	$(CC) $(CFLAGS) -c $< -o $@

$(OUT)/hooks.o: hooks.s Makefile | $(OUT)
	$(CC) $(CFLAGS) -c $< -o $@

$(OUT)/coop.elf: $(OBJS) module.ld $(OUT)/syms.ld Makefile
	$(CC) $(CFLAGS) -T module.ld -L$(OUT) -Wl,--no-warn-rwx-segments $(OBJS) -lgcc -o $@
	arm-none-eabi-size $@

$(OUT)/coop.bin: $(OUT)/coop.elf
	arm-none-eabi-objcopy -O binary -j .text $< $@
	arm-none-eabi-nm $< | grep -E " (Coop[A-Za-z0-9_]*|gCoop[A-Za-z0-9_]*)$$" > $(OUT)/coop.syms

$(OUT):
	mkdir -p $@

clean:
	rm -rf $(OUT)

-include $(OBJS:.o=.d) $(OUT)/exports.d $(OUT)/sram_exports.d
.PHONY: all clean
