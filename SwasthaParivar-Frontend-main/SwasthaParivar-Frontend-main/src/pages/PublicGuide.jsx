import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import Navigation from "../components/Navigation";
import { PUBLIC_GUIDES } from "../data/publicGuides";
import { Button } from "../components/ui";
import "./Landing.css";

export default function PublicGuide() {
  const { pathname } = useLocation();
  const guide = PUBLIC_GUIDES.find((item) => item.path === pathname.replace(/\/$/, ""));

  if (!guide) return null;

  return (
    <div className="landing-page">
      <Helmet>
        <title>{guide.title}</title>
        <meta name="description" content={guide.description} />
        <link rel="canonical" href={`https://swasthaparivar.priyanshut.dev${guide.path}`} />
      </Helmet>
      <Navigation variant="public" />
      <main className="landing-main">
        <section className="landing-howto">
          <div className="landing-section-head landing-howto__head">
            <span className="eyebrow">Family care guide</span>
            <h1 className="text-h1">{guide.heading}</h1>
            <p className="text-body-lg">{guide.introduction}</p>
          </div>
          <div className="landing-howto__grid">
            {guide.sections.map((section) => (
              <article className="landing-howto__card card" key={section.heading}>
                <h2 className="text-h4">{section.heading}</h2>
                <p className="text-body-sm">{section.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="landing-cta">
          <div>
            <h2 className="text-h2">Bring your family's care into one place</h2>
            <p className="text-body-md">Create an account to organize records and reminders. Use a clinician for diagnosis and treatment decisions.</p>
          </div>
          <Button as={Link} to="/auth?mode=signup" size="lg">Create a free account</Button>
        </section>
        <p className="text-body-md">
          <Link to={guide.relatedPath}>{guide.relatedLabel}</Link>
          {" · "}<Link to="/">Back to SwasthaParivar</Link>
        </p>
      </main>
    </div>
  );
}
