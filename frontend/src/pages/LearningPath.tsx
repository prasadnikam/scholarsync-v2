import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api/client';
import toast from 'react-hot-toast';
import './LearningPath.css';

// Gemini API utilities
const callGemini = async (userQuery: string, systemPrompt: string, useJSON = false) => {
  const apiKey = import.meta.env.REACT_APP_GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('Gemini API key not configured');
    return useJSON ? {} : 'Feature unavailable';
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  const payload = {
    contents: [{ parts: [{ text: userQuery }] }],
    systemInstruction: { parts: [{ text: systemPrompt }] },
    ...(useJSON && { generationConfig: { responseMimeType: "application/json" } })
  };

  let delay = 1000;
  for (let i = 0; i < 5; i++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return useJSON ? JSON.parse(text) : text;
    } catch (e) {
      if (i === 4) throw e;
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
};

const callGeminiTTS = async (textToSay: string, voice = "Kore") => {
  const apiKey = import.meta.env.REACT_APP_GEMINI_API_KEY;
  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  const payload = {
    contents: [{ parts: [{ text: `Say in a helpful, academic tone: ${textToSay}` }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
    }
  };

  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await response.json();
    const base64Audio = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) return null;

    const binaryString = window.atob(base64Audio);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  } catch (e) {
    console.error("TTS failed", e);
    return null;
  }
};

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
    color?: string;
    pos?: { x: number; y: number };
    type?: 'primary' | 'deep-dive' | 'tangent' | 'digression';
    timeSpent?: number;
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

// Journey Canvas Component
function JourneyCanvas({ branches, onSelect, selectedId }: any) {
    const [transform, setTransform] = useState({ x: 0, y: 0, k: 1 });
    const [isDragging, setIsDragging] = useState(false);

    const handleWheel = (e: React.WheelEvent) => {
        e.preventDefault();
        const speed = 0.0015;
        const newK = Math.min(Math.max(transform.k - e.deltaY * speed, 0.3), 3);
        setTransform(prev => ({ ...prev, k: newK }));
    };

    const handleMouseDown = () => setIsDragging(true);
    const handleMouseUp = () => setIsDragging(false);
    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isDragging) return;
        setTransform(prev => ({ ...prev, x: prev.x + e.movementX, y: prev.y + e.movementY }));
    };

    const getPath = (start: any, end: any) => {
        const midX = (start.x + end.x) / 2;
        return `M ${start.x} ${start.y} C ${midX} ${start.y}, ${midX} ${end.y}, ${end.x} ${end.y}`;
    };

    return (
        <div onWheel={handleWheel} onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp} className="journey-canvas">
            <svg className="journey-svg">
                <g style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`, transition: isDragging ? 'none' : 'transform 0.1s ease-out' }}>
                    <defs>
                        <pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse">
                            <path d="M 100 0 L 0 0 0 100" fill="none" stroke="currentColor" strokeWidth="0.5" className="grid-line" />
                        </pattern>
                    </defs>
                    <rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#grid)" />

                    {branches.map((branch: any, idx: number) => {
                        if (idx === 0 || !branch.pos) return null;
                        const parent = branches.find((b: any) => branch.parent_branch === b.id);
                        if (!parent || !parent.pos) return null;

                        return (
                            <path key={`path-${branch.id}`} d={getPath(parent.pos, branch.pos)} fill="none" stroke={branch.color || '#f59e0b'} strokeWidth="3" opacity="0.3" />
                        );
                    })}

                    {branches.map((branch: any) => {
                        if (!branch.pos) return null;
                        const progress = branch.nodes ? (branch.nodes.filter((n: any) => n.status === 'complete').length / Math.max(branch.nodes.length, 1)) * 100 : 0;
                        const isSelected = selectedId === branch.id;

                        return (
                            <g key={branch.id} transform={`translate(${branch.pos.x}, ${branch.pos.y})`} onClick={() => onSelect(branch)} className="branch-node">
                                <circle r="40" className={`canvas-circle ${isSelected ? 'selected' : ''}`} />
                                <circle r="40" fill="none" stroke={branch.color || '#f59e0b'} strokeWidth="3" strokeDasharray={`${progress * 2.51}, 251`} transform="rotate(-90)" />
                                <text textAnchor="middle" dy="-2" className="canvas-label">{branch.name}</text>
                            </g>
                        );
                    })}
                </g>
            </svg>

            <div className="canvas-controls">
                <button onClick={() => setTransform(p => ({ ...p, k: Math.min(p.k + 0.2, 3) }))} className="canvas-btn">+</button>
                <div className="control-divider" />
                <button onClick={() => setTransform(p => ({ ...p, k: Math.max(p.k - 0.2, 0.3) }))} className="canvas-btn">−</button>
                <button onClick={() => setTransform({ x: 0, y: 0, k: 1 })} className="canvas-reset">Reset View</button>
            </div>
        </div>
    );
}

export default function LearningPath() {
    const { pathId } = useParams<{ pathId: string }>();
    const navigate = useNavigate();

    const [paths, setPaths] = useState<LearningPath[]>([]);
    const [selectedPath, setSelectedPath] = useState<LearningPath | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeBranch, setActiveBranch] = useState<Branch | null>(null);
    const [previewBranch, setPreviewBranch] = useState<Branch | null>(null);
    const [pathFilter, setPathFilter] = useState('All');
    const [navPath, setNavPath] = useState<{ branchId: number | null; nodeId: number | null }>({ branchId: null, nodeId: null });

    // Gemini state
    const [isSummarizing, setIsSummarizing] = useState(false);
    const [nodeSummary, setNodeSummary] = useState('');
    const [isQuizzing, setIsQuizzing] = useState(false);
    const [activeQuiz, setActiveQuiz] = useState<any>(null);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const audioRef = useRef(new Audio());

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

            const pathsWithPos = pathsRes.data.map((path: LearningPath) => ({
                ...path,
                branches: path.branches.map((branch: Branch, idx: number) => ({
                    ...branch,
                    type: branch.is_main ? 'primary' : 'deep-dive',
                    color: branch.is_main ? '#f59e0b' : '#8b5cf6',
                    pos: { x: 150 + idx * 300, y: 400 + idx * 150 },
                    timeSpent: Math.floor(Math.random() * 31)
                }))
            }));

            setPaths(pathsWithPos);
            setDocuments(docsRes.data);

            const pathsList = pathsWithPos;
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

    useEffect(() => {
        setNodeSummary('');
        setActiveQuiz(null);
    }, [navPath.nodeId]);

    const handleSpeak = async (text: string) => {
        if (!text) return;
        if (isSpeaking) {
            audioRef.current.pause();
            setIsSpeaking(false);
            return;
        }
        setIsSpeaking(true);
        try {
            const audioUrl = await callGeminiTTS(text);
            if (audioUrl) {
                audioRef.current.src = audioUrl;
                audioRef.current.play();
                audioRef.current.onended = () => setIsSpeaking(false);
            } else {
                setIsSpeaking(false);
                toast.error('TTS not available');
            }
        } catch {
            setIsSpeaking(false);
        }
    };

    const handleSummarize = async (topic: string, overview: string) => {
        if (!overview) return;
        setIsSummarizing(true);
        try {
            const summary = await callGemini(
                `Topic: ${topic}\nContent: ${overview}`,
                "You are an expert tutor. Distill the provided content into exactly one punchy, high-impact paragraph of no more than 60 words."
            );
            setNodeSummary(summary);
        } catch {
            toast.error('Summarization failed');
        }
        setIsSummarizing(false);
    };

    const handleQuiz = async (topic: string, overview: string) => {
        if (!overview) return;
        setIsQuizzing(true);
        try {
            const quiz = await callGemini(
                `Topic: ${topic}\nContent: ${overview}`,
                "Create a challenging multiple-choice question about this topic. Return JSON with 'question', 'options' (array of 4), and 'correctIndex' (number).",
                true
            );
            setActiveQuiz(quiz);
        } catch {
            toast.error('Quiz generation failed');
        }
        setIsQuizzing(false);
    };

    const handleAutoGenerate = async () => {
        if (!selectedDocId) return;
        setGenerating(true);
        try {
            await api.post('/learningpath/auto-generate/', { document_id: selectedDocId });
            toast.success('Auto-generation started!');
            setTimeout(() => fetchData(), 2000);
        } catch {
            toast.error('Failed to start auto-generation');
        } finally {
            setGenerating(false);
        }
    };

    const activeNode = activeBranch?.nodes.find(n => n.id === navPath.nodeId);

    if (loading) {
        return (
            <div className="lp-loading">
                <span className="spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
                <p>Loading learning paths...</p>
            </div>
        );
    }

    if (paths.length === 0) {
        return (
            <div className="lp-empty">
                <div className="empty-icon">🌿</div>
                <h3>No learning paths yet</h3>
                <p>Select a document to automatically generate a learning path.</p>
                <div style={{ marginTop: 24, padding: 24, background: 'var(--bg-surface)', borderRadius: 12, border: '1px solid var(--border)', maxWidth: 400, width: '100%' }}>
                    <h4 style={{ marginBottom: 16, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Auto-Generate Path</h4>
                    <select className="input" style={{ width: '100%', marginBottom: 16 }} value={selectedDocId} onChange={(e) => setSelectedDocId(Number(e.target.value))}>
                        <option value="">-- Select a Document --</option>
                        {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
                    </select>
                    <button className="btn btn-primary" style={{ width: '100%' }} disabled={!selectedDocId || generating} onClick={handleAutoGenerate}>
                        {generating ? <span className="spinner" /> : '✨ Auto-Generate'}
                    </button>
                </div>
                <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => navigate('/library')}>Go to Library</button>
            </div>
        );
    }

    return (
        <div className="lp-container">
            {!navPath.branchId ? (
                <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingBottom: 16, borderBottom: '1px solid var(--border)' }}>
                        <h1 style={{ fontSize: '1rem', fontWeight: 600 }}>Learning</h1>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <div style={{ background: 'var(--bg-card)', padding: '8px 12px', borderRadius: 8, fontSize: '0.75rem' }}>
                                <span style={{ opacity: 0.6 }}>EFFICIENCY</span>
                                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--accent)' }}>84%</div>
                            </div>
                            <div style={{ background: 'var(--bg-card)', padding: '8px 12px', borderRadius: 8, fontSize: '0.75rem' }}>
                                <span style={{ opacity: 0.6 }}>TIME</span>
                                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>85m</div>
                            </div>
                        </div>
                    </div>

                    <JourneyCanvas branches={selectedPath?.branches || []} activeFilters={pathFilter} onSelect={setPreviewBranch} selectedId={previewBranch?.id} />

                    <div style={{ position: 'absolute', top: 24, left: '50%', transform: 'translateX(-50%)', display: 'flex', background: 'white', padding: '4px', borderRadius: 20, border: '1px solid var(--border)', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', zIndex: 30 }}>
                        {['All', 'primary', 'tangent', 'digression'].map(f => (
                            <button key={f} onClick={() => setPathFilter(f)} style={{ padding: '6px 16px', borderRadius: 16, fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', border: 'none', cursor: 'pointer', background: pathFilter === f ? 'var(--accent)' : 'transparent', color: pathFilter === f ? 'white' : 'var(--text-secondary)', transition: 'all 0.2s' }}>
                                {f === 'primary' ? 'Main' : f}
                            </button>
                        ))}
                    </div>

                    {previewBranch && (
                        <div style={{ position: 'absolute', bottom: 32, right: 32, width: 280, background: 'white', border: '1px solid var(--border)', borderRadius: 24, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', padding: 24, zIndex: 50, animation: 'slideInUp 0.3s ease-out' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: previewBranch.color }} />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', opacity: 0.5 }}>{previewBranch.type}</span>
                                </div>
                                <button onClick={() => setPreviewBranch(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', opacity: 0.4 }}>✕</button>
                            </div>
                            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 8 }}>{previewBranch.name}</h3>
                            <p style={{ fontSize: '0.875rem', opacity: 0.6, lineHeight: 1.6, marginBottom: 16 }}>{previewBranch.description}</p>
                            <button onClick={() => { setNavPath({ branchId: previewBranch.id, nodeId: null }); setActiveBranch(previewBranch); }} style={{ width: '100%', padding: 12, background: '#1f2937', color: 'white', borderRadius: 16, fontWeight: 600, border: 'none', cursor: 'pointer', transition: 'all 0.2s' }}>
                                Explore Branch →
                            </button>
                        </div>
                    )}
                </>
            ) : (
                <div style={{ overflow: 'auto', padding: '2rem' }}>
                    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
                        <button onClick={() => setNavPath({ branchId: null, nodeId: null })} style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 32, display: 'flex', alignItems: 'center', gap: 8 }}>
                            ← Back to Map
                        </button>

                        {!navPath.nodeId ? (
                            <>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 32 }}>
                                    <h2 style={{ fontSize: '3rem', fontWeight: 700 }}>{activeBranch?.name}</h2>
                                    <div style={{ textAlign: 'right', opacity: 0.4, fontSize: '0.875rem' }}>{activeBranch?.nodes.length} Modules • {activeBranch?.timeSpent}m</div>
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                    {activeBranch?.nodes.map((node, i) => (
                                        <div key={node.id} onClick={() => setNavPath({ branchId: navPath.branchId, nodeId: node.id })} style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', padding: '1.5rem', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 20, cursor: 'pointer', transition: 'all 0.2s' }}>
                                            <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'white', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '0.875rem' }}>{i + 1}</div>
                                            <div style={{ flex: 1 }}>
                                                <h4 style={{ fontSize: '1.25rem', fontWeight: 700 }}>{node.title}</h4>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 600, opacity: 0.4, textTransform: 'uppercase' }}>{node.description}</span>
                                            </div>
                                            <span style={{ color: 'var(--text-muted)' }}>→</span>
                                        </div>
                                    ))}
                                </div>
                            </>
                        ) : activeNode ? (
                            <div style={{ animation: 'slideInRight 0.5s ease-out' }}>
                                <button onClick={() => setNavPath({ ...navPath, nodeId: null })} style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
                                    ← Back to {activeBranch?.name}
                                </button>

                                <header style={{ marginBottom: 48, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.15em', display: 'block', marginBottom: 8 }}>Interactive Deep Dive</span>
                                        <h1 style={{ fontSize: '3.5rem', fontWeight: 700, lineHeight: 1.2 }}>{activeNode.title}</h1>
                                    </div>
                                    <button onClick={() => handleSpeak(activeNode.description)} style={{ marginTop: 24, padding: '1rem', borderRadius: 16, border: '1px solid var(--border)', background: 'white', cursor: 'pointer', transition: 'all 0.2s', color: 'var(--text-primary)' }}>
                                        {isSpeaking ? '🔇 Stop' : '🔊 Listen ✨'}
                                    </button>
                                </header>

                                <section style={{ display: 'flex', flexDirection: 'column', gap: 48 }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
                                            <h4 style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', opacity: 0.4, flex: 1, paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>Overview</h4>
                                            <button onClick={() => handleSummarize(activeNode.title, activeNode.description)} style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', padding: '6px 12px', borderRadius: 8, background: 'var(--bg-card)', border: 'none', cursor: 'pointer', color: 'var(--accent)' }}>
                                                {isSummarizing ? 'Summarizing...' : 'Summarize ✨'}
                                            </button>
                                        </div>
                                        <p style={{ fontSize: '1.125rem', lineHeight: 1.8, opacity: 0.8, fontFamily: 'Georgia, serif' }}>{activeNode.description}</p>
                                        {nodeSummary && (
                                            <div style={{ marginTop: 24, padding: 24, background: 'rgba(245, 158, 11, 0.05)', border: '1px solid rgba(245, 158, 11, 0.1)', borderRadius: 16, animation: 'fadeIn 0.3s ease-out' }}>
                                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>AI Summary ✨</span>
                                                <p style={{ fontSize: '0.875rem', fontStyle: 'italic', opacity: 0.8, lineHeight: 1.6 }}>{nodeSummary}</p>
                                            </div>
                                        )}
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 48 }}>
                                        <div>
                                            <h4 style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', opacity: 0.4, marginBottom: 16 }}>Key Topics</h4>
                                            <ul style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                                {activeNode.tags_list?.map(t => (
                                                    <li key={t} style={{ fontSize: '0.875rem', opacity: 0.6, display: 'flex', gap: 8 }}>
                                                        <span style={{ color: 'var(--accent)' }}>✦</span>
                                                        {t}
                                                    </li>
                                                )) }
                                            </ul>
                                        </div>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
                                                <h4 style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', opacity: 0.4, flex: 1 }}>Smart Study</h4>
                                                <button onClick={() => handleQuiz(activeNode.title, activeNode.description)} style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', padding: '6px 12px', borderRadius: 8, background: 'rgba(245, 158, 11, 0.1)', border: 'none', cursor: 'pointer', color: 'var(--accent)' }}>
                                                    {isQuizzing ? 'Creating...' : 'Quiz Me ✨'}
                                                </button>
                                            </div>
                                            {activeQuiz ? (
                                                <div style={{ padding: 24, background: 'var(--bg-card)', borderRadius: 16, border: '1px solid var(--border)', animation: 'fadeIn 0.3s ease-out' }}>
                                                    <p style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: 16 }}>{activeQuiz.question}</p>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                        {activeQuiz.options?.map((opt: string, idx: number) => (
                                                            <button key={idx} style={{ width: '100%', textAlign: 'left', padding: 8, fontSize: '0.875rem', borderRadius: 8, border: '1px solid var(--border)', background: 'white', cursor: 'pointer', transition: 'all 0.2s' }}>
                                                                {opt}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : (
                                                <p style={{ fontSize: '0.875rem', opacity: 0.6, lineHeight: 1.6, fontStyle: 'italic' }}>Select Quiz Me to test your understanding.</p>
                                            )}
                                        </div>
                                    </div>
                                </section>

                                <div style={{ marginTop: 64, paddingTop: 48, borderTop: '1px solid var(--border)' }}>
                                    <div style={{ background: 'var(--bg-card)', padding: 32, borderRadius: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', opacity: 0.4, marginBottom: 16 }}>Adaptive Learning Agent</div>
                                        <h3 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: 16 }}>Ready to move forward?</h3>
                                        <p style={{ maxWidth: '28rem', opacity: 0.6, fontSize: '0.875rem', marginBottom: 32, lineHeight: 1.6, fontStyle: 'italic' }}>
                                            The AI agent is analyzing your session to recommend the most impactful next step.
                                        </p>
                                        <button style={{ padding: '1rem 2.5rem', borderRadius: 16, fontWeight: 600, fontSize: '1.125rem', background: 'var(--accent)', color: 'white', border: 'none', cursor: 'pointer', transition: 'all 0.2s', boxShadow: '0 0 16px rgba(245, 158, 11, 0.2)' }}>
                                            Expand Path ✨
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </div>
                </div>
            )}

            <style>{`
                @keyframes slideInUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
                @keyframes slideInRight { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }
                @keyframes fadeIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
            `}</style>
        </div>
    );
}
