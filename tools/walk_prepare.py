#!/usr/bin/env python3
"""Prepare the Osprey Studio inputs for a hero's walk cycle.

The old pipeline handed Nano Banana several reference pictures (idle sprite, portrait, style
anchor) and asked for a 4:1 sheet of six poses. The Studio's `edit` style takes ONE input
image, so instead we hand it a prepared canvas holding the hero's own idle map figure and ask
it, once per frame, to change only the legs. Everything above the legs is the game's existing
painting, so the look, faces and colours carry over; only the legs are new.

What this writes to OUT_DIR (default art/incoming/walk-trial/<heroId>/):
  canvas.png     the idle figure, upscaled 3x with crisp (nearest-neighbour) pixels and centred
                 on flat parchment (#F0E2C0). Pass it to studio_image as image_path.
  prompts.json   one edit instruction per frame (6). Fill in the seed and output file name
                 of each accepted frame as you go, so the run can be repeated.

    python tools/walk_prepare.py hd-pathfinder
    python tools/walk_prepare.py fr-jb --out art/incoming/walk-trial/fr-jb

See tools/walk_README.md for the whole procedure.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PARCHMENT = (240, 226, 192)  # #F0E2C0, the flat background the cut-out step expects

# What to call each hero's figures in the instruction. The edit model moves the legs of a
# figure it is pointed at by place and look ("the man in front (...)") far more reliably than
# "every figure" (which it answers by changing the easiest figure, or none), and short
# instructions work better than ones that first describe the whole picture.
#   lead      the figure whose legs the first pass changes
#   others    the rest of the group, told to keep their legs (None for a lone figure). Asking
#             the model to move them too, or in a second edit, moved the lead back instead.
#   pron      his / her
#   feet      what the leg wear is called, so the model keeps it ("leggings and moccasins")
#   props     the carried things to keep, named so they survive the edit
#   kind      "foot" or "horse"
HEROES = {
    "fr-elise": dict(
        lead="the brown horse", others=None, pron="its", feet="hooves",
        props="the rider, his coat and tricorne", kind="horse"),
    "fr-antoine": dict(
        lead="the man in front (the engineer in the tricorne with the rolled map)",
        others="the assistant with the tripod", pron="his", feet="stockings and buckled shoes",
        props="rolled map, tripod and instrument", kind="foot"),
    "fr-jb": dict(
        lead="the man in front (the voyageur in the darker blue capote with the paddle)",
        others="the voyageur behind him", pron="his", feet="trousers and leather boots",
        props="paddle, packs and red tuques", kind="foot"),
    "hd-captain": dict(
        lead="the man in the middle (the war captain in the feathered cap and green-gold "
             "matchcoat)",
        others="the two companions beside him", pron="his", feet="leggings and moccasins",
        props="muskets and packs", kind="foot"),
    "hd-clanmother": dict(
        lead="the woman in the middle (the clan mother in the red blanket)",
        others="the two men beside her", pron="her", feet="leggings and moccasins",
        props="red blanket, muskets and packs", kind="foot"),
    "hd-pathfinder": dict(
        lead="the man in front (the young pathfinder in the blue coat with the paddle)",
        others="the man behind him", pron="his", feet="leggings and moccasins",
        props="paddle, musket", kind="foot"),
    "en-colonel": dict(
        lead="the white horse", others=None, pron="its", feet="hooves",
        props="the rider, his red coat, tricorne and red saddle cloth", kind="horse"),
    "en-captain": dict(
        lead="the brown horse", others=None, pron="its", feet="hooves",
        props="the rider, his brown coat and black hat", kind="horse"),
    "en-ranger": dict(
        lead="the man in front (the bearded ranger in the knitted cap and red-brown coat)",
        others="the man in the green coat behind him", pron="his", feet="breeches, leggings and boots",
        props="muskets, powder horn and packs", kind="foot"),
    "wb-sagamore": dict(
        lead="the man in the middle (the sagamore in the long dark blue coat with the wampum collar)",
        others="the two men beside him", pron="his", feet="leggings and moccasins",
        props="muskets, packs and the red and white sash", kind="foot"),
    "wb-guide": dict(
        lead="the man in front (the guide in the blue checked shirt with the red headband and the paddle)",
        others="the man behind him", pron="his", feet="leggings and moccasins",
        props="paddle and sash", kind="foot"),
    "wb-trader": dict(
        lead="the woman in front (the trader in the brown shawl and long patterned skirt)",
        others="the two men behind her", pron="her", feet="skirt hem and moccasins",
        props="brown shawl, muskets and packs", kind="foot"),
}

# Three poses, each used twice (frames 1-3 and 4-6, with different seeds): in the map's 3/4
# view the two contact poses look alike, so this reads as a full cycle. They are worded as a
# change from the idle figure ("now ... instead of ..."), which already strides: a pose that
# only describes a stride gets the idle stride back unchanged. The model ignores "left/right
# leg", and "near/far leg" made it recolour the leggings, so there is none of that here.
FOOT_POSES = [
    "{p} legs are now wide apart in a long stride: the front foot is far forward to the right "
    "with the heel down and the toes up, and the back foot is far behind with the heel raised "
    "and only the toes touching the ground",
    "{p} feet are now only a short step apart instead of a long stride: the front foot is flat "
    "on the ground with the knee slightly bent to take the weight, and the back foot is pushing "
    "off with the heel raised high",
    "{p} feet are now close together under {p} body instead of apart; {p} front leg stands "
    "straight with the foot flat on the ground, and {p} back foot is lifted off the ground with "
    "the knee bent, passing beside the standing leg",
]
HOOF_POSES = [
    "its legs are now in a long walking stride: the front legs spread wide, one reaching "
    "forward and one pushing back, and the hind legs likewise",
    "one foreleg is now planted under the chest and the other foreleg is lifting with a bent "
    "knee, while one hind leg steps forward under the belly",
    "its legs are now gathered under the body instead of spread: one foreleg is raised high "
    "with the knee bent and the other three hooves are on the ground",
]


def keep(spec: dict) -> str:
    return (f"Keep their {spec['feet']} the same. Keep everything else exactly the same: faces, "
            f"clothing, colours, {spec['props']}, size and position, the painterly pixel-art "
            f"style with crisp pixels and clean dark outlines, a soft dark shadow under the feet "
            f"and the plain flat parchment background (#F0E2C0).")


def frame_instruction(spec: dict, frame: int) -> str:
    """First pass for frame 1-6: move the lead figure's legs into that frame's pose."""
    if spec["kind"] == "horse":
        pose = HOOF_POSES[(frame - 1) % 3]
        return (f"Change the pose of the legs of {spec['lead']}: {pose}. The rider stays "
                f"seated the same way. {keep(spec)}")
    pose = FOOT_POSES[(frame - 1) % 3].format(p=spec["pron"])
    rest = f" {spec['others'][0].upper()}{spec['others'][1:]} keeps the legs as they are." if spec["others"] else ""
    return f"Change the pose of the legs of {spec['lead']}: {pose}.{rest} {keep(spec)}"


def trim(im: Image.Image) -> Image.Image:
    a = np.array(im)[..., 3]
    ys, xs = np.nonzero(a > 8)
    return im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def prepare(hero: str, out_dir: Path, scale: int = 3, force: bool = False) -> dict:
    if hero not in HEROES:
        raise SystemExit(f"unknown hero {hero!r}; known: {', '.join(HEROES)}")
    spec = HEROES[hero]
    idle = trim(Image.open(ROOT / "public/assets/sprites/heroes" / f"{hero}.webp").convert("RGBA"))
    big = idle.resize((idle.width * scale, idle.height * scale), Image.NEAREST)
    # portrait canvas with room all round (the model draws a longer stride than the idle
    # sprite has, and feet near an edge get cropped); sides a multiple of 64
    w = max(big.width * 3 // 2, big.height * 3 // 4)
    h = int(big.height * 1.25)
    w, h = (w + 63) // 64 * 64, (h + 63) // 64 * 64
    canvas = Image.new("RGBA", (w, h), PARCHMENT + (255,))
    canvas.alpha_composite(big, ((w - big.width) // 2, (h - big.height) // 2))
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "canvas.png"
    canvas.convert("RGB").save(path)
    try:
        shown = path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        shown = str(path)
    info = {"hero": hero, "style": "edit", "image_path": shown, "canvas_size": [w, h],
            "idle_size": list(idle.size), "upscale": scale, "frames": []}
    for f in range(1, 7):
        info["frames"].append({"frame": f, "prompt": frame_instruction(spec, f), "seed": None,
                               "output": None})
    pj = out_dir / "prompts.json"
    if pj.exists() and any(fr.get("seed") for fr in json.loads(pj.read_text("utf-8")).get("frames", [])) and not force:
        pj = out_dir / "prompts.new.json"  # never overwrite a record that has seeds filled in
    pj.write_text(json.dumps(info, indent=1, ensure_ascii=False), "utf-8")
    info["written"] = str(pj)
    return info


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("hero", help="hero id, e.g. hd-pathfinder")
    ap.add_argument("--out", type=Path, help="output folder (default art/incoming/walk-trial/<hero>)")
    ap.add_argument("--scale", type=int, default=3, help="integer upscale of the idle sprite (default 3)")
    ap.add_argument("--force", action="store_true", help="overwrite a prompts.json that already has seeds")
    a = ap.parse_args()
    out = a.out or ROOT / "art/incoming/walk-trial" / a.hero
    info = prepare(a.hero, out, a.scale, a.force)
    for fr in info["frames"]:
        print(f"--- frame {fr['frame']}\n{fr['prompt']}\n")
    print(f"canvas.png -> {out}; prompts -> {info['written']}")
