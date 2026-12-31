"""Private local only. No media in git or deployed by default.
Inputs are the verified PS01.2 ZIP, practice HTML, source workbook and Drive master inventory.
"""
from pathlib import Path
import sys,zipfile,hashlib,base64,json,re,subprocess,tempfile,collections
pack,html,pdf,masters=map(Path,sys.argv[1:])
def sha(b):return hashlib.sha256(b).hexdigest()
def require(v,why):
    if not v:raise ValueError(why)
require(sha(pack.read_bytes())=="a6fc5413b80a79453c4c5219205096fb134b2b0a69647dc3414d4de70bdbe714","bundle")
require(sha(html.read_bytes())=="afea6ac69c231fae49cb4613c1fa1ce339b88340261f3ed8bc6d0bb21b065604","questions")
z=zipfile.ZipFile(pack)
require(z.testzip() is None and len(set(z.namelist()))==len(z.namelist()),"archive")
def read(s):return z.read("WitLap-Pip/"+s)
m=json.loads(read("manifest.json"))
require(m["edition"]=="PS01.2" and m["releaseApproved"] is False and m["privateReview"],"release")
units=json.JSONDecoder().raw_decode(html.read_text().split("const {units,refs}=",1)[1])[0]["units"]
units={u["code"]:u for u in units}
records={v["id"]:v for v in json.loads(masters.read_text())}
require(len(records)==len(m["lessons"])==15 and set(records)==set(units)-{"X"},"master list")
require(read(m["sourceBook"])==pdf.read_bytes(),"workbook")
require(re.search(r"Pages:\s+30\b",subprocess.check_output(["pdfinfo",str(pdf)]).decode()),"page count")
items=[t for u in units.values() for t in u["items"]]
require(len(items)==len({t["id"] for t in items})==51,"ID coverage")
payload={};index=[];audit=[]
def add(path,kind,data):
    payload["/v5/series/"+path]=[kind,base64.b64encode(data).decode()]
def save(k,val):add(k+".json","application/json",json.dumps(val).encode())
def cues(data):
    lines=data.decode("utf-8-sig").replace("\r","").strip().split("\n\n")
    out=[]
    for line in lines:
        if line=="WEBVTT":continue
        a=line.splitlines()
        if a[0].isdigit():a=a[1:]
        def ms(t):
            h,m,s=map(float,t.replace(",",".").split(":"))
            return round((3600*h+60*m+s)*1000)
        start,end=map(ms,a[0].split(" --> "))
        require(0<=start<end<=20050 and (not out or out[-1][1]<=start),"timing")
        out.append((start,end," ".join(a[1:])))
    return out
for i,l in enumerate(m["lessons"]+[m["mixed"]]):
    k=l.get("lessonId","X")
    u=units[k]
    require([t["id"] for t in u["items"]]==l["practiceIds"],k+" practice")
    data=dict(id=k,title=l.get("lesson",u["name"]),rule=u["rule"],items=u["items"],page=l.get("page",18),answer=l["answerPage"])
    require(data["page"]==i+3 and 20<=data["answer"]<=27,k+" pages")
    if k!="X":
        v=records[k];mp4=read(l["video"])
        require(v["sha"]==l["sha256"] and v["bytes"]==l["bytes"] and v["match"],k+" master")
        require(sha(mp4)==l["videoSha256"] and l["videoSha256"]!=v["sha"],k+" rendition")
        with tempfile.NamedTemporaryFile(suffix=".mp4") as f:
            f.write(mp4);f.flush()
            probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_entries","stream=codec_type,codec_name,width,height:format=duration","-of","json",f.name]))
            subprocess.run(["ffmpeg","-v","error","-xerror","-i",f.name,"-f","null","-"],check=True)
        require(abs(float(probe["format"]["duration"])-20)<.15 and {s["codec_type"] for s in probe["streams"]}=={"video","audio"},k+" streams")
        captions=cues(read(l["captions"]))
        require(captions==cues(read(l["subtitles"])),k+" SRT")
        require(" ".join(" ".join(t[2] for t in captions).split())==" ".join(" ".join(l["transcript"]).split()),k+" transcript")
        require(len(l["visualSteps"])==3,k+" steps")
        require(read(l["poster"]).startswith(b"\xff\xd8"),k+" poster")
        for n,s in enumerate(l["visualSteps"]):
            require(sha(read(s["image"]))==s["sha256"],k+" step")
            add(k+str(n)+".jpg","image/jpeg",read(s["image"]))
        data.update(steps=[s["description"] for s in l["visualSteps"]],transcript=l["transcript"])
        add(k+".jpg","image/jpeg",read(l["poster"]))
        add(k+".mp4","video/mp4",mp4)
        add(k+".vtt","text/vtt; charset=utf-8",read(l["captions"]))
        audit.append(dict(id=k,master=v["sha"],clip=sha(mp4),size=len(mp4),cues=len(captions),streams=probe["streams"],pages=[data["page"],data["answer"]]))
    index.append(dict(id=k,title=data["title"]))
    save(k,data)
save("index",index)
add("workbook.pdf","application/pdf",pdf.read_bytes())
out=Path(".wrangler/v5");out.mkdir(exist_ok=True,parents=True)
(out/"series.json").write_text(json.dumps(payload))
(out/"integrity.json").write_text(json.dumps(audit,indent=2))
print("Verified 15 Drive master records, 15 full clip decodes, VTT/SRT and transcript parity,",sum(a["cues"] for a in audit),"cues, 45 stills, identical 30-page workbook,",len(payload),"private files.")
print(collections.Counter(t["mode"] for t in items))
