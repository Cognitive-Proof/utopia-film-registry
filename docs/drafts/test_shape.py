"""Run from this folder with a local copy of the W3C VC v2 context."""
import json
import sys
from pathlib import Path
from rdflib import Graph, URIRef
from pyshacl import validate

def read(path):
    return json.loads(Path(path).read_text())

for case in ("valid", "blank", "wrong type", "missing title"):
    doc = read("registration.jsonld")
    doc["@context"] = [read(sys.argv[1])["@context"], read("context.jsonld")["@context"]]
    if case == "blank":
        doc["credentialSubject"]["originalTitle"] = "  "
    if case == "wrong type":
        doc["type"] = ["VerifiableCredential"]
    if case == "missing title":
        del doc["credentialSubject"]["originalTitle"]
    graph = Graph().parse(data=json.dumps(doc), format="json-ld")
    shapes = Graph().parse("registration.ttl")
    shapes.add((URIRef("https://film.example/vocab/RegistrationShape"),
                URIRef("http://www.w3.org/ns/shacl#targetNode"), URIRef(doc["id"])))
    conforms, _, report = validate(graph, shacl_graph=shapes)
    assert conforms == (case == "valid"), report
    print(case, conforms)
