from rest_framework import serializers
from .models import LearningPath, Branch, PathNode


class PathNodeSerializer(serializers.ModelSerializer):
    prerequisites = serializers.PrimaryKeyRelatedField(
        many=True, queryset=PathNode.objects.all(), required=False
    )
    tags_list = serializers.ReadOnlyField()

    class Meta:
        model = PathNode
        fields = [
            'id', 'branch', 'title', 'description', 'source_text',
            'page_number', 'order', 'status', 'prerequisites', 'tags', 'tags_list', 'created_at'
        ]
        read_only_fields = ['created_at']


class BranchSerializer(serializers.ModelSerializer):
    nodes = PathNodeSerializer(many=True, read_only=True)
    child_branches = serializers.SerializerMethodField()

    class Meta:
        model = Branch
        fields = ['id', 'name', 'description', 'parent_branch', 'is_main', 'nodes', 'child_branches', 'created_at']
        read_only_fields = ['created_at']

    def get_child_branches(self, obj):
        # Avoid infinite recursion — only show names of child branches
        return [{'id': b.id, 'name': b.name} for b in obj.child_branches.all()]


class LearningPathSerializer(serializers.ModelSerializer):
    branches = BranchSerializer(many=True, read_only=True)

    class Meta:
        model = LearningPath
        fields = ['id', 'document', 'title', 'description', 'branches', 'created_at', 'updated_at']
        read_only_fields = ['created_at', 'updated_at']


class LearningPathCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = LearningPath
        fields = ['id', 'document', 'title', 'description']
