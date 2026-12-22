"""Offline fixture tests. Pass a local W3C VC v2 context as the first argument."""
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

from pyshacl import validate
from rdflib import Graph, URIRef, SH

HERE = Path(__file__).resolve().parent
manifest = json.loads((HERE / "definitions.json").read_text())
cast, crew = manifest["definitions"]
contexts = ["https://www.w3.org/ns/credentials/v2", cast["context"]]
resources = [Path(sys.argv[1]), HERE / "context.jsonld", HERE / "shapes.ttl"]
for url, path in zip(contexts + [cast["shape"]], resources):
    if hashlib.sha256(path.read_bytes()).hexdigest() != manifest["sha256"][url]:
        raise ValueError(f"Unexpected bytes for {url}")


def fixture(name):
    return json.loads((HERE / (name + ".jsonld")).read_text())


def check(doc, definition, expected):
    assert doc["@context"] == contexts
    data = dict(doc)
    data["@context"] = [json.loads(p.read_text())["@context"] for p in resources[:2]]
    graph = Graph().parse(data=json.dumps(data), format="json-ld")
    shapes = Graph().parse(resources[2], format="turtle")
    root = URIRef(definition["rootShape"])
    assert (root, SH.targetClass, URIRef(definition["id"])) in shapes
    shapes.add((root, SH.targetNode, URIRef(doc["id"])))
    ok, _, report = validate(graph, shacl_graph=shapes)
    assert ok == expected, (doc, report)


db = sqlite3.connect(":memory:")
db.row_factory = sqlite3.Row
for script in ("schema.sql", "example.sql"):
    db.executescript((HERE.parent / script).read_text())

fields = dict(id="credit_id", film="film_id", edition="edition_id", contributor="party_id",
              job="job", creditStatus="status", creditedAs="credited_as",
              characterName="character_name", billingOrder="billing_order",
              languageTag="language_tag", unitName="unit_name", printedJob="printed_job")
for name, definition in (("cast", cast), ("voice", cast), ("crew", crew), ("camera", crew)):
    doc = fixture(name)
    check(doc, definition, True)
    subject = doc["credentialSubject"]
    row = db.execute("SELECT v.*, c.printed_job FROM film_credits v JOIN credit c ON c.id=v.credit_id WHERE v.credit_id=?", (subject["id"],)).fetchone()
    assert row["section"] == ("cast" if definition == cast else "crew")
    for key, column in fields.items():
        assert subject.get(key) == row[column], (name, key)

for job, section in db.execute("SELECT code,section FROM credit_job"):
    for name, definition in (("cast", cast), ("crew", crew)):
        doc = fixture(name)
        doc["credentialSubject"].pop("characterName", None)
        doc["credentialSubject"]["job"] = job
        check(doc, definition, section == name)

for key, value in (("film", None), ("contributor", None), ("id", None), ("type", None),
                   ("job", "invented"), ("billingOrder", 0), ("billingOrder", "1"),
                   ("creditStatus", "uncredited"), ("creditStatus", "invalid"),
                   ("creditedAs", "  "), ("characterName", ["A", "B"]),
                   ("https://film.example/extra", "unexpected")):
    doc = fixture("cast")
    doc["credentialSubject"][key] = value
    check(doc, cast, False)

doc = fixture("crew")
doc["credentialSubject"]["characterName"] = "Mara"
check(doc, crew, False)
check(fixture("crew"), cast, False)
for key, value in (("issuer", None), ("type", ["VerifiableCredential"]),
                   ("type", ["CastCredit"]), ("credentialSubject", None),
                   ("credentialSubject", [fixture("cast")["credentialSubject"],
                                          fixture("voice")["credentialSubject"]])):
    doc = fixture("cast")
    doc[key] = value
    check(doc, cast, False)
print("Credit fixtures, registry mappings, job matrix and rejection tests passed.")
