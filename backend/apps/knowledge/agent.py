"""
AI Agent 2: KnowledgeGraphAgent
---------------------------------
Given a marked passage from a PDF, this agent:
1. Sends the passage to Ollama (local LLM)
2. Gets back structured nodes (concepts) and relationships
3. Writes them to Neo4j

This builds a dynamic knowledge graph as the user reads and marks text.
"""
import json
import logging
import re
from ollama import Client
from django.conf import settings

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a knowledge graph builder. Your job is to extract concepts and their relationships from a passage of text.

Rules:
- Return ONLY valid JSON. No markdown, no explanation.
- Extract 2-6 concepts (nodes) from the passage
- Identify relationships between concepts using active verbs (e.g., "requires", "extends", "is part of", "enables", "uses")
- Keep node labels concise (1-4 words, Title Case)
- Each node must have a type: one of [Concept, Algorithm, Model, Framework, Technique, Theory, Tool]"""

GRAPH_SCHEMA = """
Return this exact JSON structure:
{
  "nodes": [
    {
      "label": "Concept Name",
      "type": "Concept",
      "description": "One sentence description.",
      "properties": {"key": "value"}
    }
  ],
  "relationships": [
    {
      "from": "Source Node Label",
      "to": "Target Node Label",
      "type": "RELATIONSHIP_TYPE",
      "description": "Why this relationship exists"
    }
  ]
}
"""


def run_knowledge_graph_agent(
    passage: str,
    document_title: str = "",
    user_id: int = None,
) -> dict:
    """
    Call Ollama to extract knowledge graph data from a passage.

    Args:
        passage: The highlighted/marked text from the PDF
        document_title: Title of the source document for context
        user_id: For Neo4j metadata

    Returns:
        dict with keys: nodes (list), relationships (list)
    """
    model = getattr(settings, 'OLLAMA_MODEL', 'qwen2.5:3b')
    base_url = getattr(settings, 'OLLAMA_BASE_URL', 'http://localhost:11434')
    client = Client(host=base_url)

    user_message = f"""Document: {document_title or 'Unknown'}

Passage to analyze:
---
{passage[:2000]}
---

{GRAPH_SCHEMA}"""

    try:
        logger.info(f"KnowledgeGraphAgent: calling Ollama model={model} at {base_url}")
        response = client.chat(
            model=model,
            messages=[
                {'role': 'system', 'content': SYSTEM_PROMPT},
                {'role': 'user', 'content': user_message},
            ],
            options={'temperature': 0.2},
        )

        content = response['message']['content'].strip()
        logger.debug(f"KnowledgeGraphAgent raw response: {content[:500]}")

        # Extract JSON
        json_match = re.search(r'\{[\s\S]*\}', content)
        if not json_match:
            raise ValueError(f"No JSON found in response: {content[:200]}")

        data = json.loads(json_match.group())

        nodes = []
        for n in data.get('nodes', []):
            if not n.get('label'):
                continue
            nodes.append({
                'label': str(n.get('label', '')).strip(),
                'type': str(n.get('type', 'Concept')).strip(),
                'description': str(n.get('description', '')).strip(),
                'properties': n.get('properties', {}),
            })

        relationships = []
        for r in data.get('relationships', []):
            if not r.get('from') or not r.get('to'):
                continue
            # Neo4j relationship types must be uppercase with underscores
            rel_type = str(r.get('type', 'RELATED_TO')).upper().replace(' ', '_')
            relationships.append({
                'from': str(r.get('from', '')).strip(),
                'to': str(r.get('to', '')).strip(),
                'type': rel_type,
                'description': str(r.get('description', '')).strip(),
            })

        logger.info(f"KnowledgeGraphAgent: {len(nodes)} nodes, {len(relationships)} relationships")
        return {'nodes': nodes, 'relationships': relationships}

    except json.JSONDecodeError as e:
        logger.error(f"KnowledgeGraphAgent JSON parse error: {e}")
        return {'nodes': [], 'relationships': []}
    except Exception as e:
        logger.error(f"KnowledgeGraphAgent error: {e}")
        raise
