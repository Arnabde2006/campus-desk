import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="card">
      <div className="card-header">
        <h1 className="card-title">Page not found</h1>
        <span className="status-badge status-error">
          <span className="status-dot" aria-hidden="true" />
          404
        </span>
      </div>
      <div className="card-body">
        <p>The page you requested does not exist.</p>
      </div>
      <div className="card-footer">
        <Link to="/" className="btn">
          Back to home
        </Link>
      </div>
    </section>
  );
}
