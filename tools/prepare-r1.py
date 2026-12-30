"""Build the optional private PS01.2 payload in the ignored staging directory."""
from pathlib import Path
import hashlib, base64, json, sys, zipfile

def sha(data):
    return hashlib.sha256(data).hexdigest()

def require(ok):
    if not ok:
        raise ValueError("Unexpected PS01.2 source or asset mapping")

bundle, tasks = map(Path, sys.argv[1:])
require(sha(bundle.read_bytes()) == "a6fc5413b80a79453c4c5219205096fb134b2b0a69647dc3414d4de70bdbe714")
require(sha(tasks.read_bytes()) == "afea6ac69c231fae49cb4613c1fa1ce339b88340261f3ed8bc6d0bb21b065604")
archive = zipfile.ZipFile(bundle)
def read(path):
    return archive.read("WitLap-Pip/" + path)

manifest = json.loads(read("manifest.json"))
require(manifest["edition"] == "PS01.2" and manifest["releaseApproved"] is False)
units = json.JSONDecoder().raw_decode(tasks.read_text().split("const {units,refs}=", 1)[1])[0]["units"]
by_id = {u["code"]:u for u in units}
require(len(manifest["lessons"]) == 15)
require(len({x["id"] for u in units for x in u["items"]}) == 51)
for lesson in manifest["lessons"]:
    require([v["id"] for v in by_id[lesson["lessonId"]]["items"]] == lesson["practiceIds"])
    require(sha(read(lesson["video"])) == lesson["videoSha256"])
    require(len(lesson["visualSteps"]) == 3)
    for s in lesson["visualSteps"]:
        require(sha(read(s["image"])) == s["sha256"])
    for k in ["poster","captions","subtitles"]:
        require(len(read(lesson[k])) > 0)
require(manifest["mixed"]["practiceIds"] == [x["id"] for x in by_id["X"]["items"]])
r1 = next(x for x in manifest["lessons"] if x["lessonId"]=="R1")
require(r1["practiceIds"] == ["R11","R12","R13"] and r1["page"]==3 and r1["answerPage"]==20)
payload = {}
def add(name, mime, data):
    payload["/v5/ps01.2/" + name] = [mime,base64.b64encode(data).decode()]
add("memory.mp4", "video/mp4", read(r1["video"]))
add("captions.vtt", "text/vtt; charset=utf-8", read(r1["captions"]))
add("poster.jpg", "image/jpeg", read(r1["poster"]))
add("workbook.pdf", "application/pdf", read(manifest["sourceBook"]))
steps=[]
for i, step in enumerate(r1["visualSteps"], 1):
    name = f"step{i}.jpg"
    add(name, "image/jpeg", read(step["image"]))
    steps.append(dict(image=name, description=step["description"]))
add("lesson.json","application/json",json.dumps(dict(lessonId="R1",visualSteps=steps,
    transcript=r1["transcript"],rule=by_id["R1"]["rule"],items=by_id["R1"]["items"])).encode())
out=Path(".wrangler/v5")
out.mkdir(parents=True,exist_ok=True)
(out/"lesson.json").write_text(json.dumps(payload))
print("PS01.2 verified 15 clips, 45 stills and 51 practice IDs. Only R1 and linked workbook packaged.")
