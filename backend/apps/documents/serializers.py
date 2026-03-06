from rest_framework import serializers
from .models import Document, Chunk


class ChunkSerializer(serializers.ModelSerializer):
    class Meta:
        model = Chunk
        fields = ['id', 'chunk_index', 'text', 'page_number', 'embedding_id']


class DocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ['id', 'title', 'file', 'status', 'total_chunks', 'error_message', 'created_at']
        read_only_fields = ['status', 'total_chunks', 'error_message', 'created_at']


class DocumentUploadSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ['id', 'title', 'file']
