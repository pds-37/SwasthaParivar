import React from "react";
import { CheckCircle2, Crown, HeartHandshake, Sparkles } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";

import { Button } from "../components/ui";

const plans = [
  {
    name: "Free",
    price: "Rs 0",
    subtitle: "Launch access with core care tools unlocked",
    features: [
      "Unlimited family profiles during launch",
      "Full health history during launch",
      "Local health chat and document text extraction",
      "Optional AI processing with permission",
    ],
  },
  {
    name: "Pro",
    price: "30 days by referral",
    subtitle: "Apply a friend’s referral code in Settings.",
    features: [
      "Both accounts receive 30 days of Pro",
      "All core tools remain available on Free",
      "No payment or automatic renewal",
    ],
    featured: true,
  },
  {
    name: "Family sharing",
    price: "Included",
    subtitle: "Invite someone to a shared household.",
    features: ["Family profiles", "Shared care reminders", "Household reports"],
    path: "/family",
  },
];

const Pricing = () => (
  <div className="app-shell" style={{ maxWidth: "72rem", margin: "0 auto", paddingBlock: "2rem" }}>
    <Helmet>
      <title>Pricing | SwasthaParivar</title>
      <meta name="description" content="Core SwasthaParivar family health tools are free during launch. Family sharing is included, and referrals can unlock 30 days of Pro without payment." />
      <link rel="canonical" href="https://swasthaparivar.priyanshut.dev/pricing" />
    </Helmet>
    <section
      className="card"
      style={{
        display: "grid",
        gap: "1rem",
        padding: "1.5rem",
        marginBottom: "1.5rem",
        background:
          "radial-gradient(circle at top left, color-mix(in srgb, var(--color-primary-soft) 82%, transparent), transparent 56%), var(--color-surface)",
      }}
    >
      <span className="eyebrow">
        <Sparkles size={16} />
        Pricing
      </span>
      <h1 className="text-h1">Free access and family sharing</h1>
      <p className="text-body-lg">
        Core features are available for free. Family invitations and referral codes serve different purposes.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
        <Button as={Link} to="/dashboard" leftIcon={<HeartHandshake size={16} />}>
          Open dashboard
        </Button>
        <Button as={Link} to="/settings" variant="secondary">
          Manage account
        </Button>
      </div>
    </section>

    <section
      style={{
        display: "grid",
        gap: "1rem",
        gridTemplateColumns: "repeat(auto-fit, minmax(16rem, 1fr))",
      }}
    >
      {plans.map((plan) => (
        <article
          key={plan.name}
          className="card"
          style={{
            display: "grid",
            gap: "1rem",
            padding: "1.5rem",
            border: plan.featured
              ? "1px solid color-mix(in srgb, var(--color-primary) 32%, var(--color-border))"
              : undefined,
            boxShadow: plan.featured ? "var(--shadow-md)" : undefined,
          }}
        >
          <div style={{ display: "grid", gap: "0.5rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              {plan.featured ? <Crown size={18} /> : <Sparkles size={18} />}
              <strong>{plan.name}</strong>
            </div>
            <span className="text-h3">{plan.price}</span>
            <p className="muted-copy">{plan.subtitle}</p>
          </div>

          <div style={{ display: "grid", gap: "0.75rem" }}>
            {plan.features.map((feature) => (
              <div key={feature} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <CheckCircle2 size={16} style={{ color: "var(--color-success)", flexShrink: 0 }} />
                <span>{feature}</span>
              </div>
            ))}
          </div>

          <Button
            as={Link}
            to={plan.path || "/settings"}
            variant={plan.featured ? "primary" : "secondary"}
          >
            {plan.path ? "Manage family" : plan.featured ? "Apply a referral" : "Review in settings"}
          </Button>
        </article>
      ))}
    </section>
  </div>
);

export default Pricing;
