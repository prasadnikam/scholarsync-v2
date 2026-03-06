"""
Neo4j Connection Helper
-----------------------
Manages the Neo4j driver connection — a singleton to avoid reconnecting on every request.
"""
import logging
from neo4j import GraphDatabase
from django.conf import settings

logger = logging.getLogger(__name__)

_driver = None


def get_driver():
    """Get or create the Neo4j driver."""
    global _driver
    if _driver is None:
        _driver = GraphDatabase.driver(
            settings.NEO4J_URI,
            auth=(settings.NEO4J_USER, settings.NEO4J_PASSWORD),
        )
        logger.info(f"Neo4j driver connected to {settings.NEO4J_URI}")
    return _driver


def close_driver():
    """Close the Neo4j driver (call on app shutdown)."""
    global _driver
    if _driver:
        _driver.close()
        _driver = None


def run_query(query: str, parameters: dict = None) -> list[dict]:
    """
    Execute a Cypher query and return results as a list of dicts.
    """
    driver = get_driver()
    with driver.session() as session:
        result = session.run(query, parameters or {})
        return [dict(record) for record in result]


def write_query(query: str, parameters: dict = None):
    """
    Execute a write Cypher query (CREATE, MERGE, etc.)
    """
    driver = get_driver()
    with driver.session() as session:
        session.execute_write(lambda tx: tx.run(query, parameters or {}))
