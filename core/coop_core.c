/* The one thin adapter between the co-op host and the mGBA core (AGENTS.md).
 *
 * Everything the host does to a game goes through these functions: load a ROM,
 * run one frame with a pad state, read the picture and the sound, read and write
 * memory, and save or load a state. Each call takes the handle that mzc_create
 * returned, so one WebAssembly instance can hold any number of games (the couch
 * runs two in one tab).
 *
 * The memory regions are exposed as raw pointers into the WebAssembly heap, so
 * the host reads RAM with no copy at all (mzc_region). They are stable for the
 * life of the game.
 */
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>

#include <mgba/core/core.h>
#include <mgba/core/config.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/coop-ext.h>
#include <mgba-util/audio-buffer.h>
#include <mgba-util/vfs.h>
#include <mgba/core/log.h>

#define SCREEN_W 240
#define SCREEN_H 160
#define AUDIO_MAX 4096 /* stereo frames buffered at most between two reads */

struct Game {
	struct mCore* core;
	uint32_t* video;      /* SCREEN_W * SCREEN_H, 0xAABBGGRR (canvas byte order once alpha is set) */
	int16_t* audio;       /* AUDIO_MAX * 2, interleaved stereo, filled by mzc_audio */
	void* rom;            /* our copy of the ROM; the core reads it in place */
	size_t romSize;
	void* state;          /* scratch for save/load state */
	size_t stateSize;
};

/* The core logs every DMA by default: far too much for a console. */
static void _quietLog(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger; (void) category; (void) level; (void) format; (void) args;
}
static struct mLogger _quiet = { .log = _quietLog };

EMSCRIPTEN_KEEPALIVE
struct Game* mzc_create(void) {
	mLogSetDefaultLogger(&_quiet);
	struct Game* g = calloc(1, sizeof(*g));
	if (!g) {
		return NULL;
	}
	g->core = GBACoreCreate();
	if (!g->core || !g->core->init(g->core)) {
		free(g);
		return NULL;
	}
	mCoreInitConfig(g->core, NULL);
	/* Skip the BIOS logo: mGBA's high-level BIOS needs no BIOS file. */
	mCoreConfigSetIntValue(&g->core->config, "skipBios", 1);
	mCoreLoadConfig(g->core);
	/* The master volume is the options', which nothing here sets: 0, a silent game. Full. */
	g->core->opts.volume = 0x100;
	g->core->loadConfig(g->core, &g->core->config);
	g->video = calloc(SCREEN_W * SCREEN_H, sizeof(uint32_t));
	g->audio = calloc(AUDIO_MAX * 2, sizeof(int16_t));
	if (!g->video || !g->audio) {
		g->core->deinit(g->core);
		free(g->video);
		free(g->audio);
		free(g);
		return NULL;
	}
	g->core->setVideoBuffer(g->core, (mColor*) g->video, SCREEN_W);
	g->core->setAudioBufferSize(g->core, AUDIO_MAX);
	return g;
}

/* Takes a copy of the ROM. Returns 1 on success. */
EMSCRIPTEN_KEEPALIVE
int mzc_load_rom(struct Game* g, const void* data, size_t size) {
	void* rom = malloc(size);
	if (!rom) {
		return 0;
	}
	memcpy(rom, data, size);
	struct VFile* vf = VFileFromMemory(rom, size);
	if (!vf || !g->core->loadROM(g->core, vf)) {
		if (vf) {
			vf->close(vf);
		}
		free(rom);
		return 0;
	}
	free(g->rom);
	g->rom = rom;
	g->romSize = size;
	g->core->reset(g->core);
	/* A state is the core's, then the extension bank (patches/mgba.patch), whole. */
	g->stateSize = g->core->stateSize(g->core) + COOP_EXT_SIZE;
	free(g->state);
	g->state = malloc(g->stateSize);
	if (!g->state) {
		return 0;
	}
	return 1;
}

EMSCRIPTEN_KEEPALIVE
void mzc_destroy(struct Game* g) {
	if (!g) {
		return;
	}
	g->core->deinit(g->core);
	free(g->video);
	free(g->audio);
	free(g->state);
	/* VFileFromMemory does not free its backing buffer on close. */
	free(g->rom);
	free(g);
}

/* Keys are the GBA's bits: A=0 B=1 Select=2 Start=3 Right=4 Left=5 Up=6 Down=7 R=8 L=9. */
EMSCRIPTEN_KEEPALIVE
void mzc_run_frame(struct Game* g, uint32_t keys) {
	g->core->setKeys(g->core, keys);
	g->core->runFrame(g->core);
}

EMSCRIPTEN_KEEPALIVE
void mzc_reset(struct Game* g) {
	g->core->reset(g->core);
}

EMSCRIPTEN_KEEPALIVE
uint32_t mzc_frame_counter(struct Game* g) {
	return g->core->frameCounter(g->core);
}

EMSCRIPTEN_KEEPALIVE
uint32_t* mzc_video(struct Game* g) {
	return g->video;
}

EMSCRIPTEN_KEEPALIVE
unsigned mzc_audio_rate(struct Game* g) {
	return g->core->audioSampleRate(g->core);
}

/* Moves the sound made since the last call into mzc_audio_buffer; returns the stereo frames. */
EMSCRIPTEN_KEEPALIVE
size_t mzc_audio(struct Game* g) {
	struct mAudioBuffer* buf = g->core->getAudioBuffer(g->core);
	size_t n = mAudioBufferAvailable(buf);
	if (n > AUDIO_MAX) {
		n = AUDIO_MAX;
	}
	return mAudioBufferRead(buf, g->audio, n);
}

EMSCRIPTEN_KEEPALIVE
int16_t* mzc_audio_buffer(struct Game* g) {
	return g->audio;
}

/* Memory regions, by the GBA's address bits 24-27:
 * 1 the extension bank 512 KB (patches/mgba.patch), 2 EWRAM 256 KB, 3 IWRAM 32 KB, 5 palette 1 KB, 6 VRAM 96 KB, 7 OAM 1 KB, 8 ROM.
 * Writes size to *size. Returns NULL for a region we don't expose. */
EMSCRIPTEN_KEEPALIVE
void* mzc_region(struct Game* g, int region, uint32_t* size) {
	struct GBA* gba = g->core->board;
	switch (region) {
	case COOP_EXT_REGION:
		*size = COOP_EXT_SIZE;
		return gba->memory.coopExt;
	case 2:
		*size = 0x40000;
		return gba->memory.wram;
	case 3:
		*size = 0x8000;
		return gba->memory.iwram;
	case 5:
		*size = 0x400;
		return gba->video.palette;
	case 6:
		*size = 0x18000;
		return gba->video.vram;
	case 7:
		*size = 0x400;
		return gba->video.oam.raw;
	case 8:
		*size = (uint32_t) gba->memory.romSize;
		return gba->memory.rom;
	}
	*size = 0;
	return NULL;
}

/* Bus access, for anything outside the regions above (I/O, save memory). */
EMSCRIPTEN_KEEPALIVE
uint32_t mzc_bus_read8(struct Game* g, uint32_t address) {
	return g->core->busRead8(g->core, address);
}

EMSCRIPTEN_KEEPALIVE
void mzc_bus_write8(struct Game* g, uint32_t address, uint32_t value) {
	g->core->busWrite8(g->core, address, (uint8_t) value);
}

/* Video layers: 0-3 BG0-BG3, 4 OBJ (sprites), 5 window. Used to lift the game's art
 * out of its own screens for the menus, and for the partner's picture-in-picture. */
EMSCRIPTEN_KEEPALIVE
void mzc_enable_layer(struct Game* g, int layer, int on) {
	g->core->enableVideoLayer(g->core, layer, on != 0);
}

EMSCRIPTEN_KEEPALIVE
size_t mzc_state_size(struct Game* g) {
	return g->stateSize;
}

/* Saves into the scratch buffer (mzc_state_buffer) and returns 1 on success. */
EMSCRIPTEN_KEEPALIVE
int mzc_save_state(struct Game* g) {
	struct GBA* gba = g->core->board;
	size_t core = g->stateSize - COOP_EXT_SIZE;
	if (!g->core->saveState(g->core, g->state)) {
		return 0;
	}
	memcpy((uint8_t*) g->state + core, gba->memory.coopExt, COOP_EXT_SIZE);
	return 1;
}

/* Loads from the scratch buffer, which the host fills first. */
EMSCRIPTEN_KEEPALIVE
int mzc_load_state(struct Game* g) {
	struct GBA* gba = g->core->board;
	size_t core = g->stateSize - COOP_EXT_SIZE;
	if (!g->core->loadState(g->core, g->state)) {
		return 0;
	}
	memcpy(gba->memory.coopExt, (uint8_t*) g->state + core, COOP_EXT_SIZE);
	GBAMemoryCoopExtRefresh(gba); /* the fast window is the state's */
	return 1;
}

EMSCRIPTEN_KEEPALIVE
void* mzc_state_buffer(struct Game* g) {
	return g->state;
}

/* The cartridge save (SRAM or flash), for joint saves. Returns its size and
 * points *out at a copy the caller frees with mzc_free. */
EMSCRIPTEN_KEEPALIVE
size_t mzc_save_clone(struct Game* g, void** out) {
	*out = NULL;
	return g->core->savedataClone(g->core, out);
}

EMSCRIPTEN_KEEPALIVE
int mzc_save_restore(struct Game* g, const void* data, size_t size) {
	return g->core->savedataRestore(g->core, data, size, false) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void* mzc_alloc(size_t size) {
	return malloc(size);
}

EMSCRIPTEN_KEEPALIVE
void mzc_free(void* p) {
	free(p);
}
