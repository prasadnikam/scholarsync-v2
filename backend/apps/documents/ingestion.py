"""
PDF Ingestion Service
- Reads PDF using PyMuPDF
- Splits into chunks
- Embeds using sentence-transformers
- Stores in ChromaDB
- Creates Chunk DB records

Heavy imports (fitz, chromadb, sentence_transformers) are done lazily
inside functions so Django can import this module without loading them at startup.
"""
import uuid
import logging
from django.conf import settings

from .models import Document, Chunk

logger = logging.getLogger(__name__)

# Lazy singletons — initialized on first use
_chroma_client = None
_embedding_model = None
_collection = None

CHUNK_SIZE = 500       # characters per chunk
CHUNK_OVERLAP = 50     # character overlap between chunks


def _get_chroma():
    """Get or create the ChromaDB client and collection."""
    import chromadb
    global _chroma_client, _collection
    if _chroma_client is None:
        _chroma_client = chromadb.PersistentClient(
            path=settings.CHROMA_PERSIST_DIR,
        )
        _collection = _chroma_client.get_or_create_collection(
            name="scholarsync_documents",
            metadata={"hnsw:space": "cosine"},
        )
    return _chroma_client, _collection


def _get_embedding_model():
    """Get or create the embedding model."""
    from sentence_transformers import SentenceTransformer
    global _embedding_model
    if _embedding_model is None:
        _embedding_model = SentenceTransformer('all-MiniLM-L6-v2')
    return _embedding_model


def extract_text_from_pdf(file_path: str) -> list[dict]:
    """
    Extract text from PDF, page by page.
    Returns list of {page: int, text: str}
    """
    import fitz  # PyMuPDF — lazy import
    pages = []
    doc = fitz.open(file_path)
    for page_num, page in enumerate(doc):
        text = page.get_text("text").strip()
        if text:
            pages.append({'page': page_num + 1, 'text': text})
    doc.close()
    return pages


def chunk_text(pages: list[dict]) -> list[dict]:
    """
    Split page text into overlapping chunks using Langchain.
    Returns list of {chunk_index: int, text: str, page_number: int}
    """
    from langchain_text_splitters import RecursiveCharacterTextSplitter
    
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        length_function=len,
    )
    
    chunks = []
    chunk_idx = 0
    for page_data in pages:
        text = page_data['text']
        page_num = page_data['page']
        
        # Split text for this page
        split_texts = text_splitter.split_text(text)
        
        for chunk_text_str in split_texts:
            if chunk_text_str.strip():
                chunks.append({
                    'chunk_index': chunk_idx,
                    'text': chunk_text_str.strip(),
                    'page_number': page_num,
                })
                chunk_idx += 1
                
    return chunks


def ingest_document(document_id: int) -> None:
    """
    Full ingestion pipeline for a Document:
    1. Extract text from PDF
    2. Split into chunks
    3. Embed each chunk
    4. Store in ChromaDB
    5. Create Chunk DB records
    6. Update document status
    """
    document = Document.objects.get(id=document_id)
    document.status = 'processing'
    document.save(update_fields=['status'])

    try:
        file_path = document.file.path
        logger.info(f"Ingesting document {document_id}: {file_path}")

        # 1. Extract text
        pages = extract_text_from_pdf(file_path)
        if not pages:
            raise ValueError("No text found in PDF")

        # 2. Chunk
        chunks = chunk_text(pages)
        if not chunks:
            raise ValueError("No chunks produced from PDF")

        # 3. Embed
        model = _get_embedding_model()
        texts = [c['text'] for c in chunks]
        embeddings = model.encode(texts, show_progress_bar=False).tolist()

        # 4. Store in ChromaDB
        _, collection = _get_chroma()
        ids = []
        for i, chunk in enumerate(chunks):
            embedding_id = f"doc_{document_id}_chunk_{chunk['chunk_index']}_{uuid.uuid4().hex[:8]}"
            ids.append(embedding_id)
            chunk['embedding_id'] = embedding_id

        collection.add(
            ids=ids,
            embeddings=embeddings,
            documents=texts,
            metadatas=[
                {
                    'document_id': document_id,
                    'chunk_index': c['chunk_index'],
                    'page_number': c['page_number'],
                    'title': document.title,
                }
                for c in chunks
            ]
        )

        # 5. Create Chunk records in DB
        Chunk.objects.filter(document=document).delete()  # remove old if re-ingesting
        chunk_objects = [
            Chunk(
                document=document,
                chunk_index=c['chunk_index'],
                text=c['text'],
                page_number=c['page_number'],
                embedding_id=c['embedding_id'],
            )
            for c in chunks
        ]
        Chunk.objects.bulk_create(chunk_objects)

        # 6. Update status
        document.status = 'ready'
        document.total_chunks = len(chunks)
        document.error_message = ''
        document.save(update_fields=['status', 'total_chunks', 'error_message'])

        logger.info(f"Document {document_id} ingested: {len(chunks)} chunks")

    except Exception as e:
        logger.error(f"Ingestion failed for document {document_id}: {e}")
        document.status = 'error'
        document.error_message = str(e)
        document.save(update_fields=['status', 'error_message'])
        raise


def search_chunks(query: str, document_id: int = None, top_k: int = 5) -> list[dict]:
    """
    Semantic search over embedded chunks.
    Optionally filter by document_id.
    Returns list of {text, chunk_index, page_number, document_id, distance}
    """
    _, collection = _get_chroma()
    model = _get_embedding_model()

    query_embedding = model.encode([query]).tolist()
    where = {'document_id': document_id} if document_id else None

    results = collection.query(
        query_embeddings=query_embedding,
        n_results=min(top_k, collection.count() or 1),
        where=where,
        include=['documents', 'metadatas', 'distances'],
    )

    output = []
    if results['documents']:
        for doc, meta, dist in zip(
            results['documents'][0],
            results['metadatas'][0],
            results['distances'][0]
        ):
            output.append({
                'text': doc,
                'chunk_index': meta.get('chunk_index'),
                'page_number': meta.get('page_number'),
                'document_id': meta.get('document_id'),
                'distance': round(dist, 4),
            })
    return output
