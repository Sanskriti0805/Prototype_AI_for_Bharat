"""
What people upload stays theirs: forms are deleted after use, and documents
never end up in the shared legal knowledge base.

Runs offline: no AWS calls, and the knowledge base is an in-memory copy.
Run from ai-service/:  python -m pytest tests
"""
import os
import sys
from pathlib import Path

os.environ.update(
    AWS_REGION="ap-south-1", AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test",
    AWS_ENDPOINT_URL="http://127.0.0.1:9", ANONYMIZED_TELEMETRY="False",
)
os.environ.pop("KB_ADMIN_KEY", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import chromadb
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from rag import vectorstore
from routers import forms, rag

app = FastAPI()
app.include_router(forms.router, prefix="/forms")
app.include_router(rag.router, prefix="/rag")
client = TestClient(app, raise_server_exceptions=False)


class SameVector:
    """Every text is equally close, so only the filter decides what comes back."""
    def __call__(self, input):
        return [[1.0, 0.0] for _ in input]

    embed_query = __call__

    @staticmethod
    def name():
        return "same-vector"

    def is_legacy(self):
        return True


@pytest.fixture(autouse=True)
def knowledge_base(monkeypatch):
    db = chromadb.EphemeralClient()
    if "test" in [c.name for c in db.list_collections()]:
        db.delete_collection("test")
    collection = db.create_collection("test", embedding_function=SameVector())
    collection.add(
        ids=["law", "private"],
        documents=["the law", "someone's private contract"],
        metadatas=[{"category": "RTI", "source": "law"}, {"category": "User Upload", "source": "x.docx"}],
    )
    monkeypatch.setattr(vectorstore, "_collection", collection)
    return collection


@pytest.fixture
def temp_dir(tmp_path, monkeypatch):
    """Send every temp file to a folder the test can look inside."""
    import tempfile
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    if hasattr(forms, "UPLOAD_DIR"):
        monkeypatch.setattr(forms, "UPLOAD_DIR", tmp_path)
    return tmp_path


def files_in(folder):
    return [p for p in folder.rglob("*") if p.is_file()]


def upload_form(name="form.pdf"):
    return client.post("/forms/analyze", files={"file": (name, b"made-up form")})


FIELD = {
    "id": "field_0", "label_text": "Name", "bbox": [0, 0, 1, 1], "page_number": 1,
    "semantic_type": "name", "confidence": "High", "is_sensitive": True, "description": "x",
}


def test_form_is_readable_while_analysed_and_deleted_after(temp_dir, monkeypatch):
    seen = []

    def read(path):
        seen.append(Path(path).read_bytes())
        return [{"words": [{"text": "Name"}], "full_text": "Name"}]

    monkeypatch.setattr(forms, "_extract_text_from_pdf", read)
    monkeypatch.setattr(forms, "_detect_form_fields", lambda *a: [dict(FIELD)])
    res = upload_form()
    assert res.status_code == 200
    assert res.json()["fields"][0]["label_text"] == "Name"
    assert seen == [b"made-up form"]
    assert files_in(temp_dir) == []


def test_form_is_deleted_when_analysis_fails(temp_dir, monkeypatch):
    def fail(path):
        raise RuntimeError("broken file")

    monkeypatch.setattr(forms, "_extract_text_from_pdf", fail)
    assert upload_form().status_code == 500
    assert files_in(temp_dir) == []


def test_uploaded_forms_cannot_be_downloaded_again():
    res = client.post("/forms/export", json={"form_id": "x", "field_values": [], "original_filename": "form.pdf"})
    assert res.status_code == 404
    assert "/forms/export" not in client.get("/openapi.json").json()["paths"]


def test_analysed_document_is_not_added_to_shared_knowledge(knowledge_base, monkeypatch):
    monkeypatch.setattr(rag, "analyze_document", lambda text, analysis_type: {"summary": "ok"})
    res = client.post("/rag/analyze-file", files={"file": ("mine.txt", b"my private agreement")})
    assert res.status_code == 200
    assert res.json()["extracted_text"] == "my private agreement"
    assert knowledge_base.count() == 2


def test_documents_added_earlier_are_never_returned_to_anyone():
    docs = vectorstore.query("anything", n_results=5)["documents"][0]
    assert docs == ["the law"]


def test_filter_combines_with_a_caller_filter():
    assert vectorstore.query("x", where={"source": "x.docx"})["documents"][0] == []
    assert vectorstore.query("x", where={"source": "law"})["documents"][0] == ["the law"]


WRITES = [
    ("/rag/ingest", {"json": {"text": "false law"}}),
    ("/rag/ingest-file", {"files": {"file": ("x.txt", b"false law")}}),
    ("/rag/seed", {}),
]


@pytest.mark.parametrize("path,kwargs", WRITES)
def test_strangers_cannot_change_shared_knowledge(path, kwargs, knowledge_base, monkeypatch):
    assert client.post(path, **kwargs).status_code == 403
    monkeypatch.setenv("KB_ADMIN_KEY", "test-key")
    assert client.post(path, headers={"X-Admin-Key": "wrong"}, **kwargs).status_code == 403
    assert knowledge_base.count() == 2


def test_owner_can_add_knowledge_with_the_key(knowledge_base, monkeypatch):
    monkeypatch.setenv("KB_ADMIN_KEY", "test-key")
    res = client.post("/rag/ingest", json={"text": "a new law"}, headers={"X-Admin-Key": "test-key"})
    assert res.status_code == 200
    assert knowledge_base.count() == 3
