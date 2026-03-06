from django.db import models
from django.conf import settings
from apps.documents.models import Document


class LearningPath(models.Model):
    """A multi-branch learning path for a document — like a git repository."""
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='learning_paths'
    )
    document = models.ForeignKey(
        Document, on_delete=models.CASCADE, related_name='learning_paths'
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.title


class Branch(models.Model):
    """
    A branch within a learning path.
    Branches can fork from other branches (like git).
    """
    learning_path = models.ForeignKey(
        LearningPath, on_delete=models.CASCADE, related_name='branches'
    )
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    parent_branch = models.ForeignKey(
        'self', on_delete=models.SET_NULL, null=True, blank=True, related_name='child_branches'
    )
    is_main = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        unique_together = ['learning_path', 'name']

    def __str__(self):
        return f"{self.learning_path.title}/{self.name}"


class PathNode(models.Model):
    """
    A learning concept node within a branch.
    Has prerequisites (other nodes that should be studied first).
    Created by the LearningPathAgent from marked passages.
    """
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('in_progress', 'In Progress'),
        ('complete', 'Complete'),
    ]

    branch = models.ForeignKey(
        Branch, on_delete=models.CASCADE, related_name='nodes'
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    source_text = models.TextField(blank=True, default='')   # original passage that triggered this
    page_number = models.IntegerField(default=0)
    order = models.IntegerField(default=0)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    # Prerequisites: other nodes that must be studied first
    prerequisites = models.ManyToManyField('self', symmetrical=False, blank=True, related_name='unlocks')
    # Tags for filtering (stored as comma-separated)
    tags = models.CharField(max_length=500, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'created_at']

    def __str__(self):
        return f"{self.branch}/{self.title}"

    @property
    def tags_list(self):
        return [t.strip() for t in self.tags.split(',') if t.strip()]
