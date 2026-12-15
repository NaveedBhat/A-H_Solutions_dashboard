export function LoadingIndicator({ label, className = '' }: { label: string; className?: string }) {
  return <div className={`loading-indicator ${className}`} role="status">
    <span className="loading-ring" aria-hidden="true"/>
    <span className="loading-label">{label}</span>
  </div>;
}

export function PortalLoading({ label }: { label: string }) {
  return <main className="portal-loading">
    <img className="portal-loading-logo" src="/brand/logo-mark.webp" alt="" width="446" height="200"/>
    <LoadingIndicator label={label}/>
  </main>;
}
