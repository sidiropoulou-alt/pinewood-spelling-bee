import json, re, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
data = json.loads((root / "build/words.json").read_text())
tpl = (root / "build/site.template.html").read_text()
app = (root / "build/app.js").read_text()
audio = json.loads((root / "build/audio-index.json").read_text())

if "__WORDS_JSON__" not in app:
    raise SystemExit("app.js is missing the __WORDS_JSON__ placeholder")
app = app.replace("__WORDS_JSON__", json.dumps(data, ensure_ascii=False, separators=(",", ":")))
app = app.replace("__AUDIO_JSON__", json.dumps(audio, ensure_ascii=False, separators=(",", ":")))
if "__WORDS_JSON__" in tpl:
    tpl = tpl.replace("__WORDS_JSON__", "{}")

html = tpl.replace("</body>", "<script>\n" + app + "\n</script>\n</body>")
(root / "site").mkdir(exist_ok=True)
(root / "site/index.html").write_text(html)
print("wrote index.html", len(html), "bytes")

ids_html = set(re.findall(r'\bid="([^"]+)"', html))
ids_js = set(re.findall(r'\$\("([^"]+)"\)', html))
print("JS ids missing from markup:", sorted(ids_js - ids_html) or "none")
print("duplicate ids:", [i for i in ids_html if html.count('id="%s"' % i) > 1] or "none")

total = sum(len(ws) for sets in data.values() for ws in sets.values())
print("word total:", total, "| feuilleton present:", "feuilleton" in html)
for g in "123456":
    assert len(data[g]["core"]) == 80 and len(data[g]["challenge"]) == 30, g
assert len(data["all"]["impossible"]) == 3
print("structure: 6 grades x (80 core + 30 challenge) + 3 tie-breakers OK")
missing_audio = [w["word"] for sets in data.values() for ws in sets.values() for w in ws if w["word"] not in audio]
clips = sorted({v[0] for v in audio.values()})
print("audio: %d clips for %d sprites, missing: %s" % (len(audio), len(clips), missing_audio or "none"))
