import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import VersionBanner from './components/VersionBanner.jsx'
import { isNativeApp } from './version.js'

// The iOS app draws under the status bar, so its layout keeps more room at the top.
if (isNativeApp()) document.documentElement.classList.add('native-app')
import { clearCacheKeepHistory } from './leaderboard.js'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('App Error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '2rem', color: '#fff', background: '#0f172a', minHeight: '100vh', textAlign: 'center', fontFamily: 'sans-serif', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <h1 style={{ color: '#ef4444', marginBottom: '1rem', fontSize: '1.8rem' }}>Something went wrong</h1>
          <p style={{ color: '#94a3b8', marginBottom: '1.5rem', maxWidth: '400px' }}>
            {String(this.state.error?.message || this.state.error)}
          </p>
          <button
            style={{ padding: '0.75rem 1.5rem', background: '#f59e0b', color: '#000', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '1rem' }}
            onClick={() => { clearCacheKeepHistory(); window.location.reload(); }}
          >
            🔄 Reset App & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <VersionBanner />
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
