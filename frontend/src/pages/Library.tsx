import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import toast from 'react-hot-toast';
import './Library.css';

interface Document {
    id: number;
    title: string;
    status: 'pending' | 'processing' | 'ready' | 'error';
    total_chunks: number;
    error_message: string;
    created_at: string;
}

export default function Library() {
    const [documents, setDocuments] = useState<Document[]>([]);
    const [uploading, setUploading] = useState(false);
    const [loading, setLoading] = useState(true);
    const fileRef = useRef<HTMLInputElement>(null);
    const navigate = useNavigate();
    const pollingRefs = useRef<Record<number, number>>({});

    const fetchDocuments = async () => {
        try {
            const res = await api.get('/documents/');
            setDocuments(res.data);
        } catch {
            toast.error('Failed to load documents');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchDocuments();
        return () => {
            // Clear all polling intervals on unmount
            Object.values(pollingRefs.current).forEach(clearInterval);
        };
    }, []);

    // Poll for processing documents
    useEffect(() => {
        documents.forEach((doc) => {
            if (doc.status === 'processing' || doc.status === 'pending') {
                if (!pollingRefs.current[doc.id]) {
                    pollingRefs.current[doc.id] = setInterval(async () => {
                        try {
                            const res = await api.get(`/documents/${doc.id}/`);
                            const updated = res.data as Document;
                            if (updated.status === 'ready' || updated.status === 'error') {
                                clearInterval(pollingRefs.current[doc.id]);
                                delete pollingRefs.current[doc.id];
                                setDocuments((prev) => prev.map((d) => d.id === doc.id ? updated : d));
                                if (updated.status === 'ready') {
                                    toast.success(`"${updated.title}" is ready!`);
                                }
                            }
                        } catch { }
                    }, 3000);
                }
            }
        });
    }, [documents]);

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.name.endsWith('.pdf')) {
            toast.error('Only PDF files are supported');
            return;
        }

        const formData = new FormData();
        formData.append('file', file);
        formData.append('title', file.name.replace('.pdf', ''));

        setUploading(true);
        try {
            const res = await api.post('/documents/', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setDocuments((prev) => [res.data, ...prev]);
            toast.success('Upload started — processing...');
        } catch {
            toast.error('Upload failed');
        } finally {
            setUploading(false);
            if (fileRef.current) fileRef.current.value = '';
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm('Delete this document?')) return;
        try {
            await api.delete(`/documents/${id}/`);
            setDocuments((prev) => prev.filter((d) => d.id !== id));
            toast.success('Document deleted');
        } catch {
            toast.error('Delete failed');
        }
    };

    const statusBadge = (status: string) => {
        switch (status) {
            case 'ready': return <span className="badge badge-green">Ready</span>;
            case 'processing': return <span className="badge badge-yellow">Processing...</span>;
            case 'pending': return <span className="badge badge-yellow">Pending</span>;
            case 'error': return <span className="badge badge-red">Error</span>;
            default: return null;
        }
    };

    return (
        <div className="library-page">
            <div className="page-header">
                <div>
                    <h1 className="page-title">Library</h1>
                    <p className="page-subtitle">Upload PDFs and start studying</p>
                </div>
                <button
                    id="upload-btn"
                    className="btn btn-primary"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                >
                    {uploading ? <span className="spinner" /> : '＋'} Upload PDF
                </button>
                <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf"
                    style={{ display: 'none' }}
                    onChange={handleUpload}
                />
            </div>

            {loading ? (
                <div className="library-loading">
                    <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
                    <p>Loading documents...</p>
                </div>
            ) : documents.length === 0 ? (
                <div className="library-empty">
                    <div className="empty-icon">📄</div>
                    <h3>No documents yet</h3>
                    <p>Upload a PDF to get started</p>
                    <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
                        Upload your first PDF
                    </button>
                </div>
            ) : (
                <div className="doc-grid">
                    {documents.map((doc) => (
                        <div key={doc.id} className="doc-card card">
                            <div className="doc-card-top">
                                <div className="doc-icon">📄</div>
                                {statusBadge(doc.status)}
                            </div>
                            <h3 className="doc-title" title={doc.title}>{doc.title}</h3>
                            {doc.status === 'ready' && (
                                <p className="doc-meta">{doc.total_chunks} chunks indexed</p>
                            )}
                            {doc.status === 'error' && (
                                <p className="doc-error">{doc.error_message}</p>
                            )}
                            <div className="doc-actions">
                                <button
                                    id={`study-btn-${doc.id}`}
                                    className="btn btn-secondary"
                                    disabled={doc.status !== 'ready'}
                                    onClick={() => navigate(`/study/${doc.id}`)}
                                >
                                    Study
                                </button>
                                <button
                                    id={`delete-btn-${doc.id}`}
                                    className="btn btn-danger"
                                    onClick={() => handleDelete(doc.id)}
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
