"""
AI Agent 1: LearningPathAgent
-------------------------------
Given a marked passage from a PDF, this agent:
1. Sends the passage to Ollama (local LLM)
2. Gets back a list of learning nodes with prerequisites
3. Returns structured data to be saved as PathNode records

The agent is dynamic: it considers the existing nodes in the branch
so it can link prerequisites to already-existing nodes.
"""
import json
import logging
import re
from ollama import Client
from django.conf import settings

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a learning path architect. Your job is to analyze a passage from a book or paper and extract structured learning nodes that a student should study to understand it.

Rules:
- Return ONLY valid JSON. No markdown, no explanation, just the JSON object.
- Each node has: title, description, tags (list), prerequisites (list of titles from existing_nodes or from your returned nodes)
- Prerequisites should form a logical learning order (basics before advanced)
- Keep titles concise (max 8 words)
- Keep descriptions focused (2-3 sentences max)
- Return 2-5 nodes per passage — don't over-generate"""

NODE_SCHEMA = """
Return this exact JSON structure:
{
  "nodes": [
    {
      "title": "Concept Title",
      "description": "What this concept is and why it matters.",
      "tags": ["tag1", "tag2"],
      "prerequisites": ["Title of prerequisite node"]
    }
  ]
}
"""


def run_learning_path_agent(
    passage: str,
    existing_node_titles: list[str] = None,
    document_title: str = "",
) -> list[dict]:
    """
    Call Ollama to generate learning path nodes from a passage.

    Args:
        passage: The highlighted/marked text from the PDF
        existing_node_titles: Titles of nodes already in this branch
        document_title: Title of the source document for context

    Returns:
        List of node dicts with keys: title, description, tags, prerequisites
    """
    existing_node_titles = existing_node_titles or []
    model = getattr(settings, 'OLLAMA_MODEL', 'qwen2.5:3b')
    base_url = getattr(settings, 'OLLAMA_BASE_URL', 'http://localhost:11434')
    client = Client(host=base_url)

    existing_context = ""
    if existing_node_titles:
        existing_context = f"\nExisting nodes in this learning path (you can reference these in prerequisites):\n" + \
                           "\n".join(f"- {t}" for t in existing_node_titles)

    user_message = f"""Document: {document_title or 'Unknown'}
{existing_context}

Passage to analyze:
---
{passage[:2000]}
---

{NODE_SCHEMA}"""

    try:
        logger.info(f"LearningPathAgent: calling Ollama model={model} at {base_url}")
        response = client.chat(
            model=model,
            messages=[
                {'role': 'system', 'content': SYSTEM_PROMPT},
                {'role': 'user', 'content': user_message},
            ],
            options={'temperature': 0.3},
        )

        content = response['message']['content'].strip()
        logger.debug(f"LearningPathAgent raw response: {content[:500]}")

        # Extract JSON from the response (handle cases where LLM adds extra text)
        json_match = re.search(r'\{[\s\S]*\}', content)
        if not json_match:
            raise ValueError(f"No JSON found in response: {content[:200]}")

        data = json.loads(json_match.group())
        nodes = data.get('nodes', [])

        # Validate and clean
        cleaned_nodes = []
        for node in nodes:
            if not node.get('title'):
                continue
            cleaned_nodes.append({
                'title': str(node.get('title', '')).strip()[:255],
                'description': str(node.get('description', '')).strip(),
                'tags': [str(t).strip() for t in node.get('tags', []) if t],
                'prerequisites': [str(p).strip() for p in node.get('prerequisites', []) if p],
            })

        logger.info(f"LearningPathAgent: generated {len(cleaned_nodes)} nodes")
        return cleaned_nodes

    except json.JSONDecodeError as e:
        logger.error(f"LearningPathAgent JSON parse error: {e}")
        # Return a minimal fallback node
        return [{
            'title': 'Concept from passage',
            'description': passage[:200],
            'tags': [],
            'prerequisites': [],
        }]
    except Exception as e:
        logger.error(f"LearningPathAgent error: {e}")
        raise
