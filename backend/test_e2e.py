import os
import sys
import django
import logging

logging.basicConfig(level=logging.INFO, stream=sys.stdout)

# Setup Django environment
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from django.contrib.auth import get_user_model
from django.core.files import File
from apps.documents.models import Document, Chunk
from apps.knowledge.models import KnowledgeNode
from apps.learningpath.models import LearningPath, Branch, PathNode
from apps.documents.tasks import ingest_document_task
from apps.learningpath.tasks import auto_generate_path_and_graph_task

User = get_user_model()


def run_test():
    print("Starting End-to-End ingestion test...")
    user, _ = User.objects.get_or_create(username='test_e2e_user', email='test@example.com')
    user.set_password('password123')
    user.save()
    
    # Check if a test document already exists
    pdf_path = 'media/documents/deepvoice.pdf'
    if not os.path.exists(pdf_path):
        print(f"Error: {pdf_path} not found. Please provide a test PDF.")
        return
        
    print("Creating Document record...")
    doc = Document.objects.create(
        user=user,
        title='Deep Voice Test',
        file='documents/deepvoice.pdf',
    )
    
    print(f"Document created with ID: {doc.id}")
    print("Running ingest_document_task synchronously...")
    
    try:
        # Run the celery task directly to bypass RabbitMQ/Redis for debugging
        ingest_document_task(doc.id)
        
        # Keep only 3 chunks for faster processing of AI generation
        Chunk.objects.filter(document=doc, chunk_index__gte=3).delete()
        
        print("\n--- Running Auto-Generation (Knowledge Graph & Learning Path) ---")
        path = LearningPath.objects.create(
            user=user,
            document=doc,
            title=f"Auto-Path: {doc.title}",
            description="Automatically generated learning path."
        )
        branch = Branch.objects.create(learning_path=path, name='main', is_main=True)
        
        auto_generate_path_and_graph_task(doc.id, branch.id, user.id)
        
        print("\n--- Ingestion Complete. Verifying Database ---")
        
        # Verify Chunks
        chunks_count = Chunk.objects.filter(document=doc).count()
        print(f"Chunks generated: {chunks_count}")
        
        # Verify Knowledge Graphs
        nodes_count = KnowledgeNode.objects.filter(document=doc).count()
        print(f"Knowledge Nodes generated: {nodes_count}")
        
        # Verify Learning Paths
        paths = LearningPath.objects.filter(user=user)
        paths_count = paths.count()
        print(f"Learning Paths generated for user: {paths_count}")
        
        if paths_count > 0:
            branches_count = Branch.objects.filter(learning_path=paths.last()).count()
            print(f"Branches in last path: {branches_count}")
            nodes_count = PathNode.objects.filter(branch__learning_path=paths.last()).count()
            print(f"Learning Nodes in last path: {nodes_count}")
            
    except Exception as e:
        print(f"\nTask failed with exception: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    run_test()
