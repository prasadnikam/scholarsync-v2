from django.db import models
from django.conf import settings
from apps.documents.models import Document


class KnowledgeNode(models.Model):
    """
    Mirrors a node in the Neo4j graph (for quick Django queries).
    The source of truth for the graph is Neo4j; this is a lightweight index.
    """
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='knowledge_nodes'
    )
    document = models.ForeignKey(
        Document, on_delete=models.CASCADE, related_name='knowledge_nodes', null=True, blank=True
    )
    neo4j_id = models.CharField(max_length=255, blank=True, default='')
    label = models.CharField(max_length=255)
    node_type = models.CharField(max_length=100, default='Concept')
    description = models.TextField(blank=True, default='')
    source_text = models.TextField(blank=True, default='')
    page_number = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.label} ({self.node_type})"
