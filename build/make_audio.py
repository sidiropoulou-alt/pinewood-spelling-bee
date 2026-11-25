"""Render one spoken clip per word with the Piper voice, as small MP3s.

The shared page runs in a frame that blocks the browser speech engine, so the
practice desk plays these files instead. Slugs match audioUrl() in app.js.
"""
import io
import json
import pathlib
import re
import sys
import wave

import lameenc
from piper import PiperVoice, SynthesisConfig

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT.parent / "site" / "audio"
MODEL = pathlib.Path("/tmp/en_US-amy-medium.onnx")
CONFIG = pathlib.Path("/tmp/en_US-amy-medium.onnx.json")


def slug(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


def encode_mp3(pcm: bytes, rate: int) -> bytes:
    enc = lameenc.Encoder()
    enc.set_bit_rate(32)
    enc.set_in_sample_rate(rate)
    enc.set_channels(1)
    enc.set_quality(2)
    return enc.encode(pcm) + enc.flush()


def main() -> None:
    data = json.loads((ROOT / "words.json").read_text())
    words = []
    for lists in data.values():
        for entries in lists.values():
            for entry in entries:
                if entry["word"] not in words:
                    words.append(entry["word"])

    voice = PiperVoice.load(str(MODEL), config_path=str(CONFIG))
    syn = SynthesisConfig(length_scale=1.08, noise_scale=0.667)
    OUT.mkdir(parents=True, exist_ok=True)

    total = len(words)
    for i, word in enumerate(words, 1):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            voice.synthesize_wav(word, wav, syn_config=syn)
        buf.seek(0)
        with wave.open(buf, "rb") as wav:
            rate = wav.getframerate()
            pcm = wav.readframes(wav.getnframes())
        target = OUT / (slug(word) + ".mp3")
        target.write_bytes(encode_mp3(pcm, rate))
        if i % 50 == 0 or i == total:
            print(f"{i}/{total} {word}", flush=True)

    print("wrote", total, "clips", flush=True)


if __name__ == "__main__":
    sys.exit(main())
