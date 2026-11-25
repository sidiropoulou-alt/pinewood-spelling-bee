"""Render the spoken words with the Piper voice as one MP3 sprite per list.

The shared page runs in a frame that blocks the browser speech engine, so the
practice desk plays these recordings instead. Each sprite packs a whole list,
which keeps the shared folder to a handful of files; audio-index.json records
where every word starts.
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
GAP = 0.18  # silence between words, also covers seek error
LEAD = 0.12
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
    voice = PiperVoice.load(str(MODEL), config_path=str(CONFIG))
    syn = SynthesisConfig(length_scale=1.08, noise_scale=0.667)
    OUT.mkdir(parents=True, exist_ok=True)

    index = {}
    lists = []
    for grade, sets in data.items():
        for name, entries in sets.items():
            lists.append((f"g{grade}-{name}", entries))

    for chunk, entries in lists:
        rate = 22050
        gap = b"\x00\x00" * int(rate * GAP)
        lead = b"\x00\x00" * int(rate * LEAD)
        pcm = bytearray()
        positions = []
        for entry in entries:
            buf = io.BytesIO()
            with wave.open(buf, "wb") as wav:
                voice.synthesize_wav(entry["word"], wav, syn_config=syn)
            buf.seek(0)
            with wave.open(buf, "rb") as wav:
                rate = wav.getframerate()
                clip = wav.readframes(wav.getnframes())
            pcm += lead
            start = len(pcm) / (rate * 2)
            pcm += clip
            positions.append((entry["word"], start, len(clip) / (rate * 2)))
            pcm += gap
        (OUT / (chunk + ".mp3")).write_bytes(encode_mp3(bytes(pcm), rate))
        for word, start, dur in positions:
            index[word] = [chunk, round(start, 3), round(dur, 3)]
        print(f"{chunk}: {len(entries)} words, {len(pcm) / (rate * 2):.1f}s", flush=True)

    (ROOT / "audio-index.json").write_text(json.dumps(index, ensure_ascii=False))
    print("indexed", len(index), "words in", len(lists), "sprites", flush=True)


if __name__ == "__main__":
    sys.exit(main())
