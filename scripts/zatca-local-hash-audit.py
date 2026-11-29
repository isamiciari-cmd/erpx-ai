"""Independently verify hashes for the constrained unsigned standard XML profile."""

import base64
import hashlib
import json
from pathlib import Path

from lxml import etree

NS = {
    "ubl": "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
}


def main():
    directory = Path(".tmp/zatca-issuance")
    entries = json.loads((directory / "chain.json").read_text(encoding="utf-8"))
    previous = base64.b64encode(hashlib.sha256(b"0").hexdigest().encode()).decode()
    report = []
    for expected_icv, entry in enumerate(entries, start=1):
        root = etree.parse(
            str(directory / entry["filename"]),
            etree.XMLParser(resolve_entities=False, no_network=True),
        )
        assert root.getroot().tag == f"{{{NS['ubl']}}}Invoice"
        assert not root.docinfo.doctype
        # libxml2 C14N 1.0 is an independent comparator for this profile only.
        # XML attributes, nested namespaces, or excluded signature nodes would
        # invalidate that equivalence assumption.
        for element in root.iter():
            assert isinstance(element.tag, str)
            assert not any(key.startswith("{http://www.w3.org/XML/1998/namespace}") for key in element.attrib)
            assert etree.QName(element).localname not in {"Signature", "UBLExtensions"}
            assert element.nsmap == root.getroot().nsmap
        assert not root.xpath("//cac:AdditionalDocumentReference[cbc:ID='QR']", namespaces=NS)
        canonical = etree.tostring(root, method="c14n", with_comments=False)
        calculated = base64.b64encode(hashlib.sha256(canonical).digest()).decode()
        xml_pih = root.xpath(
            "string(/ubl:Invoice/cac:AdditionalDocumentReference[cbc:ID='PIH']/cac:Attachment/cbc:EmbeddedDocumentBinaryObject)",
            namespaces=NS,
        )
        xml_icv = root.xpath("string(/ubl:Invoice/cac:AdditionalDocumentReference[cbc:ID='ICV']/cbc:UUID)", namespaces=NS)
        assert int(entry["icv"]) == int(xml_icv) == expected_icv
        assert entry["invoice_hash"] == calculated, entry["filename"]
        assert entry["pih"] == xml_pih == previous, entry["filename"]
        assert root.xpath("string(/ubl:Invoice/cbc:UUID)", namespaces=NS) == entry["uuid"]
        report.append({"file": entry["filename"], "icv": expected_icv, "invoiceHash": calculated, "pih": xml_pih})
        previous = calculated
    assert len(report) == 2
    result = {"local_hash_audit": "passed", "invoices": report}
    (directory / "hash-audit.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
