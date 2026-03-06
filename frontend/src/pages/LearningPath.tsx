import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api/client';
import toast from 'react-hot-toast';
import './LearningPath.css';

interface PathNode {
    id: number;
    title: string;
    description: string;
    source_text: string;
    page_number: number;
    order: number;
    status: 'pending' | 'in_progress' | 'complete';
    prerequisites: number[];
    tags_list: string[];
}

interface Branch {
    id: number;
    name: string;
    description: string;
    parent_branch: number | null;
    is_main: boolean;
    nodes: PathNode[];
    child_branches: { id: number; name: string }[];
}

interface LearningPath {
    id: number;
    title: string;
    description: string;
    document: number;
    branches: Branch[];
}

interface DocumentInfo {
    id: number;
    title: string;
}

const STATUS_CONFIG = {
    pending: { label: 'Pending', cls: 'badge-yellow', icon: '○' },
    in_progress: { label: 'In Progress', cls: 'badge-purple', icon: '◑' },
    complete: { label: 'Done', cls: 'badge-green', icon: '●' },
};

export default function LearningPath() {
    const { pathId } = useParams<{ pathId: string }>();
    const navigate = useNavigate();

    const [paths, setPaths] = useState<LearningPath[]>([]);
    const [selectedPath, setSelectedPath] = useState<LearningPath | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeBranch, setActiveBranch] = useState<Branch | null>(null);
    const [newBranchName, setNewBranchName] = useState('');
    const [expandedNode, setExpandedNode] = useState<number | null>(null);
    const [creatingBranch, setCreatingBranch] = useState(false);

    // Auto-generate state
    const [documents, setDocuments] = useState<DocumentInfo[]>([]);
    const [selectedDocId, setSelectedDocId] = useState<number | ''>('');
    const [generating, setGenerating] = useState(false);

    const fetchData = async () => {
        try {
            const [pathsRes, docsRes] = await Promise.all([
                api.get('/learningpath/'),
                api.get('/documents/')
            ]);

            setPaths(pathsRes.data);
            setDocuments(docsRes.data);

            const pathsList = pathsRes.data;
            if (pathId) {
                const path = pathsList.find((p: LearningPath) => p.id === parseInt(pathId));
                if (path) {
                    setSelectedPath(path);
                    const main = path.branches.find((b: Branch) => b.is_main) || path.branches[0];
                    setActiveBranch(main || null);
                }
            } else if (pathsList.length > 0) {
                setSelectedPath(pathsList[0]);
                const main = pathsList[0].branches.find((b: Branch) => b.is_main) || pathsList[0].branches[0];
                setActiveBranch(main || null);
            }
        } catch {
            toast.error('Failed to load data');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, [pathId]);

    const handleAutoGenerate = async () => {
        if (!selectedDocId) return;
        setGenerating(true);
        try {
            await api.post('/learningpath/auto-generate/', { document_id: selectedDocId });
            toast.success('Auto-generation started in the background! This may take a few minutes depending on document size.');
            setTimeout(() => fetchData(), 2000); // refresh list to see the new pending path
        } catch {
            toast.error('Failed to start auto-generation');
        } finally {
            setGenerating(false);
        }
    };

    const handleCreateBranch = async () => {
        if (!newBranchName.trim() || !selectedPath) return;
        setCreatingBranch(true);
        try {
            await api.post(`/learningpath/${selectedPath.id}/branches/`, {
                name: newBranchName.trim(),
                parent_branch_id: activeBranch?.id,
            });
            setNewBranchName('');
            toast.success('Branch created');
            fetchData();
        } catch {
            toast.error('Failed to create branch');
        } finally {
            setCreatingBranch(false);
        }
    };

    const handleStatusChange = async (nodeId: number, newStatus: string) => {
        try {
            await api.patch(`/learningpath/nodes/${nodeId}/status/`, { status: newStatus });
            // Update locally
            if (selectedPath && activeBranch) {
                const updatedBranches = selectedPath.branches.map((b) =>
                    b.id === activeBranch.id
                        ? { ...b, nodes: b.nodes.map((n) => n.id === nodeId ? { ...n, status: newStatus as any } : n) }
                        : b
                );
                const updated = { ...selectedPath, branches: updatedBranches };
                setSelectedPath(updated);
                setActiveBranch(updated.branches.find((b) => b.id === activeBranch.id) || null);
                setPaths((prev) => prev.map((p) => p.id === selectedPath.id ? updated : p));
            }
        } catch {
            toast.error('Failed to update status');
        }
    };

    const handleDeleteNode = async (nodeId: number) => {
        if (!confirm('Delete this node?')) return;
        try {
            await api.delete(`/learningpath/nodes/${nodeId}/`);
            fetchData();
            toast.success('Node deleted');
        } catch {
            toast.error('Failed to delete');
        }
    };

    const getPrereqTitles = (prereqIds: number[], allNodes: PathNode[]) => {
        return prereqIds.map((id) => allNodes.find((n) => n.id === id)?.title).filter(Boolean);
    };

    if (loading) {
        return (
            <div className="lp-loading">
                <span className="spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
                <p>Loading learning paths...</p>
            </div>
        );
    }

    const renderEmptyStateOrGenerate = () => (
        <div className="lp-empty">
            <div className="empty-icon">🌿</div>
            <h3>No learning paths yet</h3>
            <p>Select a document to automatically generate a learning path and knowledge graph.</p>

            <div style={{ marginTop: 24, padding: 24, background: 'var(--surface-color)', borderRadius: 12, border: '1px solid var(--border-color)', maxWidth: 400, width: '100%' }}>
                <h4 style={{ marginBottom: 16, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Auto-Generate Path</h4>
                <select
                    className="input"
                    style={{ width: '100%', marginBottom: 16 }}
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(Number(e.target.value))}
                >
                    <option value="">-- Select a Document --</option>
                    {documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>{doc.title}</option>
                    ))}
                </select>
                <button
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    disabled={!selectedDocId || generating}
                    onClick={handleAutoGenerate}
                >
                    {generating ? <span className="spinner" /> : '✨ Auto-Generate'}
                </button>
            </div>

            <p style={{ marginTop: 24, fontSize: '0.85rem', color: 'var(--text-tertiary)' }}>
                You can also go to a document in Study View and manually select text to build a path.
            </p>
            <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => navigate('/library')}>Go to Library</button>
        </div>
    );

    if (paths.length === 0) {
        return renderEmptyStateOrGenerate();
    }

    return (
        <div className="lp-page">
            {/* Left: Path list */}
            <div className="lp-sidebar">
                <div className="page-header" style={{ marginBottom: 16 }}>
                    <h1 className="page-title" style={{ fontSize: '1rem' }}>Learning Paths</h1>
                </div>

                <div className="lp-auto-generate-mini" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <select
                        className="input"
                        style={{ width: '100%', padding: '6px 10px', fontSize: '0.8rem' }}
                        value={selectedDocId}
                        onChange={(e) => setSelectedDocId(Number(e.target.value))}
                    >
                        <option value="">-- Auto-Generate from Doc --</option>
                        {documents.map((doc) => (
                            <option key={doc.id} value={doc.id}>{doc.title}</option>
                        ))}
                    </select>
                    <button
                        className="btn btn-secondary"
                        style={{ width: '100%', padding: '6px' }}
                        disabled={!selectedDocId || generating}
                        onClick={handleAutoGenerate}
                    >
                        {generating ? <span className="spinner" /> : '✨ Auto-Generate'}
                    </button>
                </div>

                <div className="lp-list">
                    {paths.map((path) => (
                        <button
                            key={path.id}
                            className={`lp-list-item ${selectedPath?.id === path.id ? 'active' : ''}`}
                            onClick={() => {
                                setSelectedPath(path);
                                navigate(`/paths/${path.id}`);
                                const main = path.branches.find((b) => b.is_main) || path.branches[0];
                                setActiveBranch(main || null);
                            }}
                        >
                            <span className="lp-list-icon">🌿</span>
                            <span className="lp-list-title">{path.title}</span>
                            <span className="lp-list-count">{path.branches.reduce((sum, b) => sum + b.nodes.length, 0)} nodes</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Center: Branch tree + nodes */}
            {selectedPath && (
                <div className="lp-main">
                    <div className="lp-path-header">
                        <div>
                            <h2 className="lp-path-title">{selectedPath.title}</h2>
                            <p className="lp-path-meta">
                                {selectedPath.branches.length} branches · {selectedPath.branches.reduce((sum, b) => sum + b.nodes.length, 0)} nodes total
                            </p>
                        </div>
                        <button className="btn btn-ghost" onClick={() => navigate(`/study/${selectedPath.document}`)}>
                            ← Back to document
                        </button>
                    </div>

                    {/* Branch tabs (git-style) */}
                    <div className="branch-tabs-row">
                        <div className="branch-tabs">
                            {selectedPath.branches.map((branch) => (
                                <button
                                    key={branch.id}
                                    className={`branch-tab ${activeBranch?.id === branch.id ? 'active' : ''}`}
                                    onClick={() => setActiveBranch(branch)}
                                >
                                    <span className="branch-dot">{branch.is_main ? '◆' : '◇'}</span>
                                    {branch.name}
                                    <span className="branch-node-count">{branch.nodes.length}</span>
                                </button>
                            ))}
                        </div>
                        {/* Create branch */}
                        <div className="create-branch-row">
                            <input
                                className="input"
                                placeholder="new-branch-name"
                                value={newBranchName}
                                onChange={(e) => setNewBranchName(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleCreateBranch()}
                                style={{ maxWidth: 180 }}
                            />
                            <button
                                id="create-branch-btn"
                                className="btn btn-secondary"
                                onClick={handleCreateBranch}
                                disabled={creatingBranch || !newBranchName.trim()}
                            >
                                {creatingBranch ? <span className="spinner" /> : '＋ Branch'}
                            </button>
                        </div>
                    </div>

                    {/* Node tree for active branch */}
                    {activeBranch && (
                        <div className="node-tree">
                            {activeBranch.nodes.length === 0 ? (
                                <div className="nodes-empty">
                                    <p>No nodes yet. Go to a document and select text to add nodes to this branch.</p>
                                </div>
                            ) : (
                                <div className="nodes-list">
                                    {activeBranch.nodes.map((node, idx) => {
                                        const cfg = STATUS_CONFIG[node.status];
                                        const isExpanded = expandedNode === node.id;
                                        const prereqTitles = getPrereqTitles(node.prerequisites, activeBranch.nodes);

                                        return (
                                            <div key={node.id} className={`node-wrapper`}>
                                                {/* Connector line */}
                                                {idx > 0 && <div className="node-connector" />}

                                                <div className={`node-card card ${node.status}`} onClick={() => setExpandedNode(isExpanded ? null : node.id)}>
                                                    <div className="node-card-header">
                                                        <div className="node-order">#{node.order + 1}</div>
                                                        <h3 className="node-title">{node.title}</h3>
                                                        <span className={`badge ${cfg.cls}`}>{cfg.icon} {cfg.label}</span>
                                                    </div>

                                                    {prereqTitles.length > 0 && (
                                                        <div className="node-prereqs">
                                                            Requires: {prereqTitles.map((t, i) => (
                                                                <span key={i} className="prereq-pill">{t}</span>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {isExpanded && (
                                                        <div className="node-expanded">
                                                            <p className="node-description">{node.description}</p>
                                                            {node.source_text && (
                                                                <blockquote className="node-source">"{node.source_text.slice(0, 200)}..."</blockquote>
                                                            )}
                                                            {node.tags_list.length > 0 && (
                                                                <div className="node-tags">
                                                                    {node.tags_list.map((t) => <span key={t} className="tag">{t}</span>)}
                                                                </div>
                                                            )}
                                                            <div className="node-actions">
                                                                <select
                                                                    className="input"
                                                                    value={node.status}
                                                                    style={{ maxWidth: 150, padding: '6px 10px', fontSize: '0.8rem' }}
                                                                    onChange={(e) => handleStatusChange(node.id, e.target.value)}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                >
                                                                    <option value="pending">Pending</option>
                                                                    <option value="in_progress">In Progress</option>
                                                                    <option value="complete">Complete</option>
                                                                </select>
                                                                <button
                                                                    className="btn btn-danger"
                                                                    style={{ fontSize: '0.75rem' }}
                                                                    onClick={(e) => { e.stopPropagation(); handleDeleteNode(node.id); }}
                                                                >
                                                                    Delete
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
