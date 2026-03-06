# celery_app will be available since it's imported in __init__.py
from celery import shared_task
import logging
from .ingestion import ingest_document

logger = logging.getLogger(__name__)

@shared_task
def ingest_document_task(document_id):
    """Run document ingestion in a Celery background task."""
    try:
        logger.info(f"Starting Celery task for document {document_id}")
        ingest_document(document_id)
        logger.info(f"Finished Celery task for document {document_id}")
    except Exception as e:
        logger.error(f"Celery background ingestion error for doc {document_id}: {e}")
