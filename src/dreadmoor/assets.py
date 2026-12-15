"""Pixel-art sprites (hand drawn as character maps), the bitmap font,
procedural tiles and parallax backgrounds."""

import math
import random

import pygame

from .config import PAL, TILE, SCREEN_W, ROWS

# ---------------------------------------------------------------- helpers


def make(rows, remap=None, scale=1):
    w = max(len(r) for r in rows)
    surf = pygame.Surface((w, len(rows)), pygame.SRCALPHA)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == "." or ch == " ":
                continue
            if remap and ch in remap:
                ch = remap[ch]
            col = PAL.get(ch)
            if col:
                surf.set_at((x, y), col)
    if scale != 1:
        surf = pygame.transform.scale(surf, (w * scale, len(rows) * scale))
    return surf


def silhouette(surf, color=(255, 255, 255)):
    m = pygame.mask.from_surface(surf)
    return m.to_surface(setcolor=color + (255,), unsetcolor=(0, 0, 0, 0))


# ---------------------------------------------------------------- knight

K_HEAD = [
    "......RR........",
    ".....RRRR.......",
    "....KKRKKK......",
    "...KWWWGGGK.....",
    "...KWGGGGGgK....",
    "...KGGGKKKKK....",
    "...KGGGgKRgK....",
    "....KgggggK.....",
]
K_TORSO = [
    "...KKWGGGgKK....",
    "..KWWGGGGggGK...",
    "..KWGGGGGggGK...",
    "..KGGGGGGgKGK...",
    "..KgYYYYYYKGK...",
    "...KggggggKKK...",
]
K_TORSO_THROW = [
    "...KKWGGGgKK....",
    "..KWWGGGGgKKKKK.",
    "..KWGGGGGgGGGGNK",
    "..KGGGGGGgKKKKK.",
    "..KgYYYYYYK.....",
    "...KggggggK.....",
]
K_LEGS_STAND = [
    "....KGGKKGgK....",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "...KNNNK.KNNNK..",
    "...KNNNK.KNNNK..",
    "...KKKKK.KKKKK..",
]
K_LEGS_RUN1 = [
    "....KGGKKGgK....",
    "...KGgK.KGgK....",
    "...KGgK..KGgK...",
    "..KGgK...KGgK...",
    "..KGgK....KGgK..",
    ".KGgK.....KGgK..",
    ".KGgK......KGgK.",
    "KNNNK......KNNNK",
    "KNNNK......KNNNK",
    "KKKK.......KKKKK",
]
K_LEGS_RUN2 = [
    "....KGGKKGgK....",
    "....KGgKKGgK....",
    "....KGgKKGgK....",
    "....KGgKKGgK....",
    "....KGgKKNNK....",
    "....KGgKKNNNK...",
    "....KGgKKKKKK...",
    "...KNNNK........",
    "...KNNNK........",
    "...KKKKK........",
]
K_LEGS_JUMP = [
    "....KGGKKGgK....",
    "...KGgKKGgK.....",
    "..KGgK.KGgKKK...",
    "..KGgK..KGGGNK..",
    "..KNNNK..KKNNK..",
    "..KNNNK...KKK...",
    "..KKKK..........",
    "................",
    "................",
    "................",
]
K_CROUCH_BODY = [
    "...KKWGGGgKK....",
    "..KWWGGGGggGK...",
    "..KgYYYYYYKGK...",
    "..KGGgGGGgGgK...",
    ".KGGgKKKKGGgK...",
    ".KNNNNK.KNNNNK..",
    ".KNNNNK.KNNNNK..",
    ".KKKKKK.KKKKKK..",
]
K_CROUCH_THROW = [
    "...KKWGGGgKK....",
    "..KWWGGGGgKKKKK.",
    "..KgYYYYYGGGGNK.",
    "..KGGgGGGgKKKKK.",
    ".KGGgKKKKGGgK...",
    ".KNNNNK.KNNNNK..",
    ".KNNNNK.KNNNNK..",
    ".KKKKKK.KKKKKK..",
]
K_CLIMB = [
    "................",
    ".......RR.......",
    "......RRRR......",
    ".....KKKKKK.....",
    "..K.KGGGGGGK....",
    ".KGKKGGGGGGK....",
    ".KGKKgGGGGgK....",
    ".KGK.KggggK.....",
    ".KGKKGGGGGGKK...",
    "..KGGGGGGGGGgK..",
    "...KGGGGGGGGgK..",
    "...KGGGGGGGGKgK.",
    "...KgYYYYYYgKGK.",
    "....KggggggK.KK.",
    "....KGgKKGgK....",
    "....KGgKKGgK....",
    "....KGgK.KGgK...",
    "....KGgK.KGgK...",
    "....KNNK.KGgK...",
    "....KNNK.KGgK...",
    "....KKKK.KGgK...",
    ".........KNNK...",
    ".........KNNK...",
    ".........KKKK...",
]
K_DEAD = ["................"] * 16 + [
    "................",
    "......WWW.......",
    ".....WKWKW......",
    ".....WWWWW......",
    "......WKW..W.W..",
    "..W.W..W..WWWWW.",
    ".WWWWWW.WWW.W.W.",
    "W.W..W.WW..WW..W",
]

UNARMORED = {"G": "T", "g": "t", "W": "L"}

# ---------------------------------------------------------------- weapons

LANCE = [
    "..............W.",
    "KKKKKKKKKKKKKWWK",
    "NNNNNNNNNNNNGGWW",
    "KKKKKKKKKKKKKWWK",
    "..............W.",
]
DAGGER = [
    "KK.WWWWWK.",
    "NYKWGGGGWK",
    "KK.KKKKKK.",
]
AXE = [
    "..KKKK......",
    ".KWWGGK.....",
    "KWGGGGgK....",
    "KGGGGgggK...",
    "KGGgKNNK....",
    ".KgK.KNNK...",
    "..K...KNNK..",
    ".......KNNK.",
    "........KNNK",
    ".........KK.",
]
TORCH = [
    "...YY...",
    "..YOOY..",
    "..ORRO..",
    "...RR...",
    "..KNNK..",
    "..KNNK..",
    "..KNNK..",
    "...KK...",
]
SICKLE = [
    "....KKKK....",
    "..KKWWWWKK..",
    ".KWWGKKKGWK.",
    "KWGK....KGK.",
    "KWK......KK.",
    "KGK.........",
    "KGK.........",
    ".KNK........",
    ".KNNK.......",
    "..KNK.......",
    "...K........",
]
FLAME1 = [
    "....Y.......",
    "...YY...Y...",
    "..YOY..YY...",
    "..YOOY.YOY..",
    ".YOROY.YOOY.",
    ".YORROYORRY.",
    "YORRRROORROY",
    "YORrrRRRrROY",
    "ORRrrrRrrrRO",
    "RRrrrrrrrrrR",
]
FLAME2 = [
    ".......Y....",
    "...Y...YY...",
    "...YY..YOY..",
    "..YOY.YOOY..",
    ".YOOY.YOROY.",
    ".YORRYYORRY.",
    "YOORRRRRRROY",
    "YORrRRRrrROY",
    "ORrrrRrrrRRO",
    "RRrrrrrrrrrR",
]

# ---------------------------------------------------------------- enemies

ZOMBIE_TOP = [
    "................",
    ".....KKKKK......",
    "....KZZZZZK.....",
    "...KZZZZZZZK....",
    "...KZRKZZRKK....",
    "...KZZZZZZZK....",
    "....KZKZKZK.....",
    ".....KZZZK......",
    "....KPPPPPK.....",
    "...KPPPpPPPKKKK.",
    "...KPPpPPPPZZZZK",
    "...KPPPpPPKKKKK.",
    "...KPpPPPPPZZZZK",
    "...KPPPPpPKKKKK.",
    "....KPpPPK......",
    "....KPPPPK......",
]
ZOMBIE_LEGS1 = [
    "....KzzKzzK.....",
    "....KZzKKZzK....",
    "...KZzK..KZzK...",
    "...KZzK..KZzK...",
    "...KZzK...KZzK..",
    "..KZzK....KZzK..",
    "..KZZK....KZZK..",
    "..KKKK....KKKKK.",
]
ZOMBIE_LEGS2 = [
    "....KzzKzzK.....",
    "....KZzKZzK.....",
    "....KZzKZzK.....",
    "....KZzKZzK.....",
    "....KZzKZzK.....",
    "....KZzKZzK.....",
    "...KZZKKZZK.....",
    "...KKKKKKKK.....",
]
GHOUL = {"Z": "C", "z": "g", "P": "v", "p": "b"}

PLANT_CLOSED = [
    "........................",
    "......KKKKKK............",
    ".....KPPpPPPKK..........",
    "....KPPPPpPPPPKK........",
    "....KPpPPPPPPPPPK.......",
    "....KPPPPPPPPPPPPK......",
    "....KPPPKWKWKWKWKK......",
    "....KPPpPPPPPPPPK.......",
    ".....KPPPPpPPPKK........",
    "......KKKKeeKK..........",
]
PLANT_OPEN = [
    "......KKKKKK............",
    ".....KPPpPPPKK..........",
    "....KPPPPpPPPPKK........",
    "....KPpPPPPPPPPPPK......",
    "....KPPPKWKWKWKWKK......",
    "....KPPKRRRRRRR.........",
    "....KPPKRRrRRRRR........",
    "....KPPPKWKWKWKWKK......",
    ".....KPPPPpPPPPPPK......",
    "......KKKKeeKKKK........",
]
PLANT_STEM = [
    "..........KEeK..........",
    "...KKK....KEeK....KKK...",
    "..KEEEK...KEeK...KEEEK..",
    ".KEEeeEK..KEeK..KEeeEEK.",
    ".KEeeeEEKKKEeKKKEEeeeEK.",
    "..KEeeeEEEEEeEEEEeeeEK..",
    "...KKEEeeeEEeEEeeeEKK...",
    ".....KKEEEEEeEEEEKK.....",
    "..........KEeK..........",
    "..........KEeK..........",
    ".........KEEeEK.........",
    "........KeEEeEeK........",
    ".......KeeEEeEeeK.......",
    "......KKKKKKKKKKKK......",
]

CROW_PERCH = [
    "................",
    "..........KKK...",
    ".........KKRKK..",
    ".........KKKKYY.",
    "....KKKKKKKKK...",
    "..KKKbKKKbKKK...",
    ".KKbKKKbKKKK....",
    "KKKKKbKKKKK.....",
    "K..KKKKKKK......",
    ".....Y..Y.......",
    ".....Y..Y.......",
    "....YY.YY.......",
]
CROW_UP = [
    "..KK............",
    "...KKK....KKK...",
    "....KbKK.KKRKK..",
    ".....KKbKKKKKYY.",
    "....KKKKKKKKK...",
    "..KKKbKKKbKKK...",
    ".KKKKKKKKKKK....",
    "KK..KKKKKKK.....",
    "................",
    "................",
    "................",
    "................",
]
CROW_DOWN = [
    "................",
    "..........KKK...",
    ".........KKRKK..",
    "....KKKKKKKKKYY.",
    "..KKKbKKKbKKK...",
    ".KKbKKKKKKKK....",
    "KK..KKbKKK......",
    "....KKbK........",
    "....KKK.........",
    "....KK..........",
    "................",
    "................",
]
BAT_UP = [
    "K..............K",
    "KK............KK",
    "KPK...K..K...KPK",
    "KPPK..KKKK..KPPK",
    ".KPPKKRKKRKKPPK.",
    "..KPPKKKKKKPPK..",
    "...KK.KKKK.KK...",
    "......K..K......",
]
BAT_DOWN = [
    "......K..K......",
    "......KKKK......",
    "....KKRKKRKK....",
    "..KKPPKKKKPPKK..",
    ".KPPPK.KK.KPPPK.",
    "KPPK........KPPK",
    "KPK..........KPK",
    "KK............KK",
]
BAT_HANG = [
    "......K..K......",
    ".....KKKKKK.....",
    ".....KPPPPK.....",
    ".....KPKKPK.....",
    ".....KPPPPK.....",
    "......KRKRK.....",
    "......KKKK......",
    "................",
]

CHEST = [
    "..KKKKKKKKKKKK..",
    ".KNNNNNNNNNNNNK.",
    "KNnNNNNNNNNNNnNK",
    "KKKKKKKYYKKKKKKK",
    "KNNNNNKYYKNNNNNK",
    "KNnNNNKKKKNNNnNK",
    "KNNNNNNNNNNNNNNK",
    "KNnNNNNNNNNNNnNK",
    "KYNNNNNNNNNNNNYK",
    "KKKKKKKKKKKKKKKK",
]
ARMOR_ITEM = [
    "..KKK..KKK..",
    ".KWWGKKGGgK.",
    "KWWGGGGGGGgK",
    "KWGGGGGGGGgK",
    ".KGGGKKGGgK.",
    ".KGGGGGGGgK.",
    ".KgYYYYYYgK.",
    "..KGGGGGgK..",
    "..KgGGGGgK..",
    "...KKKKKK...",
]
COIN = [
    "..KKKK..",
    ".KYYYYK.",
    "KYYWYYOK",
    "KYWYYYOK",
    "KYYYYYOK",
    "KYYYYOOK",
    ".KOOOOK.",
    "..KKKK..",
]
BAG = [
    "....KKK.....",
    "...KNYNK....",
    "....KNK.....",
    "..KKNNNKK...",
    ".KNNNNNNNK..",
    "KNNNKYKNNNK.",
    "KNNKYKYKNNK.",
    "KNNNKYKNNNK.",
    "KnNNNNNNNnK.",
    ".KKKKKKKKK..",
]
CHALICE = [
    "KKKKKKKKKKKK",
    "KYYWYYYYYYOK",
    "KYWYYRYYYYOK",
    ".KYYRRRYYOK.",
    "..KYYYYYOK..",
    "...KKYOKK...",
    "....KYOK....",
    "....KYOK....",
    "..KKYYYOKK..",
    ".KYYYYYYYOK.",
    ".KKKKKKKKKK.",
]

SEED = [
    ".KKKK.",
    "KEEEeK",
    "KEWEeK",
    "KEEeeK",
    "KeeeeK",
    ".KKKK.",
]
BONE = [
    ".KK.....",
    "KWWK....",
    "KWWWK...",
    ".KWWWK..",
    "..KWWWK.",
    "...KWWWK",
    "....KWWK",
    ".....KK.",
]
SKULL = [
    "..KKKKKK..",
    ".KWWWWWWK.",
    "KWWWWWWWWK",
    "KWKKWWKKWK",
    "KWKRWWKRWK",
    "KWWWKKWWWK",
    ".KWWWWWWK.",
    "..KWKWKWK.",
    "...KKKKK..",
]
HELLFIRE = [
    "...YY...",
    "..YOOY..",
    "..YOOY..",
    ".YORROY.",
    ".YORROY.",
    "YORrrROY",
    "YORrrROY",
    "ORrrrrRO",
    ".RrrrrR.",
    "..RRRR..",
]

CHECKPOINT_OFF = [
    "KK......",
    "KGK.....",
    "KgKKKKK.",
    "KgKgGgK.",
    "KgKGgK..",
    "KgKgK...",
    "KgKK....",
    "KgK.....",
] + ["KgK....."] * 20 + [
    "KgK.....",
    "KNNK....",
    "KNNNK...",
    "KKKKK...",
]
CHECKPOINT_ON = [
    "KK......",
    "KYK.....",
    "KgKKKKKK",
    "KgKRRRRK",
    "KgKRWWRK",
    "KgKRWWRK",
    "KgKRRRRK",
    "KgKRrRK.",
    "KgKRKRK.",
    "KgKK.K..",
] + ["KgK....."] * 18 + [
    "KgK.....",
    "KNNK....",
    "KNNNK...",
    "KKKKK...",
]

# ---------------------------------------------------------------- bosses

WARDEN = [
    "........KKKKKKK.........",
    ".......KWWWWWWWK........",
    "......KWWWWWWWWWK.......",
    "......KWKKWWWKKWK.......",
    "......KWKRKWKRKWK.......",
    "......KWKKWWWKKWK.......",
    "......KWWWWKWWWWK.......",
    ".......KWKWKWKWK........",
    "........KWKWKWK.........",
    ".........KKWKK..........",
    "....KKKKKKKWKKKKKKK.....",
    "...KWWWWKKWWWKKWWWWK....",
    "..KWGK.KWWKWKWWK.KGWK...",
    "..KWK..KWKWWWKWK..KWK...",
    "..KWK..KWWKWKWWK..KWK...",
    "..KWK..KWKWWWKWK..KWK...",
    "..KWK...KWKWKWK...KWK...",
    ".KWWWK...KWWWK...KWWWK..",
    ".KWKWK...KWKWK...KWKWK..",
    "..KKK...KWWWWWK...KKK...",
    "........KWKKKWK.........",
    ".......KWWK.KWWK........",
    ".......KWK...KWK........",
    ".......KWK...KWK........",
    ".......KWK...KWK........",
    ".......KGK...KGK........",
    ".......KWK...KWK........",
    ".......KWK...KWK........",
    ".......KWK...KWK........",
    "......KWWK...KWWK.......",
    ".....KWWWK...KWWWK......",
    ".....KKKKK...KKKKK......",
]
WARDEN_THROW = [
    "........KKKKKKK.....KK..",
    ".......KWWWWWWWK...KWWK.",
    "......KWWWWWWWWWK..KWWK.",
    "......KWKKWWWKKWK..KWK..",
    "......KWKRKWKRKWK..KWK..",
    "......KWKKWWWKKWK.KWWWK.",
    "......KWWWWKWWWWK.KWKWK.",
    ".......KWKWKWKWK...KWK..",
    "........KWKWKWK....KWK..",
    ".........KKWKK.....KWK..",
    "....KKKKKKKWKKKKKKKWK...",
    "...KWWWWKKWWWKKWWWWK....",
    "..KWGK.KWWKWKWWK.KK.....",
    "..KWK..KWKWWWKWK........",
    "..KWK..KWWKWKWWK........",
    "..KWK..KWKWWWKWK........",
    "..KWK...KWKWKWK.........",
    ".KWWWK...KWWWK..........",
    ".KWKWK...KWKWK..........",
    "..KKK...KWWWWWK.........",
] + WARDEN[20:]

MAW_HEAD_CLOSED = [
    "..........KKKKKKKKKK............",
    "........KKPPPPPPPPPPKK..........",
    ".......KPPPpPPPPPPpPPPK.........",
    "......KPPpPPPPPPPPPPpPPK........",
    ".....KPPPPPPPpPPPPPPPPPPK.......",
    ".....KPpPPPPPPPPPPPPPpPPK.......",
    "....KPPPPPPpPPPPPPpPPPPPPK......",
    "....KPPpPPPPPPPPPPPPPPpPPK......",
    "....KPPPPPPPPPPpPPPPPPPPPK......",
    "....KKPPPpKWKWKWKWKpPPPPKK......",
    ".....KPPPPPKKKKKKKKPPPPPK.......",
    ".....KKPPPPPPPpPPPPPPPKK........",
    ".......KKPPPPPPPPPPPKK..........",
    ".........KKKKeeKKKKK............",
]
MAW_HEAD_OPEN = [
    "..........KKKKKKKKKK............",
    "........KKPPPPPPPPPPKK..........",
    ".......KPPPpPPPPPPpPPPK.........",
    "......KPPpKKKKKKKKKKpPPK........",
    ".....KPPPKWKWKWKWKWKKPPPK.......",
    ".....KPpKRRRRRRRRRRRRKPPK.......",
    "....KPPKRRRrrrrrrrRRRRKPPK......",
    "....KPPKRRrrKKKKrrrRRRKPPK......",
    "....KPPKRRRrrrrrrrRRRRKPPK......",
    "....KPPPKWKWKWKWKWKWKKPPPK......",
    ".....KPPPKKKKKKKKKKKKPPPK.......",
    ".....KKPPPPPPPpPPPPPPPKK........",
    ".......KKPPPPPPPPPPPKK..........",
    ".........KKKKeeKKKKK............",
]
MAW_BODY = [
    "............KEEeK...............",
    "............KEEeK...............",
    "..KKKK......KEEeK......KKKK.....",
    ".KEEEEKK....KEEeK....KKEEEEK....",
    "KEEeeeEEKK..KEEeK..KKEEeeeEEK...",
    "KEeeeeeEEEKKKEEeKKKEEEeeeeeEK...",
    ".KEeeeeeEEEEEEEeEEEEEeeeeeEK....",
    "..KKEeeeeEEEEEEeEEEEeeeeEKK.....",
    "....KKEEEEEEEEEeEEEEEEEKK.......",
    "......KKKKKKEEEeKKKKKKK.........",
    "............KEEeK...............",
    "...KKK......KEEeK......KKK......",
    "..KEEEK.....KEEeK.....KEEEK.....",
    ".KEeeEEKK...KEEeK...KKEEeeEK....",
    ".KEeeeEEEKKKKEEeKKKKEEEeeeEK....",
    "..KKEeeeEEEEEEEeEEEEEeeeEKK.....",
    "....KKKEEEEEEEEeEEEEEEKKK.......",
    "..........KKEEEEeEKK............",
    ".........KEEEEEEeEEK............",
    "........KeEEEEEEeEEEK...........",
    ".......KeeEeEEEEeEeEEK..........",
    "......KeeKeEEeEEeKeEeeK.........",
    ".....KeeK.KeEeEeK.KeEeeK........",
    "....KeeK..KeKeKeK..KeKeeK.......",
    "...KKKK..KKK.K.KKK..KKKKKK......",
    "................................",
]

ABBOT = [
    ".........KKKKKK.........",
    ".......KKvvvvvvKK.......",
    "......KvvvvvvvvvvK......",
    ".....KvvvKKKKKKvvvK.....",
    ".....KvvKWWWWWWKvvK.....",
    ".....KvKWWWWWWWWKvK.....",
    ".....KvKWKKWWKKWKvK.....",
    ".....KvKWKRWWRKWKvK.....",
    ".....KvKWWWKKWWWKvK.....",
    ".....KvvKWKWKWKWKvvK....",
    "....KvvvvKWWWWKvvvvK....",
    "...KvvPvvvKKKKvvvPvvK...",
    "..KvvPPvvvvvvvvvvPPvvK..",
    ".KvvPPvvvvYvvYvvvvPPvvK.",
    ".KvPPvvvvvvYYvvvvvvPPvK.",
    "KCCKvvvvvvvYYvvvvvvvKCCK",
    "KCCKvvvvvYYYYYYvvvvvKCCK",
    ".KK.KvvvvvvYYvvvvvvK.KK.",
    "....KvvvvvvYYvvvvvvK....",
    "....KvvPvvvYYvvvPvvK....",
    "....KvvPvvvvvvvvPvvK....",
    "...KvvvPvvvvvvvvPvvvK...",
    "...KvvPvvvvvvvvvvPvvK...",
    "...KvvPvvvvvvvvvvPvvK...",
    "..KvvPvvvvvvvvvvvvPvvK..",
    "..KvvPvvvvvvvvvvvvPvvK..",
    "..KvPvvvvvvvvvvvvvvPvK..",
    ".KvvPvvvvvvvvvvvvvvPvvK.",
    ".KvKvvKvvKvvKvvKvvKvvK..",
    ".KK.KK.KK.KK.KK.KK.KK...",
]
ABBOT_CAST = ABBOT[:11] + [
    "KCCKvPvvvKKKKvvvPvKCCK..",
    "KCCKPPvvvvvvvvvvPPKCCK..",
    ".KKvPPvvvvYvvYvvvvPPKK..",
    "..KPPvvvvvvYYvvvvvvPPK..",
    "..KvvvvvvvvYYvvvvvvvvK..",
    "..KvvvvvvYYYYYYvvvvvvK..",
] + ABBOT[17:]

# ---------------------------------------------------------------- font

_FONT = {
    "A": ".XXX. X...X X...X XXXXX X...X X...X X...X",
    "B": "XXXX. X...X X...X XXXX. X...X X...X XXXX.",
    "C": ".XXX. X...X X.... X.... X.... X...X .XXX.",
    "D": "XXXX. X...X X...X X...X X...X X...X XXXX.",
    "E": "XXXXX X.... X.... XXXX. X.... X.... XXXXX",
    "F": "XXXXX X.... X.... XXXX. X.... X.... X....",
    "G": ".XXX. X...X X.... X.XXX X...X X...X .XXXX",
    "H": "X...X X...X X...X XXXXX X...X X...X X...X",
    "I": ".XXX. ..X.. ..X.. ..X.. ..X.. ..X.. .XXX.",
    "J": "..XXX ...X. ...X. ...X. ...X. X..X. .XX..",
    "K": "X...X X..X. X.X.. XX... X.X.. X..X. X...X",
    "L": "X.... X.... X.... X.... X.... X.... XXXXX",
    "M": "X...X XX.XX X.X.X X.X.X X...X X...X X...X",
    "N": "X...X XX..X X.X.X X..XX X...X X...X X...X",
    "O": ".XXX. X...X X...X X...X X...X X...X .XXX.",
    "P": "XXXX. X...X X...X XXXX. X.... X.... X....",
    "Q": ".XXX. X...X X...X X...X X.X.X X..X. .XX.X",
    "R": "XXXX. X...X X...X XXXX. X.X.. X..X. X...X",
    "S": ".XXXX X.... X.... .XXX. ....X ....X XXXX.",
    "T": "XXXXX ..X.. ..X.. ..X.. ..X.. ..X.. ..X..",
    "U": "X...X X...X X...X X...X X...X X...X .XXX.",
    "V": "X...X X...X X...X X...X X...X .X.X. ..X..",
    "W": "X...X X...X X...X X.X.X X.X.X XX.XX X...X",
    "X": "X...X X...X .X.X. ..X.. .X.X. X...X X...X",
    "Y": "X...X X...X .X.X. ..X.. ..X.. ..X.. ..X..",
    "Z": "XXXXX ....X ...X. ..X.. .X... X.... XXXXX",
    "0": ".XXX. X...X X..XX X.X.X XX..X X...X .XXX.",
    "1": "..X.. .XX.. ..X.. ..X.. ..X.. ..X.. .XXX.",
    "2": ".XXX. X...X ....X ...X. ..X.. .X... XXXXX",
    "3": "XXXXX ...X. ..X.. ...X. ....X X...X .XXX.",
    "4": "...X. ..XX. .X.X. X..X. XXXXX ...X. ...X.",
    "5": "XXXXX X.... XXXX. ....X ....X X...X .XXX.",
    "6": "..XX. .X... X.... XXXX. X...X X...X .XXX.",
    "7": "XXXXX ....X ...X. ..X.. .X... .X... .X...",
    "8": ".XXX. X...X X...X .XXX. X...X X...X .XXX.",
    "9": ".XXX. X...X X...X .XXXX ....X ...X. .XX..",
    " ": "..... ..... ..... ..... ..... ..... .....",
    ".": "..... ..... ..... ..... ..... .XX.. .XX..",
    ",": "..... ..... ..... ..... .XX.. ..X.. .X...",
    "!": "..X.. ..X.. ..X.. ..X.. ..X.. ..... ..X..",
    "?": ".XXX. X...X ....X ...X. ..X.. ..... ..X..",
    "-": "..... ..... ..... XXXXX ..... ..... .....",
    ":": "..... .XX.. .XX.. ..... .XX.. .XX.. .....",
    "'": "..X.. ..X.. .X... ..... ..... ..... .....",
    "/": "....X ....X ...X. ..X.. .X... X.... X....",
    ">": ".X... ..X.. ...X. ....X ...X. ..X.. .X...",
    "<": "...X. ..X.. .X... X.... .X... ..X.. ...X.",
    "(": "...X. ..X.. .X... .X... .X... ..X.. ...X.",
    ")": ".X... ..X.. ...X. ...X. ...X. ..X.. .X...",
    "+": "..... ..X.. ..X.. XXXXX ..X.. ..X.. .....",
    "=": "..... ..... XXXXX ..... XXXXX ..... .....",
    "*": "..... X.X.X .XXX. XXXXX .XXX. X.X.X .....",
    '"': ".X.X. .X.X. ..... ..... ..... ..... .....",
    "_": "..... ..... ..... ..... ..... ..... XXXXX",
    "#": ".X.X. XXXXX XXXXX XXXXX .XXX. ..X.. .....",  # heart
}


class Font:
    CW, CH = 6, 8

    def __init__(self):
        self.masks = {}
        for ch, data in _FONT.items():
            rows = data.split()
            s = pygame.Surface((5, 7), pygame.SRCALPHA)
            for y, r in enumerate(rows):
                for x, c in enumerate(r):
                    if c == "X":
                        s.set_at((x, y), (255, 255, 255, 255))
            self.masks[ch] = s
        self.cache = {}

    def glyph(self, ch, color):
        key = (ch, color)
        g = self.cache.get(key)
        if g is None:
            base = self.masks.get(ch) or self.masks["?"]
            g = base.copy()
            g.fill((*color, 255), special_flags=pygame.BLEND_RGBA_MULT)
            self.cache[key] = g
        return g

    def width(self, text, scale=1):
        return len(text) * self.CW * scale

    def draw(self, surf, text, x, y, color=(255, 255, 255), shadow=True,
             scale=1, center=False):
        text = text.upper()
        if center:
            x = x - self.width(text, scale) // 2
        for i, ch in enumerate(text):
            g = self.glyph(ch, color)
            if scale != 1:
                g = pygame.transform.scale(g, (5 * scale, 7 * scale))
            gx = x + i * self.CW * scale
            if shadow:
                sh = self.glyph(ch, (0, 0, 0))
                if scale != 1:
                    sh = pygame.transform.scale(sh, (5 * scale, 7 * scale))
                surf.blit(sh, (gx + scale, y + scale))
            surf.blit(g, (gx, y))


# ---------------------------------------------------------------- registry


class Sprites:
    def __init__(self):
        self.frames = {}
        self._flip = {}
        self._flash = {}
        self._build()

    def add(self, name, *frames):
        self.frames[name] = list(frames)

    def get(self, name, i=0, flip=False, flash=False):
        fr = self.frames[name]
        s = fr[i % len(fr)]
        if flash:
            key = (name, i % len(fr), flip)
            f = self._flash.get(key)
            if f is None:
                f = silhouette(s)
                if flip:
                    f = pygame.transform.flip(f, True, False)
                self._flash[key] = f
            return f
        if flip:
            key = (name, i % len(fr))
            f = self._flip.get(key)
            if f is None:
                f = pygame.transform.flip(s, True, False)
                self._flip[key] = f
            return f
        return s

    def _build(self):
        blank = ["................"] * 8
        for prefix, remap in (("k", None), ("u", UNARMORED)):
            def mk(rows):
                return make(rows, remap)
            self.add(prefix + "stand", mk(K_HEAD + K_TORSO + K_LEGS_STAND))
            self.add(prefix + "run",
                     mk(K_HEAD + K_TORSO + K_LEGS_RUN1),
                     mk(K_HEAD + K_TORSO + K_LEGS_RUN2),
                     mk(K_HEAD + K_TORSO + K_LEGS_STAND),
                     mk(K_HEAD + K_TORSO + K_LEGS_RUN2))
            self.add(prefix + "jump", mk(K_HEAD + K_TORSO + K_LEGS_JUMP))
            self.add(prefix + "throw", mk(K_HEAD + K_TORSO_THROW + K_LEGS_STAND))
            self.add(prefix + "jthrow", mk(K_HEAD + K_TORSO_THROW + K_LEGS_JUMP))
            self.add(prefix + "crouch", mk(blank + K_HEAD + K_CROUCH_BODY))
            self.add(prefix + "cthrow", mk(blank + K_HEAD + K_CROUCH_THROW))
            c = mk(K_CLIMB)
            self.add(prefix + "climb", c, pygame.transform.flip(c, True, False))
        self.add("dead", make(K_DEAD))

        self.add("lance", make(LANCE))
        self.add("dagger", make(DAGGER))
        axe = make(AXE)
        self.add("axe", *[pygame.transform.rotate(axe, -90 * i) for i in range(4)])
        self.add("torch", make(TORCH))
        sk = make(SICKLE)
        self.add("sickle", *[pygame.transform.rotate(sk, -90 * i) for i in range(4)])
        self.add("flame", make(FLAME1), make(FLAME2))

        self.add("zombie", make(ZOMBIE_TOP + ZOMBIE_LEGS1), make(ZOMBIE_TOP + ZOMBIE_LEGS2))
        self.add("ghoul", make(ZOMBIE_TOP + ZOMBIE_LEGS1, GHOUL),
                 make(ZOMBIE_TOP + ZOMBIE_LEGS2, GHOUL))
        self.add("plant", make(PLANT_CLOSED + PLANT_STEM), make(PLANT_OPEN + PLANT_STEM))
        self.add("crow_perch", make(CROW_PERCH))
        self.add("crow_fly", make(CROW_UP), make(CROW_DOWN))
        self.add("bat_hang", make(BAT_HANG))
        self.add("bat_fly", make(BAT_UP), make(BAT_DOWN))
        self.add("chest", make(CHEST))
        self.add("armor", make(ARMOR_ITEM))
        self.add("coin", make(COIN))
        self.add("bag", make(BAG))
        self.add("chalice", make(CHALICE))
        self.add("seed", make(SEED))
        bone = make(BONE)
        self.add("bone", *[pygame.transform.rotate(bone, -90 * i) for i in range(4)])
        self.add("skull", make(SKULL))
        self.add("hellfire", make(HELLFIRE))
        self.add("flag_off", make(CHECKPOINT_OFF))
        self.add("flag_on", make(CHECKPOINT_ON))

        self.add("warden", make(WARDEN, scale=2), make(WARDEN_THROW, scale=2))
        self.add("maw", make(MAW_HEAD_CLOSED + MAW_BODY, scale=2),
                 make(MAW_HEAD_OPEN + MAW_BODY, scale=2))
        self.add("abbot", make(ABBOT, scale=2), make(ABBOT_CAST, scale=2))

        # weapon icons for HUD / pickups: weapon sprite in a small frame
        for w in ("lance", "dagger", "axe", "torch", "sickle"):
            icon = pygame.Surface((18, 12), pygame.SRCALPHA)
            icon.fill((0, 0, 0, 255))
            pygame.draw.rect(icon, PAL["Y"], icon.get_rect(), 1)
            s = self.frames[w][0]
            if s.get_width() > 16 or s.get_height() > 10:
                f = min(16 / s.get_width(), 10 / s.get_height())
                s = pygame.transform.scale(s, (max(1, int(s.get_width() * f)),
                                               max(1, int(s.get_height() * f))))
            icon.blit(s, ((18 - s.get_width()) // 2, (12 - s.get_height()) // 2))
            self.add("icon_" + w, icon)


# ---------------------------------------------------------------- tiles

EMPTY, DIRT, STONE, PLAT, LADDER, SPIKE, BOG, GRAVE = range(8)
SOLID = {DIRT, STONE, GRAVE}

THEMES = {
    "grave": dict(top=("e", "E"), body=("N", "n"), stone=("g", "G"), plank=("N", "n")),
    "forest": dict(top=("E", "e"), body=("n", "z"), stone=("z", "Z"), plank=("n", "N")),
    "chapel": dict(top=("G", "W"), body=("g", "b"), stone=("g", "G"), plank=("N", "n")),
}


def _speckle(s, rng, col, n):
    for _ in range(n):
        s.set_at((rng.randrange(TILE), rng.randrange(TILE)), PAL[col])


def build_tiles(theme):
    """Returns dict: (tile_id, variant) -> Surface. variant 'top' or 'in'."""
    th = THEMES[theme]
    rng = random.Random(sum(map(ord, theme)))
    t = {}
    bodyA, bodyB = th["body"]
    # dirt
    for var in ("top", "in"):
        s = pygame.Surface((TILE, TILE))
        if theme == "chapel":
            s.fill(PAL["g"])
            # brick pattern
            for row in range(0, TILE, 8):
                pygame.draw.line(s, PAL["b"], (0, row + 7), (TILE, row + 7))
                off = 0 if (row // 8) % 2 == 0 else 8
                pygame.draw.line(s, PAL["b"], (off + 7, row), (off + 7, row + 6))
            _speckle(s, rng, "G", 6)
            if var == "top":
                pygame.draw.line(s, PAL["G"], (0, 0), (TILE, 0))
                pygame.draw.line(s, PAL["W"], (0, 1), (TILE, 1))
        else:
            s.fill(PAL[bodyA])
            _speckle(s, rng, bodyB, 22)
            _speckle(s, rng, "K", 6)
            if var == "top":
                a, b = th["top"]
                pygame.draw.rect(s, PAL[a], (0, 0, TILE, 4))
                for x in range(TILE):
                    h = rng.choice((3, 4, 5, 6))
                    pygame.draw.line(s, PAL[a], (x, 0), (x, h))
                    if rng.random() < 0.4:
                        s.set_at((x, 0), PAL[b])
                pygame.draw.line(s, PAL[b], (0, 0), (TILE, 0))
        t[(DIRT, var)] = s
    # stone
    for var in ("top", "in"):
        s = pygame.Surface((TILE, TILE))
        a, b = th["stone"]
        s.fill(PAL[a])
        pygame.draw.rect(s, PAL["K"], (0, 0, TILE, TILE), 1)
        pygame.draw.line(s, PAL["K"], (0, 8), (TILE, 8))
        pygame.draw.line(s, PAL["K"], (8, 0), (8, 8))
        pygame.draw.line(s, PAL["K"], (4, 8), (4, TILE))
        pygame.draw.line(s, PAL["K"], (12, 8), (12, TILE))
        pygame.draw.line(s, PAL[b], (1, 1), (7, 1))
        pygame.draw.line(s, PAL[b], (9, 1), (14, 1))
        pygame.draw.line(s, PAL[b], (1, 9), (3, 9))
        pygame.draw.line(s, PAL[b], (5, 9), (11, 9))
        _speckle(s, rng, "b", 4)
        t[(STONE, var)] = s
    # one-way plank
    s = pygame.Surface((TILE, TILE), pygame.SRCALPHA)
    a, b = th["plank"]
    pygame.draw.rect(s, PAL["K"], (0, 0, TILE, 6))
    pygame.draw.rect(s, PAL[a], (0, 1, TILE, 4))
    pygame.draw.line(s, PAL["S"] if theme != "chapel" else PAL["G"], (0, 1), (TILE, 1))
    pygame.draw.line(s, PAL[b], (0, 4), (TILE, 4))
    s.set_at((3, 2), PAL["K"]); s.set_at((12, 3), PAL["K"])
    pygame.draw.rect(s, PAL["K"], (2, 6, 3, 4)); pygame.draw.rect(s, PAL[b], (3, 6, 1, 3))
    pygame.draw.rect(s, PAL["K"], (11, 6, 3, 4)); pygame.draw.rect(s, PAL[b], (12, 6, 1, 3))
    t[(PLAT, "top")] = t[(PLAT, "in")] = s
    # ladder
    s = pygame.Surface((TILE, TILE), pygame.SRCALPHA)
    for x in (2, 12):
        pygame.draw.rect(s, PAL["K"], (x, 0, 3, TILE))
        pygame.draw.line(s, PAL["N"], (x + 1, 0), (x + 1, TILE))
    for y in (3, 11):
        pygame.draw.rect(s, PAL["K"], (2, y - 1, 13, 3))
        pygame.draw.line(s, PAL["T"], (3, y), (13, y))
    t[(LADDER, "top")] = t[(LADDER, "in")] = s
    # spikes
    s = pygame.Surface((TILE, TILE), pygame.SRCALPHA)
    for i in range(4):
        x = i * 4
        pygame.draw.polygon(s, PAL["K"], [(x, 15), (x + 2, 3), (x + 4, 15)])
        pygame.draw.line(s, PAL["G"], (x + 2, 5), (x + 2, 14))
        s.set_at((x + 2, 4), PAL["W"])
    pygame.draw.rect(s, PAL["g"], (0, 14, TILE, 2))
    t[(SPIKE, "top")] = t[(SPIKE, "in")] = s
    # bog (two animation frames handled at draw time by offset)
    for var in ("top", "in"):
        s = pygame.Surface((TILE, TILE))
        col = ("e", "z") if theme != "chapel" else ("r", "R")
        s.fill(PAL[col[0]])
        for _ in range(10):
            x, y = rng.randrange(TILE), rng.randrange(TILE)
            s.set_at((x, y), PAL[col[1]])
        if var == "top":
            for x in range(TILE):
                y = int(1.5 + 1.5 * math.sin(x / TILE * 2 * math.pi))
                pygame.draw.line(s, PAL[col[1]], (x, 0), (x, y))
                s.set_at((x, y), PAL["E"] if theme != "chapel" else PAL["O"])
        t[(BOG, var)] = s
    # gravestone (solid)
    s = pygame.Surface((TILE, TILE), pygame.SRCALPHA)
    pygame.draw.rect(s, PAL["K"], (1, 3, 14, 13))
    pygame.draw.ellipse(s, PAL["K"], (1, 0, 14, 9))
    pygame.draw.rect(s, PAL["g"], (2, 4, 12, 12))
    pygame.draw.ellipse(s, PAL["g"], (2, 1, 12, 8))
    pygame.draw.line(s, PAL["G"], (3, 4), (3, 14))
    pygame.draw.line(s, PAL["G"], (4, 2), (10, 2))
    pygame.draw.line(s, PAL["K"], (8, 5), (8, 11))
    pygame.draw.line(s, PAL["K"], (6, 7), (10, 7))
    s.set_at((12, 12), PAL["E"]); s.set_at((13, 13), PAL["E"]); s.set_at((11, 14), PAL["e"])
    t[(GRAVE, "top")] = t[(GRAVE, "in")] = s
    return t


# ---------------------------------------------------------------- backgrounds

def _band_gradient(surf, top, bottom, h, dither=True):
    """ST-style banded sky with ordered-dither between bands."""
    bands = 8
    for y in range(h):
        f = y / max(1, h - 1) * (bands - 1)
        i = int(f)
        frac = f - i
        c0 = [top[k] + (bottom[k] - top[k]) * i / (bands - 1) for k in range(3)]
        c1 = [top[k] + (bottom[k] - top[k]) * min(bands - 1, i + 1) / (bands - 1) for k in range(3)]
        for x in range(surf.get_width()):
            use1 = dither and frac > 0.5 and ((x + y) % 2 == 0) or frac > 0.85
            surf.set_at((x, y), [int(v) for v in (c1 if use1 else c0)])


def _ridge(width, base, amps, phase=0.0):
    """Periodic height function over `width` (tileable)."""
    hs = []
    for x in range(width):
        h = base
        for k, a in amps:
            h += a * math.sin(2 * math.pi * k * x / width + phase * k)
        hs.append(int(h))
    return hs


def build_background(theme):
    """Returns list of (surface, parallax_factor). Each surface is 320 wide, tileable."""
    H = ROWS * TILE
    W = SCREEN_W
    rng = random.Random(99)
    layers = []
    if theme == "grave":
        sky = pygame.Surface((W, H))
        _band_gradient(sky, (20, 0, 45), (110, 40, 80), H)
        for _ in range(40):
            sky.set_at((rng.randrange(W), rng.randrange(H // 2)), (219, 219, 255))
        # moon
        pygame.draw.circle(sky, (255, 240, 180), (236, 42), 20)
        pygame.draw.circle(sky, (219, 200, 146), (230, 38), 4)
        pygame.draw.circle(sky, (219, 200, 146), (243, 50), 3)
        pygame.draw.circle(sky, (219, 200, 146), (241, 33), 2)
        # wisps of cloud across moon
        for y, x0, ln in ((40, 200, 60), (46, 215, 50), (58, 190, 70)):
            pygame.draw.line(sky, (73, 36, 90), (x0, y), (x0 + ln, y))
        layers.append((sky, 0.0))
        hills = pygame.Surface((W, H), pygame.SRCALPHA)
        hs = _ridge(W, 120, [(1, 10), (3, 6), (7, 2)])
        for x, h in enumerate(hs):
            pygame.draw.line(hills, (50, 20, 60), (x, h), (x, H))
        # ruined castle on the hill
        cx = 70
        base = hs[cx]
        for bx, bw, bh in ((cx - 14, 8, 30), (cx - 6, 14, 18), (cx + 8, 7, 36), (cx + 15, 10, 14)):
            pygame.draw.rect(hills, (50, 20, 60), (bx, base - bh, bw, bh + 4))
            for m in range(bx, bx + bw, 3):
                pygame.draw.rect(hills, (50, 20, 60), (m, base - bh - 3, 2, 3))
        hills.set_at((cx + 11, base - 28), (255, 200, 60))
        hills.set_at((cx - 10, base - 22), (255, 200, 60))
        layers.append((hills, 0.2))
        near = pygame.Surface((W, H), pygame.SRCALPHA)
        col = (25, 10, 35)
        hs = _ridge(W, 150, [(2, 5), (5, 3)])
        for x, h in enumerate(hs):
            pygame.draw.line(near, col, (x, h), (x, H))
        for tx in (30, 140, 250):
            _dead_tree(near, rng, tx, hs[tx], col)
        for cx in (90, 110, 200, 290):
            y = hs[cx]
            pygame.draw.rect(near, col, (cx, y - 14, 2, 14))
            pygame.draw.rect(near, col, (cx - 3, y - 11, 8, 2))
        layers.append((near, 0.5))
    elif theme == "forest":
        sky = pygame.Surface((W, H))
        _band_gradient(sky, (0, 20, 15), (40, 70, 50), H)
        pygame.draw.circle(sky, (180, 210, 160), (60, 30), 12)
        pygame.draw.circle(sky, (40, 70, 50), (66, 27), 11)
        layers.append((sky, 0.0))
        far = pygame.Surface((W, H), pygame.SRCALPHA)
        for i in range(9):
            x = i * 36 + rng.randrange(10)
            w = rng.randrange(6, 12)
            pygame.draw.rect(far, (20, 50, 35), (x, 0, w, H))
            for _ in range(3):
                by = rng.randrange(20, 120)
                d = rng.choice((-1, 1))
                pygame.draw.line(far, (20, 50, 35), (x + w // 2, by), (x + w // 2 + d * 18, by - 12), 2)
        fog = _ridge(W, 140, [(2, 6), (5, 3)])
        for x, h in enumerate(fog):
            for y in range(h, H):
                if (x + y) % 2 == 0:
                    far.set_at((x, y), (60, 90, 70))
        layers.append((far, 0.25))
        near = pygame.Surface((W, H), pygame.SRCALPHA)
        col = (5, 20, 12)
        for i in range(4):
            x = i * 80 + rng.randrange(30)
            w = rng.randrange(14, 22)
            pygame.draw.rect(near, col, (x, 0, w, H))
            pygame.draw.polygon(near, col, [(x - 8, H), (x, H - 30), (x + w, H - 30), (x + w + 8, H)])
            for _ in range(5):
                vx = x + rng.randrange(-10, w + 10)
                ln = rng.randrange(20, 70)
                for y in range(ln):
                    near.set_at((vx + int(math.sin(y / 6) * 2), y), col)
        layers.append((near, 0.55))
    else:  # chapel
        wall = pygame.Surface((W, H))
        wall.fill((25, 18, 35))
        for y in range(0, H, 8):
            off = 0 if (y // 8) % 2 else 8
            pygame.draw.line(wall, (15, 10, 22), (0, y), (W, y))
            for x in range(off, W, 16):
                pygame.draw.line(wall, (15, 10, 22), (x, y), (x, y + 7))
        layers.append((wall, 0.0))
        win = pygame.Surface((W, H), pygame.SRCALPHA)
        for wx in (40, 200):
            # gothic arched stained-glass window
            pygame.draw.rect(win, (10, 5, 15), (wx - 4, 26, 56, 120))
            pygame.draw.ellipse(win, (10, 5, 15), (wx - 4, 2, 56, 60))
            rect = pygame.Rect(wx, 30, 48, 112)
            glass = pygame.Surface(rect.size)
            for gy in range(0, rect.h, 6):
                for gx in range(0, rect.w, 6):
                    c = rng.choice([(146, 0, 0), (180, 30, 30), (30, 30, 146), (146, 120, 30), (90, 0, 60)])
                    pygame.draw.rect(glass, c, (gx, gy, 6, 6))
                    pygame.draw.rect(glass, (10, 5, 15), (gx, gy, 6, 6), 1)
            win.blit(glass, rect)
            pygame.draw.ellipse(win, (146, 0, 0), (wx, 6, 48, 52))
            pygame.draw.ellipse(win, (10, 5, 15), (wx, 6, 48, 52), 2)
            pygame.draw.circle(win, (219, 180, 40), (wx + 24, 30), 9)
            pygame.draw.circle(win, (10, 5, 15), (wx + 24, 30), 9, 2)
            pygame.draw.line(win, (10, 5, 15), (wx + 24, 30), (wx + 24, 142), 2)
            # pillars
        for px in (0, 160):
            pygame.draw.rect(win, (45, 35, 55), (px + 140, 0, 18, H))
            pygame.draw.line(win, (70, 60, 80), (px + 142, 0), (px + 142, H))
            pygame.draw.line(win, (15, 10, 22), (px + 156, 0), (px + 156, H))
        layers.append((win, 0.4))
    return layers


def _dead_tree(surf, rng, x, ground, col):
    h = rng.randrange(50, 80)
    pygame.draw.polygon(surf, col, [(x - 4, ground), (x - 1, ground - h), (x + 2, ground - h), (x + 5, ground)])

    def branch(bx, by, ang, ln, depth):
        if depth == 0 or ln < 3:
            return
        ex = bx + math.cos(ang) * ln
        ey = by - math.sin(ang) * ln
        pygame.draw.line(surf, col, (bx, by), (ex, ey), max(1, depth - 1))
        branch(ex, ey, ang + rng.uniform(0.2, 0.7), ln * 0.65, depth - 1)
        branch(ex, ey, ang - rng.uniform(0.2, 0.7), ln * 0.65, depth - 1)

    for i in range(3):
        by = ground - h + i * 12
        branch(x, by, math.pi / 2 + rng.uniform(-1.0, 1.0), rng.randrange(12, 22), 4)


# ---------------------------------------------------------------- app icon

def make_app_icon():
    """32x32 pixel-art icon: the knight in a moonlit graveyard."""
    s = pygame.Surface((32, 32), pygame.SRCALPHA)
    top, bottom = (20, 0, 45), (120, 40, 85)
    for y in range(32):
        f = y / 31
        band = int(f * 6) / 6
        nxt = min(1, band + 1 / 6)
        for x in range(32):
            t = nxt if (f * 6 % 1 > 0.5 and (x + y) % 2 == 0) else band
            s.set_at((x, y), [int(top[k] + (bottom[k] - top[k]) * t) for k in range(3)] + [255])
    for x, y in ((3, 3), (10, 2), (15, 6), (6, 9), (28, 14)):
        s.set_at((x, y), (219, 219, 255))
    pygame.draw.circle(s, (255, 240, 180), (24, 8), 5)
    s.set_at((22, 7), (219, 200, 146)); s.set_at((25, 10), (219, 200, 146))
    # dead tree silhouette
    pygame.draw.line(s, (40, 15, 50), (29, 27), (29, 14))
    pygame.draw.line(s, (40, 15, 50), (29, 18), (26, 15))
    pygame.draw.line(s, (40, 15, 50), (29, 16), (31, 13))
    # ground
    s.fill(PAL["n"], (0, 28, 32, 4))
    s.fill(PAL["e"], (0, 27, 32, 2))
    for x in range(0, 32, 3):
        s.set_at((x, 26), PAL["E"])
    # gravestone
    pygame.draw.rect(s, PAL["K"], (19, 18, 8, 10))
    pygame.draw.ellipse(s, PAL["K"], (19, 15, 8, 7))
    pygame.draw.rect(s, PAL["g"], (20, 19, 6, 8))
    pygame.draw.ellipse(s, PAL["g"], (20, 16, 6, 6))
    pygame.draw.line(s, PAL["K"], (23, 18), (23, 24))
    pygame.draw.line(s, PAL["K"], (21, 20), (25, 20))
    # knight, throwing his lance
    s.blit(make(K_HEAD + K_TORSO_THROW + K_LEGS_STAND), (2, 3))
    s.blit(make(LANCE), (17, 9))
    # rounded transparent corners + dark rim
    for cx, cy in ((0, 0), (31, 0), (0, 31), (31, 31)):
        for dx in range(2):
            for dy in range(2 - dx):
                s.set_at((abs(cx - dx), abs(cy - dy)), (0, 0, 0, 0))
    return s
