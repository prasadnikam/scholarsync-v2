import { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import './Layout.css';

export default function Layout() {
    const logout = useAuthStore((s) => s.logout);
    const user = useAuthStore((s) => s.user);
    const navigate = useNavigate();

    const [theme, setTheme] = useState<'dark' | 'light'>(() => {
        return (localStorage.getItem('ss-theme') as 'dark' | 'light') || 'dark';
    });

    useEffect(() => {
        document.body.classList.toggle('light', theme === 'light');
        localStorage.setItem('ss-theme', theme);
    }, [theme]);

    const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    return (
        <div className="app-shell">
            <aside className="sidebar">
                <div className="sidebar-logo">
                    <span className="logo-icon">⬡</span>
                    <span className="logo-text">ScholarSync</span>
                </div>

                <nav className="sidebar-nav">
                    <NavLink to="/library" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <span className="nav-icon">📚</span>
                        <span>Library</span>
                    </NavLink>
                    <NavLink to="/paths" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <span className="nav-icon">🌿</span>
                        <span>Learning Path</span>
                    </NavLink>
                    <NavLink to="/graph" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <span className="nav-icon">🕸️</span>
                        <span>Knowledge Graph</span>
                    </NavLink>
                </nav>

                <div className="sidebar-footer">
                    <div className="user-pill">
                        <span className="user-avatar">{user?.username?.[0]?.toUpperCase()}</span>
                        <span className="user-name">{user?.username}</span>
                    </div>
                    <div className="sidebar-actions">
                        <button
                            className="theme-toggle"
                            onClick={toggleTheme}
                            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                        >
                            {theme === 'dark' ? '☀️' : '🌙'}
                        </button>
                        <button className="logout-btn" onClick={handleLogout} title="Logout">↩</button>
                    </div>
                </div>
            </aside>

            <main className="main-content">
                <Outlet />
            </main>
        </div>
    );
}
