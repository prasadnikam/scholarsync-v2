import logging
from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(name='apps.learningpath.tasks.auto_generate_path_and_graph_task', bind=True, max_retries=3)
def auto_generate_path_and_graph_task(self, document_id, branch_id, user_id):
    """
    Background task to auto-generate a learning path and knowledge graph
    for an entire document by analyzing it chunk by chunk.
    """
    from django.conf import settings
    from ollama import Client
    
    base_url = getattr(settings, 'OLLAMA_BASE_URL', 'http://localhost:11434')
    try:
        client = Client(host=base_url)
        client.list()  # Check if Ollama is accessible
    except Exception as e:
        logger.error(f"Cannot connect to Ollama at {base_url}. Error: {e}")
        # Retry in 1 minute if Ollama is not accessible
        raise self.retry(exc=e, countdown=60)
    # Lazy imports to avoid registry issues at discovery time
    from apps.documents.models import Document, Chunk
    from apps.learningpath.models import PathNode, Branch
    from apps.learningpath.agent import run_learning_path_agent
    from apps.knowledge.agent import run_knowledge_graph_agent
    from apps.knowledge.graph_service import write_graph_data
    from apps.knowledge.models import KnowledgeNode
    logger.info(f"Starting auto-generation for document {document_id}")
    try:
        document = Document.objects.get(id=document_id)
        branch = Branch.objects.get(id=branch_id)
        chunks = Chunk.objects.filter(document=document).order_by('chunk_index')

        # To keep track of existing nodes for context linking
        existing_nodes = list(PathNode.objects.filter(branch=branch).values('id', 'title'))
        existing_titles = [n['title'] for n in existing_nodes]
        title_to_node = {n['title']: n['id'] for n in existing_nodes}

        for chunk in chunks:
            passage = chunk.text
            page_number = chunk.page_number
            if not passage:
                continue
                
            # 1. Generate Learning Path Nodes 
            try:
                max_order = PathNode.objects.filter(branch=branch).count()
                generated_nodes = run_learning_path_agent(
                    passage=passage,
                    existing_node_titles=existing_titles,
                    document_title=document.title,
                )
                
                created_nodes = []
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
                    title_to_node[node.title] = node.id
                    existing_titles.append(node.title)

                # Wire up prerequisites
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

            except Exception as e:
                logger.error(f"Error generating learning path nodes for chunk {chunk.id}: {e}")

            # 2. Extract Knowledge Graph Nodes
            try:
                graph_data = run_knowledge_graph_agent(
                    passage=passage,
                    document_title=document.title,
                    user_id=user_id,
                )
                
                write_graph_data(
                    nodes=graph_data['nodes'],
                    relationships=graph_data['relationships'],
                    user_id=user_id,
                    document_id=document.id,
                )
                
                for node_data in graph_data['nodes']:
                    KnowledgeNode.objects.get_or_create(
                        user_id=user_id,
                        label=node_data['label'],
                        defaults={
                            'document': document,
                            'node_type': node_data.get('type', 'Concept'),
                            'description': node_data.get('description', ''),
                            'source_text': passage,
                            'page_number': page_number,
                        }
                    )
            except Exception as e:
                logger.error(f"Error generating knowledge graph nodes for chunk {chunk.id}: {e}")

        logger.info(f"Finished auto-generation for document {document_id}")

    except Exception as e:
        logger.error(f"Auto-generation failed for document {document_id}: {e}")
