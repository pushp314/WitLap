"""Separated assertions. Never import expectations into observation or candidate code."""

import json, hashlib, re, sys
from pathlib import Path


def read(n):
    return json.loads(Path(n).read_text())


expected = read("review/expected.json")
meta = read("identity.json")
inputs = read("inputs/cases.json")
result = {}


def test(cond, msg):
    if not cond:
        issues.append(msg)


def compare(v, k):
    test(json.dumps(v, sort_keys=True) == json.dumps(e[k], sort_keys=True), k)


def priv(d):
    return d["state"]["active"]


def check(d):
    test(d["build"] == meta, "candidate")
    test(not d["errors"], "browser errors")
    if "exception" in d:
        return test(False, "runner failure")
    writes = [w for x in d["segments"] for w in x["writes"]]
    test(
        all(
            u.startswith("http://127.0.0.1:5212/") and method == "GET"
            for method, u in d["requests"]
        ),
        "traffic",
    )
    test(
        all(w["store"] == "slots" and w["key"] == "put" for w in writes),
        "unexpected write",
    )
    if id == "S12":
        test(d["result"] == e, "aggregate")
        return
    if id.startswith("S"):
        v = c["actions"][0]
        l = d["reopened"]["state"]["history"][0]
        r = l["lines"]
        test(
            d["committed"] == r == d["home"]["state"]["history"][0]["lines"],
            "commit changed",
        )
        test(l["packet"] == read("inputs/day.json"), "pinned content")
        compare(d["default_open"], "report_default_open")
        for k in ["first", "final"]:
            test([x[k] for x in r] == v[k], k)
            for side in (d, d["later"]):
                for text in ["report_text", "pdf_facts"]:
                    got = re.findall("^" + k.title() + r" · (\S+)", side[text], re.M)
                    labels = [
                        next((o["label"] for o in card["options"] if o["id"] == a), a)
                        for a, card in zip(v[k], l["packet"]["cards"])
                    ]
                    test(got == labels, k + " " + text)
        for w in writes:
            s = w["state"]
            active = s["active"] or s["history"][0]
            test(
                len(s["history"]) <= 1 and active["lines"] == r[: len(active["lines"])],
                "transient overwrite",
            )
            if active["locked"]:
                test(active["locked"] == v["first"][len(active["lines"])], "first lock")
        compare([len(x["active"]["lines"]) + 1 for x in d["locks"]], "advice_slots")
        for x in d["locks"]:
            a = x["active"]
            i = len(a["lines"])
            test(a["locked"] == v["first"][i] and a["phase"] == "advice", "advice lock")
            test(
                len(x["emphasis"]) == 2 and x["emphasis"][0] == x["emphasis"][1],
                "advice emphasis",
            )
        f = d["outcome"]["facts"]
        for k in ["initial", "final", "gained", "lost"]:
            compare(f[k], k)
        compare(len(f["changed"]), "changed")
        compare(len(f["adopted"]), "adopted_bad")
        compare(f["risk"], "eligible_risk")
        compare(
            {k: "/".join(map(str, v)) for k, v in f["bySkill"].items()}, "skills_final"
        )
        compare(d["outcome"]["home_primary"], "home_primary")
        if id == "S09":
            test(d["miss"] and not d["outcome"]["available"], "offline miss")
        if id == "S10":
            test(
                all(method == "unrelated" for k, method in d["outcome"]["available"]),
                "wrong method",
            )
        if id not in ("S09", "S10"):
            test(
                d["primary"] == "drill:" + ("P5" if id == "S08" else e["home_primary"]),
                "rendered primary",
            )
        return
    if id == "R01":
        test(
            "Start my lap" in d["entry"]["text"]
            and priv(d["entry"]) is None
            and not writes,
            "start",
        )
        return
    if id == "R12":
        test(
            meta.get("stableEditsVerified") is True
            and d["delta"] == ["public/.assetsignore", "src/config.ts"]
            and d["legacy"] == [404, "Legacy route stub"],
            "legacy delegation",
        )
        return
    if id in ("R09", "R10"):
        test(d["original"]["state"] == d["restored"]["state"], "report changed profile")
        if id == "R09":
            test(
                d["back"] == [e["scroll"], e["focus"], e["route"]]
                and d["before_scroll"] == e["scroll"],
                "scroll / opener / route",
            )
        else:
            test(
                d["before"] == d["after"] and d["offered"]["cards"][0]["key"] == "D",
                "substitution",
            )
            for t in d["after"].values():
                test(
                    "Answer · 15" in t
                    and t.count("4/5") == 2
                    and "1 gained · 1 lost" in t,
                    "key or score",
                )
        return
    if id.startswith("R"):
        if id == "R06":
            a = d["memory"]["active"]
            test(
                "unavailable" in d["status"] and "only" in d["status"] and not writes,
                "blocked storage",
            )
        else:
            a = priv(d["restored"])
        test(a["packet"] == read("inputs/day.json"), "packet or day")
        if id in ("R03", "R04", "R05", "R06"):
            test(
                a["locked"] == "A"
                and a["phase"] == "advice"
                and not a["lines"]
                and not a["help"],
                "advice",
            )
            if id == "R05":
                f = d["conflict"]
                test(
                    f["before"] == f["after"] and f["error"] and priv(d["lock"]) == a,
                    "conflict",
                )
        else:
            test(a["phase"] == e.get("phase", "ask"), "phase")
            compare(len(a["lines"]) + 1, "slot")
            if id == "R02":
                test("Resume" in d["restored"]["text"] and not a["locked"], "midnight")
            if "firsts" in e:
                compare([r["first"] for r in a["lines"]], "firsts")
            if id == "R07":
                test(
                    a["reread"]
                    and a["help"]
                    and "blue room" in d["offline_text"].lower(),
                    "help",
                )
            if id == "R08":
                test(d["offered"]["cards"][0]["version"] == 2, "replacement")
            if id == "R11":
                test(
                    len(d["rejected"]) == 3
                    and all(x[1] for x in d["rejected"])
                    and d["before"]["state"] == d["restored"]["state"],
                    "invalid accepted",
                )
        if id in ("R03", "R07", "R08"):
            test(d["offline"], "connection")
        return
    if id.startswith("F"):
        if id == "F05":
            a = d["race"]
            test(
                a["outcomes"].count("accepted") == 1
                and len(writes) == 1
                and "45 of 48" in d["retry"]
                and "Practise 4" not in d["retry"],
                "second writer",
            )
            f = a["after"]["focus"][0]
            compare({k: f[k] for k in ("a", "b")}, "official")
            return
        test(d["before"] == d["after"] and not writes, "rehearsal changed originals")
        test(
            all(not x["timedLock"] and not x["timedPad"] for x in d["segments"]),
            "timed entry",
        )
        if id != "F06":
            test(d["rounds"] == [e["end_actions"]] * 3, "repeats")
        if c["initial"]["official"]:
            test(
                "45 of 48" in d["original"]
                and "10 of 12" in d["original"]
                and "23/24" in d["original"]
                and "22/24" in d["original"],
                "official",
            )
        else:
            test(
                d["after"]["raw"]["official"] is None
                and "One-minute round" in d["entry"],
                "eligibility",
            )
        return
    if id == "U01":
        test(all(len(set(a)) == 1 for a in d["pixels"].values()), "score layer visible")
        test(
            not d["cancel"]["send"]
            and d["cancel"]["copy"] == []
            and d["interception"]["copy"] == ["http://127.0.0.1:5212/v5/"],
            "share calls",
        )
    if id == "U02":
        test(
            "View report" in d["guest"]["text"]
            and "backup" not in d["guest"]["text"].lower()
            and "backup" in d["account"]["text"].lower(),
            "guest",
        )
        test(
            "returned" in d
            and "View report" in d["returned"]["text"]
            and d["returned"]["state"] == d["before"]["state"],
            "Back to home",
        )


for c in inputs:
    issues = []
    id = c["id"]
    e = expected[id]
    path = Path("runs", id + ".json")
    scope = {
        "R12": "V4 boundary only",
        "S12": "aggregate model",
        "R05": "merge conflict model",
        "S09": "guest + inventory model",
        "S10": "guest + inventory model",
        "F05": "vault race + UI",
    }.get(id, "guest")
    try:
        check(read(path))
    except Exception as ex:
        issues.append(str(ex))
    result[id] = {
        "scope": scope,
        "issues": issues,
        "trace_sha256": (
            hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None
        ),
    }
    print(id, scope, "CHECK" if issues else "OBSERVED", *issues)
issues = []
for key, flag in [("S01", False), ("paired", True)]:
    d = read("runs/" + key + ".json")
    row = d["reopened"]["state"]["history"][0]["lines"][1]
    test(
        row["help"] == row["reread"] == flag
        and all(
            ("REREAD" in s.upper()) == flag
            for side in (d, d["later"])
            for s in [side["report_text"], side["pdf_facts"]]
        ),
        key + " reread",
    )
r = read("runs/approval.json")
test(
    r["accepted"]["eligible"]
    and r["accepted"]["days"] == [7, 7]
    and r["valid"] == "simulated",
    "7+7",
)
test(
    not r["missing"]["eligible"]
    and r["missing"]["days"] == [6, 6]
    and r["missing"]["coverage"] == [3, 0],
    "6+6",
)
test(r["stale"] == "PREVIEW_CHANGED", "stale")
test(not r["withdrawn"] and not r["questionWithdrawal"]["eligible"], "withdrawal")
test(r["immutable"] and "read only" in r["immutable"], "immutable")
test(
    not r["unknown"]["eligible"] and "EXPOSURE_UNCLEARED" in r["unknown"]["reasons"],
    "unknown",
)
test(r["pinned"] == ["A", "D"], "key")
print("Reread pair and approval controls", issues or "observed")
Path("comparison.json").write_text(
    json.dumps(dict(rows=result, extra_issues=issues), indent=2)
)
sys.exit(
    int(bool(issues or len(result) != 32 or any(x["issues"] for x in result.values())))
)
