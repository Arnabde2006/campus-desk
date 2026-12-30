import { Link } from 'react-router-dom';
import usePageTitle from '../lib/usePageTitle.js';

export default function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <section className="card">
      <div className="card-header">
        <h1 className="card-title">Page not found</h1>
        <span className="status-badge status-error">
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
