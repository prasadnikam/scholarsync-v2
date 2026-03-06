import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../api/client';
import toast from 'react-hot-toast';
import './KnowledgeGraph.css';

interface GraphNode {
    label: string;
    type: string;
    description: string;
    document_id?: number;
}

interface GraphRelationship {
    from_label: string;
    rel_type: string;
    to_label: string;
    description?: string;
}

interface CanvasNode extends GraphNode {
    x: number;
    y: number;
    vx: number;
    vy: number;
}

const TYPE_COLORS: Record<string, string> = {
    Concept: '#7c6af5',
    Algorithm: '#42c4b0',
    Model: '#f5a642',
    Framework: '#f565a8',
    Technique: '#65b4f5',
    Theory: '#a4f565',
    Tool: '#f5d565',
    default: '#8b91a7',
};

const TYPE_LIST = Object.keys(TYPE_COLORS).filter((k) => k !== 'default');

function getThemeVars() {
    const isLight = document.body.classList.contains('light');
    return {
        graphBg: isLight ? '#f5f7ff' : '#0f1118',
        edgeColor: isLight ? 'rgba(120,130,170,0.7)' : 'rgba(60,70,105,0.9)',
        edgeLabelColor: isLight ? 'rgba(100,110,150,0.9)' : 'rgba(139,145,167,0.8)',
        nodeText: isLight ? '#1a1d2e' : '#e8eaf0',
        gridColor: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.03)',
    };
}

export default function KnowledgeGraph() {
    const [nodes, setNodes] = useState<GraphNode[]>([]);
    const [relationships, setRelationships] = useState<GraphRelationship[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const [searchResults, setSearchResults] = useState<GraphNode[]>([]);
    const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
    const [filterType, setFilterType] = useState<string>('all');
    const [zoom, setZoomState] = useState(1);
    const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const [showMinimap, setShowMinimap] = useState(true);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const animRef = useRef<number>(0);
    const canvasNodes = useRef<CanvasNode[]>([]);
    const dragging = useRef<{ node: CanvasNode; offsetX: number; offsetY: number } | null>(null);
    const panRef = useRef<{ startX: number; startY: number; ox: number; oy: number } | null>(null);
    const zoomRef = useRef(1);
    const panOffsetRef = useRef({ x: 0, y: 0 });
    const selectedNodeRef = useRef<GraphNode | null>(null);
    const filterTypeRef = useRef<string>('all');
    const simulationRunning = useRef(false);

    // Sync refs with state for use inside requestAnimationFrame
    useEffect(() => { zoomRef.current = zoom; }, [zoom]);
    useEffect(() => { panOffsetRef.current = panOffset; }, [panOffset]);
    useEffect(() => { selectedNodeRef.current = selectedNode; }, [selectedNode]);
    useEffect(() => { filterTypeRef.current = filterType; }, [filterType]);

    const fetchGraph = useCallback(async () => {
        try {
            const res = await api.get('/knowledge/graph/');
            setNodes(res.data.nodes || []);
            setRelationships(res.data.relationships || []);
        } catch {
            toast.error('Failed to load knowledge graph');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchGraph(); }, [fetchGraph]);

    // Initialize canvas nodes
    useEffect(() => {
        if (!nodes.length || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const w = canvas.clientWidth || 900;
        const h = canvas.clientHeight || 560;

        canvasNodes.current = nodes.map((n, i) => {
            const angle = (i / nodes.length) * Math.PI * 2;
            const radius = Math.min(w, h) * 0.35;
            return {
                ...n,
                x: w / 2 + radius * Math.cos(angle) + (Math.random() - 0.5) * 80,
                y: h / 2 + radius * Math.sin(angle) + (Math.random() - 0.5) * 80,
                vx: 0,
                vy: 0,
            };
        });

        if (!simulationRunning.current) {
            simulationRunning.current = true;
            startAnimation();
        }
        return () => {
            cancelAnimationFrame(animRef.current);
            simulationRunning.current = false;
        };
    }, [nodes]);

    const startAnimation = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const NODE_RADIUS = 24;
        const REPULSION = 3200;
        const ATTRACTION = 0.006;
        const DAMPING = 0.72;
        let simStep = 0;

        const draw = () => {
            const w = canvas.width;
            const h = canvas.height;
            const z = zoomRef.current;
            const pan = panOffsetRef.current;
            const theme = getThemeVars();
            const selectedLabel = selectedNodeRef.current?.label;
            const typeFilter = filterTypeRef.current;

            ctx.clearRect(0, 0, w, h);

            // Background
            ctx.fillStyle = theme.graphBg;
            ctx.fillRect(0, 0, w, h);

            // Grid
            ctx.save();
            ctx.strokeStyle = theme.gridColor;
            ctx.lineWidth = 1;
            const gridSize = 40 * z;
            const ox = (pan.x % gridSize + gridSize) % gridSize;
            const oy = (pan.y % gridSize + gridSize) % gridSize;
            for (let gx = ox; gx < w; gx += gridSize) {
                ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
            }
            for (let gy = oy; gy < h; gy += gridSize) {
                ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
            }
            ctx.restore();

            ctx.save();
            ctx.translate(pan.x, pan.y);
            ctx.scale(z, z);

            // Run physics (slow down over time)
            const cNodes = canvasNodes.current;
            if (simStep < 300) {
                simStep++;
                for (let i = 0; i < cNodes.length; i++) {
                    let fx = 0, fy = 0;

                    for (let j = 0; j < cNodes.length; j++) {
                        if (i === j) continue;
                        const dx = cNodes[i].x - cNodes[j].x;
                        const dy = cNodes[i].y - cNodes[j].y;
                        const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 10);
                        const force = REPULSION / (dist * dist);
                        fx += dx / dist * force;
                        fy += dy / dist * force;
                    }

                    relationships.forEach((rel) => {
                        const from = cNodes.find((n) => n.label === rel.from_label);
                        const to = cNodes.find((n) => n.label === rel.to_label);
                        if (from && to) {
                            const isFrom = cNodes[i].label === rel.from_label;
                            const isTo = cNodes[i].label === rel.to_label;
                            if (isFrom || isTo) {
                                const other = isFrom ? to : from;
                                const dx = other.x - cNodes[i].x;
                                const dy = other.y - cNodes[i].y;
                                fx += dx * ATTRACTION;
                                fy += dy * ATTRACTION;
                            }
                        }
                    });

                    // Center gravity
                    fx += (w / (2 * z) - cNodes[i].x) * 0.0003;
                    fy += (h / (2 * z) - cNodes[i].y) * 0.0003;

                    if (dragging.current?.node !== cNodes[i]) {
                        cNodes[i].vx = (cNodes[i].vx + fx) * DAMPING;
                        cNodes[i].vy = (cNodes[i].vy + fy) * DAMPING;
                        cNodes[i].x += cNodes[i].vx;
                        cNodes[i].y += cNodes[i].vy;
                    }
                }
            }

            const visibleNodes = typeFilter === 'all'
                ? cNodes
                : cNodes.filter((n) => n.type === typeFilter);

            const visibleLabels = new Set(visibleNodes.map((n) => n.label));

            // Draw edges
            relationships.forEach((rel) => {
                const from = cNodes.find((n) => n.label === rel.from_label);
                const to = cNodes.find((n) => n.label === rel.to_label);
                if (!from || !to) return;
                if (!visibleLabels.has(from.label) || !visibleLabels.has(to.label)) return;

                const isHighlighted = selectedLabel === from.label || selectedLabel === to.label;
                const alpha = selectedLabel ? (isHighlighted ? 1 : 0.1) : 0.75;

                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.beginPath();
                ctx.moveTo(from.x, from.y);
                ctx.lineTo(to.x, to.y);
                ctx.strokeStyle = isHighlighted
                    ? (TYPE_COLORS[from.type] || TYPE_COLORS.default)
                    : theme.edgeColor;
                ctx.lineWidth = isHighlighted ? 2 : 1.2;
                ctx.stroke();

                // Arrow
                const angle = Math.atan2(to.y - from.y, to.x - from.x);
                const ax = to.x - Math.cos(angle) * (NODE_RADIUS + 5);
                const ay = to.y - Math.sin(angle) * (NODE_RADIUS + 5);
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(ax - 9 * Math.cos(angle - 0.4), ay - 9 * Math.sin(angle - 0.4));
                ctx.lineTo(ax - 9 * Math.cos(angle + 0.4), ay - 9 * Math.sin(angle + 0.4));
                ctx.closePath();
                ctx.fillStyle = isHighlighted
                    ? (TYPE_COLORS[from.type] || TYPE_COLORS.default)
                    : theme.edgeColor;
                ctx.fill();

                // Relationship label (only when highlighted or no selection)
                if (isHighlighted || !selectedLabel) {
                    const mx = (from.x + to.x) / 2;
                    const my = (from.y + to.y) / 2;
                    ctx.fillStyle = theme.edgeLabelColor;
                    ctx.font = '9px Inter, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(rel.rel_type.replace(/_/g, ' '), mx, my - 4);
                }
                ctx.restore();
            });

            // Draw nodes
            visibleNodes.forEach((node) => {
                const color = TYPE_COLORS[node.type] || TYPE_COLORS.default;
                const isSelected = selectedLabel === node.label;
                const isConnected = selectedLabel
                    ? relationships.some(
                        (r) =>
                            (r.from_label === selectedLabel && r.to_label === node.label) ||
                            (r.to_label === selectedLabel && r.from_label === node.label)
                    )
                    : false;

                const dimmed = selectedLabel && !isSelected && !isConnected;
                ctx.globalAlpha = dimmed ? 0.2 : 1;

                // Outer glow for selected
                if (isSelected) {
                    const grd = ctx.createRadialGradient(node.x, node.y, NODE_RADIUS, node.x, node.y, NODE_RADIUS + 22);
                    grd.addColorStop(0, color + '55');
                    grd.addColorStop(1, 'transparent');
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, NODE_RADIUS + 22, 0, Math.PI * 2);
                    ctx.fillStyle = grd;
                    ctx.fill();
                }

                // Connected ring
                if (isConnected) {
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, NODE_RADIUS + 5, 0, Math.PI * 2);
                    ctx.strokeStyle = color + '55';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }

                // Node body
                ctx.beginPath();
                ctx.arc(node.x, node.y, NODE_RADIUS, 0, Math.PI * 2);
                ctx.fillStyle = isSelected ? color + 'cc' : color + '22';
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = isSelected ? 2.5 : 1.5;
                ctx.stroke();

                // Label
                ctx.fillStyle = isSelected ? '#ffffff' : theme.nodeText;
                ctx.font = `${isSelected ? 600 : 400} 10px Inter, sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.globalAlpha = dimmed ? 0.2 : 1;

                const words = node.label.split(' ');
                if (words.length <= 2) {
                    const line1 = words.slice(0, 1).join(' ').slice(0, 13);
                    const line2 = words.slice(1).join(' ').slice(0, 13);
                    if (words.length === 1) {
                        ctx.fillText(line1, node.x, node.y);
                    } else {
                        ctx.fillText(line1, node.x, node.y - 6);
                        ctx.fillText(line2, node.x, node.y + 6);
                    }
                } else {
                    ctx.fillText(words.slice(0, 2).join(' ').slice(0, 13), node.x, node.y - 6);
                    ctx.fillText(words.slice(2, 4).join(' ').slice(0, 13), node.x, node.y + 6);
                }

                ctx.globalAlpha = 1;
            });

            ctx.restore();

            // Minimap
            if (showMinimap && cNodes.length > 0) {
                drawMinimap(ctx, cNodes, w, h, z, pan, NODE_RADIUS, selectedLabel);
            }

            animRef.current = requestAnimationFrame(draw);
        };

        draw();
    };

    const drawMinimap = (
        ctx: CanvasRenderingContext2D,
        cNodes: CanvasNode[],
        w: number,
        h: number,
        z: number,
        pan: { x: number; y: number },
        nodeR: number,
        selectedLabel?: string | null
    ) => {
        const mm = { x: w - 130, y: h - 100, w: 120, h: 90 };
        const padding = 20;
        const xs = cNodes.map((n) => n.x);
        const ys = cNodes.map((n) => n.y);
        const minX = Math.min(...xs) - padding;
        const maxX = Math.max(...xs) + padding;
        const minY = Math.min(...ys) - padding;
        const maxY = Math.max(...ys) + padding;
        const scaleX = mm.w / (maxX - minX || 1);
        const scaleY = mm.h / (maxY - minY || 1);
        const scale = Math.min(scaleX, scaleY);

        ctx.save();
        ctx.fillStyle = 'rgba(10,12,20,0.75)';
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(mm.x - 4, mm.y - 4, mm.w + 8, mm.h + 8, 6);
        ctx.fill();
        ctx.stroke();

        cNodes.forEach((node) => {
            const color = TYPE_COLORS[node.type] || TYPE_COLORS.default;
            const nx = mm.x + (node.x - minX) * scale;
            const ny = mm.y + (node.y - minY) * scale;
            ctx.beginPath();
            ctx.arc(nx, ny, node.label === selectedLabel ? 3.5 : 2, 0, Math.PI * 2);
            ctx.fillStyle = color + (node.label === selectedLabel ? 'ff' : 'aa');
            ctx.fill();
        });

        // Viewport rect
        const vpX = mm.x + (-pan.x / z - minX) * scale;
        const vpY = mm.y + (-pan.y / z - minY) * scale;
        const vpW = (w / z) * scale;
        const vpH = (h / z) * scale;
        ctx.strokeStyle = 'rgba(124,106,245,0.6)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(vpX, vpY, vpW, vpH);

        ctx.restore();
    };

    // ── Event Handlers ──────────────────────────────────────────

    const eventToCanvas = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const cx = (e.clientX - rect.left) * scaleX;
        const cy = (e.clientY - rect.top) * scaleY;
        // Convert to world coords
        const wx = (cx - panOffsetRef.current.x) / zoomRef.current;
        const wy = (cy - panOffsetRef.current.y) / zoomRef.current;
        return { cx, cy, wx, wy };
    };

    const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const { wx, wy, cx, cy } = eventToCanvas(e);
        const typeFilter = filterTypeRef.current;
        const visible = typeFilter === 'all'
            ? canvasNodes.current
            : canvasNodes.current.filter((n) => n.type === typeFilter);

        for (const node of visible) {
            const dist = Math.sqrt((node.x - wx) ** 2 + (node.y - wy) ** 2);
            if (dist < 24) {
                dragging.current = { node, offsetX: wx - node.x, offsetY: wy - node.y };
                setSelectedNode(node);
                return;
            }
        }
        // Start pan
        setIsPanning(true);
        panRef.current = { startX: cx, startY: cy, ox: panOffsetRef.current.x, oy: panOffsetRef.current.y };
        setSelectedNode(null);
    };

    const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const cx = (e.clientX - rect.left) * scaleX;
        const cy = (e.clientY - rect.top) * scaleY;

        if (dragging.current) {
            const wx = (cx - panOffsetRef.current.x) / zoomRef.current;
            const wy = (cy - panOffsetRef.current.y) / zoomRef.current;
            dragging.current.node.x = wx - dragging.current.offsetX;
            dragging.current.node.y = wy - dragging.current.offsetY;
            dragging.current.node.vx = 0;
            dragging.current.node.vy = 0;
            return;
        }
        if (isPanning && panRef.current) {
            const dx = cx - panRef.current.startX;
            const dy = cy - panRef.current.startY;
            const newPan = { x: panRef.current.ox + dx, y: panRef.current.oy + dy };
            panOffsetRef.current = newPan;
            setPanOffset(newPan);
        }
    };

    const handleCanvasMouseUp = () => {
        dragging.current = null;
        setIsPanning(false);
        panRef.current = null;
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        const newZoom = Math.min(Math.max(zoomRef.current * delta, 0.2), 4);
        zoomRef.current = newZoom;
        setZoomState(newZoom);
    };

    const zoomIn = () => {
        const nz = Math.min(zoomRef.current * 1.2, 4);
        zoomRef.current = nz;
        setZoomState(nz);
    };
    const zoomOut = () => {
        const nz = Math.max(zoomRef.current * 0.83, 0.2);
        zoomRef.current = nz;
        setZoomState(nz);
    };
    const resetView = () => {
        zoomRef.current = 1;
        setZoomState(1);
        panOffsetRef.current = { x: 0, y: 0 };
        setPanOffset({ x: 0, y: 0 });
    };
    const fitGraph = () => {
        if (!canvasRef.current || !canvasNodes.current.length) return;
        const canvas = canvasRef.current;
        const cNodes = canvasNodes.current;
        const xs = cNodes.map((n) => n.x);
        const ys = cNodes.map((n) => n.y);
        const minX = Math.min(...xs) - 40;
        const maxX = Math.max(...xs) + 40;
        const minY = Math.min(...ys) - 40;
        const maxY = Math.max(...ys) + 40;
        const scaleX = canvas.width / (maxX - minX);
        const scaleY = canvas.height / (maxY - minY);
        const newZ = Math.min(scaleX, scaleY, 2) * 0.9;
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const graphCx = (minX + maxX) / 2;
        const graphCy = (minY + maxY) / 2;
        const newPan = { x: cx - graphCx * newZ, y: cy - graphCy * newZ };
        zoomRef.current = newZ;
        setZoomState(newZ);
        panOffsetRef.current = newPan;
        setPanOffset(newPan);
    };

    const handleSearch = async () => {
        if (!searchQuery.trim()) return;
        setSearching(true);
        try {
            const res = await api.get(`/knowledge/graph/search/?q=${encodeURIComponent(searchQuery)}`);
            setSearchResults(res.data.results);
        } catch {
            toast.error('Search failed');
        } finally {
            setSearching(false);
        }
    };

    const focusOnNode = (label: string) => {
        const node = canvasNodes.current.find((n) => n.label === label);
        if (!node || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const newZ = Math.max(zoomRef.current, 1.2);
        const newPan = {
            x: canvas.width / 2 - node.x * newZ,
            y: canvas.height / 2 - node.y * newZ,
        };
        zoomRef.current = newZ;
        setZoomState(newZ);
        panOffsetRef.current = newPan;
        setPanOffset(newPan);
        setSelectedNode(node);
    };

    const selectedRelationships = selectedNode
        ? relationships.filter((r) => r.from_label === selectedNode.label || r.to_label === selectedNode.label)
        : [];

    const typeStats = nodes.reduce((acc, n) => {
        acc[n.type] = (acc[n.type] || 0) + 1;
        return acc;
    }, {} as Record<string, number>);

    if (loading) {
        return (
            <div className="kg-loading">
                <div className="kg-loading-spinner">
                    <span className="spinner" style={{ width: 40, height: 40, borderWidth: 3 }} />
                </div>
                <h3>Building Knowledge Graph</h3>
                <p>Mapping concepts and relationships...</p>
            </div>
        );
    }

    return (
        <div className="kg-page">
            {/* ── Header ─────────────────────────────────────────── */}
            <div className="kg-header">
                <div className="kg-header-left">
                    <div className="kg-title-row">
                        <div className="kg-title-icon">🕸️</div>
                        <div>
                            <h1 className="page-title">Knowledge Graph</h1>
                            <p className="page-subtitle">
                                {nodes.length} concepts &middot; {relationships.length} relationships &middot; {new Set(nodes.map((n) => n.type)).size} types
                            </p>
                        </div>
                    </div>
                </div>

                <div className="kg-header-right">
                    <div className="kg-search-wrap">
                        <span className="kg-search-icon">🔍</span>
                        <input
                            className="kg-search-input"
                            placeholder="Search concepts..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                        />
                        {searching && <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />}
                        {searchQuery && !searching && (
                            <button className="kg-search-clear" onClick={() => { setSearchQuery(''); setSearchResults([]); }}>×</button>
                        )}
                    </div>
                </div>
            </div>

            {nodes.length === 0 ? (
                <div className="kg-empty">
                    <div className="kg-empty-icon">🕸️</div>
                    <h3>Your knowledge graph is empty</h3>
                    <p>Go to <strong>Study View</strong> and select text, then click<br />"Extract Concepts &amp; Relations" to start building your graph.</p>
                </div>
            ) : (
                <div className="kg-layout">
                    {/* ── Canvas Area ──────────────────────────────────── */}
                    <div className="kg-canvas-section">
                        {/* Type filter bar */}
                        <div className="kg-filter-bar">
                            <button
                                className={`kg-filter-chip ${filterType === 'all' ? 'active' : ''}`}
                                onClick={() => setFilterType('all')}
                            >
                                All <span className="chip-count">{nodes.length}</span>
                            </button>
                            {TYPE_LIST.filter((t) => typeStats[t]).map((type) => (
                                <button
                                    key={type}
                                    className={`kg-filter-chip ${filterType === type ? 'active' : ''}`}
                                    style={{ '--chip-color': TYPE_COLORS[type] } as React.CSSProperties}
                                    onClick={() => setFilterType(type)}
                                >
                                    <span className="chip-dot" style={{ background: TYPE_COLORS[type] }} />
                                    {type}
                                    <span className="chip-count">{typeStats[type]}</span>
                                </button>
                            ))}
                        </div>

                        {/* Canvas wrapper */}
                        <div className="kg-canvas-wrap">
                            <canvas
                                ref={canvasRef}
                                className={`kg-canvas ${isPanning ? 'panning' : ''}`}
                                width={1100}
                                height={600}
                                onMouseDown={handleCanvasMouseDown}
                                onMouseMove={handleCanvasMouseMove}
                                onMouseUp={handleCanvasMouseUp}
                                onMouseLeave={handleCanvasMouseUp}
                                onWheel={handleWheel}
                            />

                            {/* Zoom controls toolbar */}
                            <div className="kg-toolbar">
                                <button className="kg-tool-btn" onClick={zoomIn} title="Zoom In">
                                    <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                                        <path fillRule="evenodd" d="M9 3a6 6 0 100 12A6 6 0 009 3zM1 9a8 8 0 1114.32 4.906l3.387 3.387a1 1 0 01-1.414 1.414l-3.387-3.387A8 8 0 011 9zm8-3a1 1 0 011 1v2h2a1 1 0 010 2h-2v2a1 1 0 01-2 0v-2H6a1 1 0 010-2h2V7a1 1 0 011-1z" clipRule="evenodd" />
                                    </svg>
                                </button>
                                <div className="kg-zoom-label">{Math.round(zoom * 100)}%</div>
                                <button className="kg-tool-btn" onClick={zoomOut} title="Zoom Out">
                                    <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                                        <path fillRule="evenodd" d="M9 3a6 6 0 100 12A6 6 0 009 3zM1 9a8 8 0 1114.32 4.906l3.387 3.387a1 1 0 01-1.414 1.414l-3.387-3.387A8 8 0 011 9zm4 0a1 1 0 011-1h6a1 1 0 010 2H6a1 1 0 01-1-1z" clipRule="evenodd" />
                                    </svg>
                                </button>
                                <div className="kg-tool-sep" />
                                <button className="kg-tool-btn" onClick={resetView} title="Reset View">
                                    <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                                        <path fillRule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clipRule="evenodd" />
                                    </svg>
                                </button>
                                <button className="kg-tool-btn" onClick={fitGraph} title="Fit Graph">
                                    <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                                        <path fillRule="evenodd" d="M3 4a1 1 0 011-1h4a1 1 0 010 2H5.414l3.293 3.293a1 1 0 01-1.414 1.414L4 6.414V8a1 1 0 01-2 0V4zm9 1a1 1 0 110-2h4a1 1 0 011 1v4a1 1 0 11-2 0V5.414l-3.293 3.293a1 1 0 01-1.414-1.414L13.586 4H12zm-9 7a1 1 0 112 0v1.586l3.293-3.293a1 1 0 011.414 1.414L6.414 15H8a1 1 0 110 2H4a1 1 0 01-1-1v-4zm13-1a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 110-2h1.586l-3.293-3.293a1 1 0 011.414-1.414L15 13.586V12a1 1 0 011-1z" clipRule="evenodd" />
                                    </svg>
                                </button>
                                <div className="kg-tool-sep" />
                                <button
                                    className={`kg-tool-btn ${showMinimap ? 'active-tool' : ''}`}
                                    onClick={() => setShowMinimap(!showMinimap)}
                                    title="Toggle Minimap"
                                >
                                    <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                                        <path d="M9 4.804A7.968 7.968 0 005.5 4c-1.255 0-2.443.29-3.5.804v10A7.969 7.969 0 015.5 14c1.669 0 3.218.51 4.5 1.385A7.962 7.962 0 0114.5 14c1.255 0 2.443.29 3.5.804v-10A7.968 7.968 0 0014.5 4c-1.255 0-2.443.29-3.5.804V12a1 1 0 11-2 0V4.804z" />
                                    </svg>
                                </button>
                            </div>

                            {/* Tip */}
                            <div className="kg-tip">
                                <span>Scroll to zoom · Drag canvas to pan · Click nodes to explore</span>
                            </div>
                        </div>
                    </div>

                    {/* ── Right Panel ──────────────────────────────────── */}
                    <div className="kg-panel">
                        {/* Stats row */}
                        <div className="kg-stats-row">
                            <div className="kg-stat-card">
                                <span className="kg-stat-num" style={{ color: 'var(--accent)' }}>{nodes.length}</span>
                                <span className="kg-stat-label">Concepts</span>
                            </div>
                            <div className="kg-stat-card">
                                <span className="kg-stat-num" style={{ color: 'var(--accent-2)' }}>{relationships.length}</span>
                                <span className="kg-stat-label">Relations</span>
                            </div>
                            <div className="kg-stat-card">
                                <span className="kg-stat-num" style={{ color: 'var(--accent-3)' }}>{new Set(nodes.map((n) => n.type)).size}</span>
                                <span className="kg-stat-label">Types</span>
                            </div>
                        </div>

                        {/* Search results */}
                        {searchResults.length > 0 && (
                            <div className="kg-panel-card">
                                <div className="kg-panel-card-header">
                                    <span>Search Results</span>
                                    <button className="kg-panel-close" onClick={() => setSearchResults([])}>×</button>
                                </div>
                                <div className="kg-search-results-list">
                                    {searchResults.map((n, i) => (
                                        <div key={i} className="kg-search-result-item" onClick={() => focusOnNode(n.label)}>
                                            <div className="kg-result-dot" style={{ background: TYPE_COLORS[n.type] || TYPE_COLORS.default }} />
                                            <div className="kg-result-info">
                                                <strong>{n.label}</strong>
                                                <span className="kg-result-type" style={{ color: TYPE_COLORS[n.type] || '8b91a7' }}>{n.type}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Selected node detail */}
                        {selectedNode ? (
                            <div className="kg-panel-card kg-detail-card">
                                <div className="kg-detail-header">
                                    <div
                                        className="kg-detail-type-badge"
                                        style={{
                                            background: (TYPE_COLORS[selectedNode.type] || '#8b91a7') + '22',
                                            color: TYPE_COLORS[selectedNode.type] || '#8b91a7',
                                        }}
                                    >
                                        {selectedNode.type}
                                    </div>
                                    <button className="kg-panel-close" onClick={() => setSelectedNode(null)}>×</button>
                                </div>

                                <div className="kg-detail-dot-row">
                                    <div className="kg-detail-dot" style={{ background: TYPE_COLORS[selectedNode.type] || '#8b91a7' }} />
                                    <h3 className="kg-detail-label">{selectedNode.label}</h3>
                                </div>

                                <p className="kg-detail-desc">{selectedNode.description || 'No description available.'}</p>

                                {selectedRelationships.length > 0 && (
                                    <div className="kg-connections">
                                        <div className="kg-connections-header">
                                            <span>Connections</span>
                                            <span className="kg-conn-count">{selectedRelationships.length}</span>
                                        </div>
                                        <div className="kg-conn-list">
                                            {selectedRelationships.map((r, i) => {
                                                const isOut = r.from_label === selectedNode.label;
                                                const target = isOut ? r.to_label : r.from_label;
                                                const targetNode = canvasNodes.current.find((n) => n.label === target);
                                                const tColor = TYPE_COLORS[targetNode?.type || 'default'] || TYPE_COLORS.default;
                                                return (
                                                    <div key={i} className="kg-conn-item" onClick={() => focusOnNode(target)}>
                                                        <div className="kg-conn-arrow" style={{ color: isOut ? 'var(--accent)' : 'var(--accent-2)' }}>
                                                            {isOut ? '↗' : '↙'}
                                                        </div>
                                                        <div className="kg-conn-body">
                                                            <span className="kg-conn-rel">{r.rel_type.replace(/_/g, ' ')}</span>
                                                            <span className="kg-conn-target" style={{ color: tColor }}>{target}</span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="kg-panel-hint">
                                <div className="kg-hint-icon">👆</div>
                                <p>Click any node to explore its details and connections</p>
                            </div>
                        )}

                        {/* Legend */}
                        <div className="kg-panel-card">
                            <div className="kg-legend-title">Node Types</div>
                            <div className="kg-legend-grid">
                                {TYPE_LIST.filter((t) => typeStats[t]).map((type) => (
                                    <div key={type} className="kg-legend-item" onClick={() => setFilterType(filterType === type ? 'all' : type)}>
                                        <div className="kg-legend-dot" style={{ background: TYPE_COLORS[type] }} />
                                        <span className="kg-legend-label">{type}</span>
                                        <span className="kg-legend-count">{typeStats[type] || 0}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
