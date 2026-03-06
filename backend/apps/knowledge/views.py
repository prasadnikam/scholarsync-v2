import logging
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.documents.models import Document
from .models import KnowledgeNode
from .agent import run_knowledge_graph_agent
from .graph_service import write_graph_data, get_user_graph, search_graph

logger = logging.getLogger(__name__)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def extract_to_graph(request):
    """
    Core endpoint: user selects a passage → AI Agent 2 extracts concepts + relationships → writes to Neo4j.
    Body: {passage: str, document_id?: int, page_number?: int}
    """
    passage = request.data.get('passage', '').strip()
    if not passage:
        return Response({'error': 'passage is required'}, status=status.HTTP_400_BAD_REQUEST)

    document_id = request.data.get('document_id')
    page_number = int(request.data.get('page_number', 0))
    document = None
    document_title = ''

    if document_id:
        try:
            document = Document.objects.get(id=document_id, user=request.user)
            document_title = document.title
        except Document.DoesNotExist:
            return Response({'error': 'Document not found'}, status=status.HTTP_404_NOT_FOUND)

    # Run AI Agent 2
    try:
        graph_data = run_knowledge_graph_agent(
            passage=passage,
            document_title=document_title,
            user_id=request.user.id,
        )
    except Exception as e:
        return Response({'error': f'Agent error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    # Write to Neo4j
    try:
        write_result = write_graph_data(
            nodes=graph_data['nodes'],
            relationships=graph_data['relationships'],
            user_id=request.user.id,
            document_id=document_id,
        )
    except Exception as e:
        logger.error(f"Neo4j write failed: {e}")
        return Response({'error': f'Graph write failed: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    # Mirror in Django DB for quick reference
    for node_data in graph_data['nodes']:
        KnowledgeNode.objects.get_or_create(
            user=request.user,
            label=node_data['label'],
            defaults={
                'document': document,
                'node_type': node_data.get('type', 'Concept'),
                'description': node_data.get('description', ''),
                'source_text': passage,
                'page_number': page_number,
            }
        )

    return Response({
        'nodes_extracted': len(graph_data['nodes']),
        'relationships_extracted': len(graph_data['relationships']),
        'nodes': graph_data['nodes'],
        'relationships': graph_data['relationships'],
        'neo4j_write': write_result,
    }, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_graph(request):
    """
    Retrieve the full knowledge graph for the current user from Neo4j.
    Optional query param: ?document_id=<int>
    """
    document_id = request.query_params.get('document_id')
    
    parsed_doc_id = None
    if document_id:
        try:
            parsed_doc_id = int(document_id)
        except ValueError:
            return Response({'error': 'Invalid document_id'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        graph = get_user_graph(
            user_id=request.user.id,
            document_id=parsed_doc_id,
        )
        return Response(graph)
    except Exception as e:
        logger.error(f"Neo4j get_graph error: {e}")
        return Response({'error': f'Graph query failed: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def search_graph_view(request):
    """
    Search the knowledge graph by keyword.
    Query param: ?q=<search term>
    """
    q = request.query_params.get('q', '').strip()
    if not q:
        return Response({'error': 'q is required'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        results = search_graph(query_text=q, user_id=request.user.id)
        return Response({'results': results})
    except Exception as e:
        logger.error(f"Neo4j search error: {e}")
        return Response({'error': f'Search failed: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_nodes(request):
    """List all KnowledgeNode records for the current user (Django DB)."""
    nodes = KnowledgeNode.objects.filter(user=request.user)
    data = [
        {
            'id': n.id,
            'label': n.label,
            'type': n.node_type,
            'description': n.description,
            'document_id': n.document_id,
            'page_number': n.page_number,
            'created_at': n.created_at,
        }
        for n in nodes
    ]
    return Response(data)
