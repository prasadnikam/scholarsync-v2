import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api/client';
import toast from 'react-hot-toast';
import './StudyView.css';

interface Chunk {
    id: number;
    chunk_index: number;
    text: string;
    page_number: number;
}

interface LearningPath {
    id: number;
    title: string;
    document: number;
    branches: { id: number; name: string; nodes: any[] }[];
}

export default function StudyView() {
    const { docId } = useParams<{ docId: string }>();
    const navigate = useNavigate();

    const [document, setDocument] = useState<any>(null);
    const [chunks, setChunks] = useState<Chunk[]>([]);
    const [paths, setPaths] = useState<LearningPath[]>([]);
    const [loading, setLoading] = useState(true);

    // Passage panel state
    const [selectedText, setSelectedText] = useState('');
    const [selectedChunk, setSelectedChunk] = useState<Chunk | null>(null);
    const [panelMode, setPanelMode] = useState<'idle' | 'selecting' | 'acting'>('idle');
    const [agentRunning, setAgentRunning] = useState<'path' | 'graph' | null>(null);
    const [agentResult, setAgentResult] = useState<any>(null);
    const [selectedPathId, setSelectedPathId] = useState<number | ''>('');
    const [selectedBranchId, setSelectedBranchId] = useState<number | ''>('');
    const [newPathTitle, setNewPathTitle] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [searching, setSearching] = useState(false);

    useEffect(() => {
        const fetchAll = async () => {
            try {
                const [docRes, chunksRes, pathsRes] = await Promise.all([
                    api.get(`/documents/${docId}/`),
                    api.get(`/documents/${docId}/chunks/`),
                    api.get('/learningpath/'),
                ]);
                setDocument(docRes.data);
                setChunks(chunksRes.data);
                setPaths(pathsRes.data);
            } catch {
                toast.error('Failed to load document');
                navigate('/library');
            } finally {
                setLoading(false);
            }
        };
        fetchAll();
    }, [docId]);

    // Detect text selection in chunk list
    const handleMouseUp = useCallback(() => {
        const selection = window.getSelection();
        if (selection && selection.toString().trim().length > 20) {
            setSelectedText(selection.toString().trim());
            setPanelMode('selecting');
        }
    }, []);

    const clearSelection = () => {
        setSelectedText('');
        setSelectedChunk(null);
        setPanelMode('idle');
        setAgentResult(null);
        setAgentRunning(null);
    };

    const handleAddToPath = async () => {
        if (!selectedText) return;
        if (!selectedBranchId) {
            toast.error('Select a branch first');
            return;
        }
        setAgentRunning('path');
        try {
            const res = await api.post(`/learningpath/branches/${selectedBranchId}/add-from-passage/`, {
                passage: selectedText,
                page_number: selectedChunk?.page_number || 0,
            });
            setAgentResult({ type: 'path', data: res.data });
            toast.success(`${res.data.nodes_created} learning nodes created!`);
        } catch (err: any) {
            toast.error(err.response?.data?.error || 'Agent failed');
        } finally {
            setAgentRunning(null);
        }
    };

    const handleExtractToGraph = async () => {
        if (!selectedText) return;
        setAgentRunning('graph');
        try {
            const res = await api.post('/knowledge/extract/', {
                passage: selectedText,
                document_id: docId ? parseInt(docId) : undefined,
                page_number: selectedChunk?.page_number || 0,
            });
            setAgentResult({ type: 'graph', data: res.data });
            toast.success(`${res.data.nodes_extracted} concepts extracted to knowledge graph!`);
        } catch (err: any) {
            toast.error(err.response?.data?.error || 'Agent failed');
        } finally {
            setAgentRunning(null);
        }
    };

    const handleCreatePath = async () => {
        if (!newPathTitle.trim()) return;
        try {
            const res = await api.post('/learningpath/', {
                document: parseInt(docId!),
                title: newPathTitle.trim(),
            });
            setPaths((prev) => [res.data, ...prev]);
            setSelectedPathId(res.data.id);
            const mainBranch = res.data.branches?.find((b: any) => b.is_main);
            if (mainBranch) setSelectedBranchId(mainBranch.id);
            setNewPathTitle('');
            toast.success('Learning path created');
        } catch {
            toast.error('Failed to create path');
        }
    };

    const handleSearch = async () => {
        if (!searchQuery.trim()) return;
        setSearching(true);
        try {
            const res = await api.post('/documents/search/', {
                query: searchQuery,
                document_id: parseInt(docId!),
                top_k: 5,
            });
            setSearchResults(res.data.results);
        } catch {
            toast.error('Search failed');
        } finally {
            setSearching(false);
        }
    };

    const selectedPath = paths.find((p) => p.id === selectedPathId);

    if (loading) {
        return (
            <div className="study-loading">
                <span className="spinner" style={{ width: 40, height: 40, borderWidth: 3 }} />
                <p>Loading document...</p>
            </div>
        );
    }

    return (
        <div className="study-page">
            {/* Header */}
            <div className="study-header">
                <button className="btn btn-ghost" onClick={() => navigate('/library')}>← Library</button>
                <h2 className="study-title">{document?.title}</h2>
                <div className="study-meta">
                    <span className="badge badge-green">Ready</span>
                    <span className="doc-chunks-meta">{chunks.length} chunks</span>
                </div>
            </div>

            <div className="study-layout">
                {/* Left: Chunk Reader */}
                <div className="chunk-reader" onMouseUp={handleMouseUp}>
                    {/* Semantic Search */}
                    <div className="search-bar">
                        <input
                            className="input"
                            placeholder="Search this document..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                        />
                        <button className="btn btn-secondary" onClick={handleSearch} disabled={searching}>
                            {searching ? <span className="spinner" /> : '🔍'}
                        </button>
                    </div>

                    {searchResults.length > 0 && (
                        <div className="search-results">
                            <div className="search-results-header">
                                Search results
                                <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setSearchResults([])}>✕ clear</button>
                            </div>
                            {searchResults.map((r, i) => (
                                <div key={i} className="search-result-item" onClick={() => {
                                    setSelectedText(r.text);
                                    setPanelMode('selecting');
                                }}>
                                    <span className="badge badge-purple" style={{ marginBottom: 4 }}>Page {r.page_number}</span>
                                    <p>{r.text.slice(0, 200)}...</p>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="chunks-hint">
                        💡 Select any text below to add it to your learning path or knowledge graph
                    </div>

                    <div className="chunks-list">
                        {chunks.map((chunk) => (
                            <div
                                key={chunk.id}
                                className={`chunk-item ${selectedChunk?.id === chunk.id ? 'selected' : ''}`}
                                onClick={() => setSelectedChunk(chunk)}
                            >
                                <div className="chunk-header">
                                    <span className="chunk-page">Page {chunk.page_number}</span>
                                    <span className="chunk-index">#{chunk.chunk_index}</span>
                                </div>
                                <p className="chunk-text">{chunk.text}</p>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Right: Passage Action Panel */}
                <div className="passage-panel">
                    {panelMode === 'idle' && (
                        <div className="panel-idle">
                            <div className="panel-idle-icon">✏️</div>
                            <p>Select text from the document to add to your learning path or extract concepts to the knowledge graph.</p>
                        </div>
                    )}

                    {(panelMode === 'selecting' || panelMode === 'acting') && (
                        <div className="panel-active">
                            <div className="panel-section">
                                <div className="panel-section-header">
                                    <span>Selected Passage</span>
                                    <button className="btn btn-ghost" onClick={clearSelection}>✕</button>
                                </div>
                                <div className="selected-text-preview">
                                    "{selectedText.slice(0, 300)}{selectedText.length > 300 ? '...' : ''}"
                                </div>
                            </div>

                            {/* Add to Learning Path */}
                            <div className="panel-section">
                                <h4 className="panel-section-title">🌿 Add to Learning Path</h4>
                                <div className="form-group">
                                    <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 6 }}>Select a path:</p>
                                    <select
                                        className="input"
                                        value={selectedPathId}
                                        onChange={(e) => {
                                            const pid = parseInt(e.target.value);
                                            setSelectedPathId(pid);
                                            setSelectedBranchId('');
                                        }}
                                    >
                                        <option value="">— Choose path —</option>
                                        {paths.filter((p) => p.document === parseInt(docId!) || !docId).map((p) => (
                                            <option key={p.id} value={p.id}>{p.title}</option>
                                        ))}
                                    </select>
                                </div>

                                {selectedPath && (
                                    <div className="form-group">
                                        <select
                                            className="input"
                                            value={selectedBranchId}
                                            onChange={(e) => setSelectedBranchId(parseInt(e.target.value))}
                                        >
                                            <option value="">— Choose branch —</option>
                                            {selectedPath.branches.map((b) => (
                                                <option key={b.id} value={b.id}>{b.name} ({b.nodes?.length || 0} nodes)</option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                {/* Create new path shortcut */}
                                <div className="create-path-row">
                                    <input
                                        className="input"
                                        placeholder="New path title..."
                                        value={newPathTitle}
                                        onChange={(e) => setNewPathTitle(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleCreatePath()}
                                    />
                                    <button className="btn btn-secondary" onClick={handleCreatePath} disabled={!newPathTitle.trim()}>
                                        Create
                                    </button>
                                </div>

                                <button
                                    id="add-to-path-btn"
                                    className="btn btn-primary"
                                    style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
                                    onClick={handleAddToPath}
                                    disabled={!selectedBranchId || agentRunning === 'path'}
                                >
                                    {agentRunning === 'path' ? (
                                        <><span className="spinner" style={{ width: 16, height: 16 }} /> Agent working...</>
                                    ) : '✦ Generate Learning Nodes'}
                                </button>
                            </div>

                            {/* Extract to Knowledge Graph */}
                            <div className="panel-section">
                                <h4 className="panel-section-title">🕸️ Extract to Knowledge Graph</h4>
                                <button
                                    id="extract-graph-btn"
                                    className="btn btn-secondary"
                                    style={{ width: '100%', justifyContent: 'center' }}
                                    onClick={handleExtractToGraph}
                                    disabled={agentRunning === 'graph'}
                                >
                                    {agentRunning === 'graph' ? (
                                        <><span className="spinner" style={{ width: 16, height: 16 }} /> Agent working...</>
                                    ) : '✦ Extract Concepts & Relations'}
                                </button>
                            </div>

                            {/* Result display */}
                            {agentResult && (
                                <div className="agent-result">
                                    {agentResult.type === 'path' && (
                                        <>
                                            <div className="result-header">✅ {agentResult.data.nodes_created} nodes created</div>
                                            {agentResult.data.nodes?.map((n: any) => (
                                                <div key={n.id} className="result-node">
                                                    <strong>{n.title}</strong>
                                                    <p>{n.description}</p>
                                                    {n.tags_list?.length > 0 && (
                                                        <div className="result-tags">
                                                            {n.tags_list.map((t: string) => <span key={t} className="tag">{t}</span>)}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                            <Link to={`/paths/${selectedPathId}`} className="btn btn-ghost" style={{ marginTop: 8 }}>
                                                Open Learning Path →
                                            </Link>
                                        </>
                                    )}
                                    {agentResult.type === 'graph' && (
                                        <>
                                            <div className="result-header">✅ {agentResult.data.nodes_extracted} concepts, {agentResult.data.relationships_extracted} relations</div>
                                            {agentResult.data.nodes?.map((n: any, i: number) => (
                                                <div key={i} className="result-node">
                                                    <strong>{n.label}</strong>
                                                    <span className="badge badge-teal" style={{ marginLeft: 6 }}>{n.type}</span>
                                                    <p>{n.description}</p>
                                                </div>
                                            ))}
                                            <Link to="/graph" className="btn btn-ghost" style={{ marginTop: 8 }}>
                                                Open Knowledge Graph →
                                            </Link>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
