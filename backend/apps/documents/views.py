import threading
import logging
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response

from .models import Document, Chunk
from .serializers import DocumentSerializer, DocumentUploadSerializer, ChunkSerializer
from .ingestion import search_chunks
from .tasks import ingest_document_task

logger = logging.getLogger(__name__)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def document_list(request):
    """List all documents or upload a new one."""
    if request.method == 'GET':
        docs = Document.objects.filter(user=request.user)
        return Response(DocumentSerializer(docs, many=True).data)

    # POST — upload
    serializer = DocumentUploadSerializer(data=request.data)
    if serializer.is_valid():
        document = serializer.save(user=request.user)
        # Kick off ingestion using Celery
        ingest_document_task.delay(document.id)
        return Response(DocumentSerializer(document).data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def document_detail(request, doc_id):
    """Get or delete a single document."""
    try:
        document = Document.objects.get(id=doc_id, user=request.user)
    except Document.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        document.file.delete(save=False)
        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    return Response(DocumentSerializer(document).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def document_chunks(request, doc_id):
    """List all chunks for a document."""
    try:
        document = Document.objects.get(id=doc_id, user=request.user)
    except Document.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    chunks = Chunk.objects.filter(document=document)
    return Response(ChunkSerializer(chunks, many=True).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def search(request):
    """
    Semantic search over user's documents.
    Body: {query: str, document_id?: int, top_k?: int}
    """
    query = request.data.get('query', '').strip()
    doc_id = request.data.get('document_id')
    top_k = int(request.data.get('top_k', 5))

    if not query:
        return Response({'error': 'query is required'}, status=status.HTTP_400_BAD_REQUEST)

    # Verify user owns the document (if filtering)
    if doc_id:
        try:
            Document.objects.get(id=doc_id, user=request.user)
        except Document.DoesNotExist:
            return Response({'error': 'Document not found'}, status=status.HTTP_404_NOT_FOUND)

    results = search_chunks(query, document_id=doc_id, top_k=top_k)
    return Response({'results': results})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def reingest(request, doc_id):
    """Re-trigger ingestion for a document (useful if it errored)."""
    try:
        document = Document.objects.get(id=doc_id, user=request.user)
    except Document.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    ingest_document_task.delay(document.id)
    return Response({'message': 'Ingestion started', 'document_id': doc_id})
