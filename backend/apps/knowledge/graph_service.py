"""
Neo4j Graph Write Service
--------------------------
Writes nodes and relationships from the KnowledgeGraphAgent into Neo4j.
Uses MERGE to avoid duplicates.
"""
import logging
from .neo4j_client import write_query, run_query

logger = logging.getLogger(__name__)


def write_graph_data(nodes: list[dict], relationships: list[dict], user_id: int, document_id: int = None) -> dict:
    """
    Write extracted nodes and relationships to Neo4j.
    Uses MERGE so re-running on same data won't create duplicates.

    Returns summary: {nodes_written: int, relationships_written: int}
    """
    nodes_written = 0
    relationships_written = 0

    # Write nodes
    for node in nodes:
        try:
            query = """
            MERGE (n:KnowledgeConcept {label: $label, user_id: $user_id})
            ON CREATE SET
                n.type = $type,
                n.description = $description,
                n.document_id = $document_id,
                n.created_at = timestamp()
            ON MATCH SET
                n.description = CASE WHEN n.description = '' THEN $description ELSE n.description END
            """
            write_query(query, {
                'label': node['label'],
                'type': node.get('type', 'Concept'),
                'description': node.get('description', ''),
                'user_id': user_id,
                'document_id': document_id,
            })
            nodes_written += 1
        except Exception as e:
            logger.error(f"Failed to write node {node.get('label')}: {e}")

    # Write relationships — both nodes must exist
    for rel in relationships:
        try:
            rel_type = rel['type'].upper().replace(' ', '_').replace('-', '_')
            query = f"""
            MATCH (a:KnowledgeConcept {{label: $from_label, user_id: $user_id}})
            MATCH (b:KnowledgeConcept {{label: $to_label, user_id: $user_id}})
            MERGE (a)-[r:{rel_type}]->(b)
            ON CREATE SET r.description = $description, r.created_at = timestamp()
            """
            write_query(query, {
                'from_label': rel['from'],
                'to_label': rel['to'],
                'description': rel.get('description', ''),
                'user_id': user_id,
            })
            relationships_written += 1
        except Exception as e:
            logger.error(f"Failed to write relationship {rel.get('from')} -> {rel.get('to')}: {e}")

    logger.info(f"Neo4j write: {nodes_written} nodes, {relationships_written} relationships")
    return {'nodes_written': nodes_written, 'relationships_written': relationships_written}


def get_user_graph(user_id: int, document_id: int = None) -> dict:
    """
    Retrieve all nodes and relationships for a user from Neo4j.
    Optionally filter by document_id.
    """
    where = "WHERE n.user_id = $user_id"
    params = {'user_id': user_id}
    if document_id:
        where += " AND n.document_id = $document_id"
        params['document_id'] = document_id

    # Get nodes
    node_query = f"MATCH (n:KnowledgeConcept) {where} RETURN n.label as label, n.type as type, n.description as description, n.document_id as document_id"
    nodes = run_query(node_query, params)

    # Get relationships
    rel_query = f"""
    MATCH (a:KnowledgeConcept)-[r]->(b:KnowledgeConcept)
    WHERE a.user_id = $user_id AND b.user_id = $user_id
    RETURN a.label as from_label, type(r) as rel_type, b.label as to_label, r.description as description
    """
    rel_params = {'user_id': user_id}
    relationships = run_query(rel_query, rel_params)

    return {
        'nodes': nodes,
        'relationships': relationships,
    }


def search_graph(query_text: str, user_id: int) -> list[dict]:
    """
    Simple keyword search in Neo4j node labels and descriptions.
    """
    query = """
    MATCH (n:KnowledgeConcept)
    WHERE n.user_id = $user_id AND (toLower(n.label) CONTAINS toLower($q) OR toLower(n.description) CONTAINS toLower($q))
    RETURN n.label as label, n.type as type, n.description as description
    LIMIT 20
    """
    return run_query(query, {'user_id': user_id, 'q': query_text})
