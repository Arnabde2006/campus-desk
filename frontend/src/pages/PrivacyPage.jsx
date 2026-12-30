import usePageTitle from '../lib/usePageTitle.js';

export default function PrivacyPage() {
  usePageTitle('Privacy');
  return (
    <div className="stack">
      <section>
        <h1 className="page-title">Privacy</h1>
        <p className="page-lead">
          A plain summary of how Campus Desk handles your account and student
          information.
        </p>
      </section>

      <article className="card">
        <div className="card-body">
          <section className="policy-section">
            <h2>Sign-in and authentication</h2>
            <p>
              You can sign in with Google or with an email address and password
              using Supabase Auth. Passwords are sent directly to and handled by
              Supabase Auth and are never sent to, logged by, or stored on the
              Campus Desk backend. For Google sign-in, Supabase stores the
              account details Google shares with the app (such as your email
              address, account ID, and basic profile name) to keep you signed in
              across visits.
            </p>
          </section>

          <section className="policy-section">
            <h2>What we collect</h2>
            <ul>
              <li>Name</li>
              <li>Email address</li>
              <li>Roll number</li>
              <li>Department</li>
              <li>Year of study</li>
              <li>Phone number</li>
              <li>Submitted files and captions when you submit to an event</li>
            </ul>
          </section>

          <section className="policy-section">
            <h2>Why we collect it</h2>
            <p>
              We use this information to identify students accurately, manage
              workshop seat bookings and attendance, handle event applications,
              submissions, and judging, and share essential updates about
              workshops or events you participate in.
            </p>
          </section>

          <section className="policy-section">
            <h2>Who can see it</h2>
            <p>
              You can view and edit your own student profile. Authorized Campus
              Desk admins and coordinators can access participant details to run
              workshops and events. Event judges can view submitted files and
              record scores for assigned events. Data is stored on Supabase
              infrastructure and is never sold or shared with advertisers.
            </p>
          </section>

          <section className="policy-section">
            <h2>Password resets and deletion requests</h2>
            <p>
              To reset a forgotten email-account password or request deletion of
              your Campus Desk profile and associated data, email{' '}
              <a className="footer-link mono" href="mailto:arnabde085@gmail.com">
                arnabde085@gmail.com
              </a>{' '}
              from your registered email address.
            </p>
          </section>
        </div>
      </article>
    </div>
  );
}
