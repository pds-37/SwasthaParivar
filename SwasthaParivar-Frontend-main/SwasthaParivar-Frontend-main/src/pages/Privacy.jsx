import React from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { Helmet } from "react-helmet-async";
import Navigation from "../components/Navigation";
import "./Legal.css";

const Privacy = () => {
  return (
    <div className="legal-page">
      <Helmet>
        <title>Privacy Policy | SwasthaParivar</title>
        <meta name="description" content="Read how SwasthaParivar collects, uses, and protects family health data and what controls are available to users." />
        <link rel="canonical" href="https://swasthaparivar.priyanshut.dev/privacy" />
      </Helmet>
      <Navigation variant="public" />

      <main className="legal-main">
        <header className="legal-hero">
          <span className="legal-kicker">
            <ShieldCheck size={16} />
            Privacy Policy
          </span>
          <h1 className="text-h1">How SwasthaParivar collects, uses, and protects family health data.</h1>
          <p className="text-body-lg">
            This privacy policy explains what information we collect, how it is used inside the
            SwasthaParivar family care platform, and the controls available to users.
          </p>
        </header>

        <article className="legal-card card">
          <div className="legal-meta">
            <span>Effective date: March 23, 2026</span>
            <span>Applies to: Website, dashboard, reminders, reports, and AI features</span>
          </div>

          <section className="legal-section">
            <h2 className="text-h4">Information we collect</h2>
            <p>
              We may collect account information such as name, email address, and profile details,
              along with family member information, reminders, uploaded reports, health snapshots,
              and AI chat inputs that you choose to provide.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">How we use your information</h2>
            <p>
              SwasthaParivar uses submitted data to provide family health organization features
              such as reminders, report summaries, household dashboards, and personalized care
              guidance. Data may also be used to improve reliability, security, and user support.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">Health Connect and Apple Health</h2>
            <p>
              If you choose to connect a mobile health app, SwasthaParivar requests read-only access
              to steps, heart rate, sleep, and weight. You approve these data types in Android Health
              Connect or Apple Health, and choose the family member whose record receives the import.
              The mobile app imports up to 30 days of available data when you connect or sync; it may
              refresh when you open Health records. Availability and timing depend on the source app
              and your phone. SwasthaParivar does not write data back to these health services.
            </p>
            <p>
              Imported readings are stored with the member&apos;s health records and may be included
              when you use related dashboard, report, or AI features. Disconnecting stops future
              imports but does not remove readings already saved to SwasthaParivar. You can manage
              phone permissions in system settings or request account deletion in the app.
            </p>
            <p>
              SwasthaParivar uses information received from Health Connect in line with the Health
              Connect Permissions policy, including its Limited Use requirements. Connected health
              data is not used for advertising.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">AI and uploaded health reports</h2>
            <p>
              Local text extraction runs on the app server. If you allow external AI in Settings,
              prompts, relevant family health history, attachments and recorded audio for transcription
              may be sent to Gemini. You can withdraw permission for future requests. Your browser’s
              own voice recognition may use its own speech service.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">Data sharing and disclosure</h2>
            <p>
              We do not sell personal data. Information may be shared with infrastructure and
              platform providers only as necessary to operate features such as authentication,
              secure hosting, push notifications, storage, and error monitoring.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">Security and retention</h2>
            <p>
              We use authentication controls, transport encryption, role-based access, and logging
              to protect household data. Information is retained only as long as needed to operate
              the service, comply with law, or support account recovery and audit needs.
            </p>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">Your choices</h2>
            <ul>
              <li>You can update profile and member information inside the app.</li>
              <li>You can export certain account data where supported.</li>
              <li>You can request account deletion through the account settings area.</li>
            </ul>
          </section>

          <section className="legal-section">
            <h2 className="text-h4">Contact</h2>
            <p>
              If you have privacy questions, please contact the SwasthaParivar team using the email
              address below.
            </p>
            <a className="legal-contact" href="mailto:swasthaparivar@gmail.com">
              <Mail size={16} />
              swasthaparivar@gmail.com
            </a>
          </section>
        </article>
      </main>
    </div>
  );
};

export default Privacy;
