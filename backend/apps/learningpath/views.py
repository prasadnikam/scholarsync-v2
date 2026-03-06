import logging
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.documents.models import Document
from .models import LearningPath, Branch, PathNode
from .serializers import (
    LearningPathSerializer, LearningPathCreateSerializer,
    BranchSerializer, PathNodeSerializer
)
from .agent import run_learning_path_agent
from .tasks import auto_generate_path_and_graph_task

logger = logging.getLogger(__name__)


# ─── Learning Paths ───────────────────────────────────────────────────────────

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def learning_path_list(request):
    """List all learning paths or create a new one."""
    if request.method == 'GET':
        paths = LearningPath.objects.filter(user=request.user)
        return Response(LearningPathSerializer(paths, many=True).data)

    # POST — create
    serializer = LearningPathCreateSerializer(data=request.data)
    if serializer.is_valid():
        # Verify user owns the document
        try:
            doc = Document.objects.get(id=request.data.get('document'), user=request.user)
        except Document.DoesNotExist:
            return Response({'error': 'Document not found'}, status=status.HTTP_404_NOT_FOUND)

        path = serializer.save(user=request.user)
        # Auto-create a 'main' branch
        Branch.objects.create(learning_path=path, name='main', is_main=True)
        return Response(LearningPathSerializer(path).data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def learning_path_detail(request, path_id):
    """Get full tree or delete a learning path."""
    try:
        path = LearningPath.objects.get(id=path_id, user=request.user)
    except LearningPath.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        path.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    return Response(LearningPathSerializer(path).data)

    return Response(LearningPathSerializer(path).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def auto_generate(request):
    """
    Trigger automated generation of a learning path and knowledge graph
    from a document using background tasks.
    Body: {document_id: int}
    """
    document_id = request.data.get('document_id')
    if not document_id:
        return Response({'error': 'document_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
    try:
        doc = Document.objects.get(id=document_id, user=request.user)
    except Document.DoesNotExist:
        return Response({'error': 'Document not found'}, status=status.HTTP_404_NOT_FOUND)
        
    # Check if a learning path already exists for this document
    path = LearningPath.objects.filter(document=doc, user=request.user).first()
    if not path:
        path = LearningPath.objects.create(
            user=request.user,
            document=doc,
            title=f"Auto-Path: {doc.title}",
            description="Automatically generated learning path."
        )
        
    branch = Branch.objects.filter(learning_path=path, is_main=True).first()
    if not branch:
        branch = Branch.objects.create(learning_path=path, name='main', is_main=True)
        
    auto_generate_path_and_graph_task.delay(doc.id, branch.id, request.user.id)
    
    return Response({
        'message': 'Auto-generation started in background',
        'learning_path_id': path.id
    }, status=status.HTTP_202_ACCEPTED)

# ─── Branches ─────────────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_branch(request, path_id):
    """
    Create a new branch in a learning path.
    Body: {name: str, description?: str, parent_branch_id?: int}
    """
    try:
        path = LearningPath.objects.get(id=path_id, user=request.user)
    except LearningPath.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    name = request.data.get('name', '').strip()
    if not name:
        return Response({'error': 'Branch name is required'}, status=status.HTTP_400_BAD_REQUEST)

    parent_branch = None
    parent_id = request.data.get('parent_branch_id')
    if parent_id:
        try:
            parent_branch = Branch.objects.get(id=parent_id, learning_path=path)
        except Branch.DoesNotExist:
            return Response({'error': 'Parent branch not found'}, status=status.HTTP_404_NOT_FOUND)

    branch = Branch.objects.create(
        learning_path=path,
        name=name,
        description=request.data.get('description', ''),
        parent_branch=parent_branch,
    )
    return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)


# ─── Nodes & AI Agent ─────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def add_from_passage(request, branch_id):
    """
    Core endpoint: user selects a passage → AI Agent creates learning nodes.
    Body: {passage: str, page_number?: int}

    The agent analyzes the passage, generates nodes with prerequisites,
    and saves them to the branch.
    """
    try:
        branch = Branch.objects.select_related('learning_path__document').get(
            id=branch_id,
            learning_path__user=request.user
        )
    except Branch.DoesNotExist:
        return Response({'error': 'Branch not found'}, status=status.HTTP_404_NOT_FOUND)

    passage = request.data.get('passage', '').strip()
    if not passage:
        return Response({'error': 'passage is required'}, status=status.HTTP_400_BAD_REQUEST)

    page_number = int(request.data.get('page_number', 0))

    # Get existing node titles in this branch (for prerequisite linking)
    existing_nodes = list(PathNode.objects.filter(branch=branch).values('id', 'title'))
    existing_titles = [n['title'] for n in existing_nodes]

    # Run AI Agent 1
    try:
        generated_nodes = run_learning_path_agent(
            passage=passage,
            existing_node_titles=existing_titles,
            document_title=branch.learning_path.document.title,
        )
    except Exception as e:
        return Response({'error': f'Agent error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    # Determine start order
    max_order = PathNode.objects.filter(branch=branch).count()

    # Save nodes — first pass (create all)
    created_nodes = []
    title_to_node = {n['title']: n['id'] for n in existing_nodes}

    for i, node_data in enumerate(generated_nodes):
        node = PathNode.objects.create(
            branch=branch,
            title=node_data['title'],
            description=node_data['description'],
            source_text=passage,
            page_number=page_number,
            order=max_order + i,
            tags=','.join(node_data.get('tags', [])),
        )
        created_nodes.append({'node': node, 'prerequisites': node_data.get('prerequisites', [])})
        title_to_node[node_data['title']] = node.id

    # Second pass — wire up prerequisites
    for item in created_nodes:
        node = item['node']
        for prereq_title in item['prerequisites']:
            prereq_id = title_to_node.get(prereq_title)
            if prereq_id and prereq_id != node.id:
                try:
                    prereq_node = PathNode.objects.get(id=prereq_id)
                    node.prerequisites.add(prereq_node)
                except PathNode.DoesNotExist:
                    pass

    nodes = [item['node'] for item in created_nodes]
    return Response({
        'nodes_created': len(nodes),
        'nodes': PathNodeSerializer(nodes, many=True).data,
    }, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def update_node_status(request, node_id):
    """Update a node's status (pending / in_progress / complete)."""
    try:
        node = PathNode.objects.get(
            id=node_id,
            branch__learning_path__user=request.user
        )
    except PathNode.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)

    new_status = request.data.get('status')
    allowed = ['pending', 'in_progress', 'complete']
    if new_status not in allowed:
        return Response({'error': f'status must be one of {allowed}'}, status=status.HTTP_400_BAD_REQUEST)

    node.status = new_status
    node.save(update_fields=['status'])
    return Response(PathNodeSerializer(node).data)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_node(request, node_id):
    """Delete a node."""
    try:
        node = PathNode.objects.get(
            id=node_id,
            branch__learning_path__user=request.user
        )
    except PathNode.DoesNotExist:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
    node.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)
