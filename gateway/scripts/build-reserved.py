"""Build gateway/data/reserved.tsv (label<TAB>kind) from our name lists. Run with python3 -I.

  python3 -I gateway/scripts/build-reserved.py <list1-internal.txt> <list2-protected.txt> <daos-v2.ndjson> > gateway/data/reserved.tsv

kind: dao (claim from the DAO's own address), brand (Tranco top-100k site: claim by DNS on its domain),
protected (countries, organisations, regulated words, system names: never claimable). Only labels the registrar
accepts (5 to 63 of a-z 0-9 -, no hyphen at either end) are kept.
"""
import json, re, sys

VALID = re.compile(r"^[a-z0-9][a-z0-9-]{3,61}[a-z0-9]$")
kinds = {}

def add(label, kind):
    label = label.strip().lower()
    if not VALID.match(label):
        return
    rank = {"protected": 0, "dao": 1, "brand": 2}  # protected beats dao, dao beats brand
    if label not in kinds or rank[kind] < rank[kinds[label]]:
        kinds[label] = kind

def lists(path):
    for line in open(path, encoding="utf-8"):
        if line.startswith("#") or not line.strip():
            continue
        label, cats = (line.rstrip("\n").split("\t") + [""])[:2]
        yield label, set(cats.split("|"))

for label, cats in lists(sys.argv[1]):  # internal: never claimable, unless it is only a top-10k brand
    add(label, "brand" if cats <= {"brand-tranco10k"} else "protected")
for label, cats in lists(sys.argv[2]):
    add(label, "brand" if all(c.startswith("brand-") for c in cats) else "protected")

slug = lambda s: re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")
for line in open(sys.argv[3], encoding="utf-8"):
    dao = json.loads(line)
    names = [dao.get("name") or ""] + [s.get("id", "") for s in dao.get("dao__spaces") or []] + [dao.get("dao__ens") or ""]
    for n in names:
        n = n[:-4] if n.endswith(".eth") else n
        if n and "." not in n:
            add(slug(n), "dao")
            add(re.sub(r"-dao$", "", slug(n)), "dao")  # "Arbitrum DAO" holds arbitrum too

print("# universe.eth reserved names: label<TAB>kind (dao | brand | protected). Built by gateway/scripts/build-reserved.py")
for label in sorted(kinds):
    print(f"{label}\t{kinds[label]}")
