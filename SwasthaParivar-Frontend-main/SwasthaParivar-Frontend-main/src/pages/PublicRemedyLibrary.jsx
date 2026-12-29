import React, { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { 
  Leaf, 
  Sparkles, 
  ChevronRight, 
  ShieldCheck,
  Search,
  Users,
  Clock,
  Heart
} from "lucide-react";
import { motion as Motion } from "framer-motion";

import REMEDIES_DATA from "../data/remedies.js";
import "./PublicRemedyLibrary.css";

const SECTORS = [
  { id: "cold_flu", label: "Cold & cough", icon: "🍵", tag: "Cold" },
  { id: "digestion", label: "Digestion", icon: "🥗", tag: "Digestion" },
  { id: "headache", label: "Pain", icon: "💆", tag: "Pain" },
  { id: "skin", label: "Skin & hair", icon: "🌿", tag: "Skin" },
  { id: "sleep", label: "Sleep", icon: "🌙", tag: "Sleep" },
  { id: "stress", label: "Relaxation", icon: "🧘", tag: "Relaxation" },
  { id: "immunity", label: "Immunity", icon: "🍃", tag: "Immunity" },
];

export default function PublicRemedyLibrary() {
  const { sectorId } = useParams();
  const sector = SECTORS.find(item => item.id === sectorId);
  const featuredRemedies = useMemo(() => REMEDIES_DATA.filter(recipe =>
    !sector || recipe.tags.includes(sector.tag)), [sector]);
  const topic = sector?.label.replace("&", "and");
  const pageTitle = topic ? `${topic} Preparations | SwasthaParivar` : "Family Remedy Library | SwasthaParivar";
  const pageDescription = topic
    ? `Browse traditional ${topic.toLowerCase()} preparations with ingredients and preparation steps. Check suitability with a clinician.`
    : "Browse eight traditional preparations with ingredient lists and preparation steps. Check suitability with a clinician before use.";

  return (
    <div className="public-library">
      <Helmet>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDescription} />
        <link rel="canonical" href={`https://swasthaparivar.priyanshut.dev/remedy-library${sector ? `/${sector.id}` : ""}`} />
      </Helmet>

      <section className="library-hero">
        <div className="lib-container">
          <Motion.div 
            className="hero-badge"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <Leaf size={16} />
            <span>Traditional Wisdom, Modern Care</span>
          </Motion.div>
          
          <Motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            The Family Remedy <span className="text-gradient">Library</span>
          </Motion.h1>
          
          <Motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            Browse traditional preparations by topic. Check the ingredients and discuss suitability with a clinician.
          </Motion.p>

          <Motion.div 
            className="hero-trust"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
          >
            <div className="trust-item">
              <ShieldCheck size={18} />
              <span>Ingredient lists</span>
            </div>
            <div className="trust-item">
              <Users size={18} />
              <span>Household profiles</span>
            </div>
            <div className="trust-item">
              <Sparkles size={18} />
              <span>Step-by-step recipes</span>
            </div>
          </Motion.div>
        </div>
      </section>

      <section className="categories-section">
        <div className="lib-container">
          <div className="lib-section-header">
            <h2>Browse by Category</h2>
            <p>Select a health sector to explore targeted natural solutions.</p>
          </div>

          <div className="categories-grid">
            {SECTORS.map((sector, index) => (
              <Motion.div 
                key={sector.id}
                className="category-card"
                whileHover={{ y: -5 }}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: index * 0.05 }}
              >
                <div className="category-icon">{sector.icon}</div>
                <h3>{sector.label}</h3>
                <p>{REMEDIES_DATA.filter(recipe => recipe.tags.includes(sector.tag)).length} available</p>
                <Link to={`/remedy-library/${sector.id}#recipes`} className="category-link">
                  Explore Remedies
                  <ChevronRight size={16} />
                </Link>
              </Motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="featured-section" id="recipes">
        <div className="lib-container">
          <div className="lib-section-header">
            <h2>{sector?.label || "All recipes"}</h2>
            {sector && <Link to="/remedy-library#recipes">Show all recipes</Link>}
          </div>

          <div className="remedies-grid">
            {featuredRemedies.map((remedy) => (
              <div key={remedy.id} className="remedy-snippet">
                <div 
                  className="snippet-header"
                  style={{ background: `linear-gradient(135deg, ${remedy.colorFrom}, ${remedy.colorTo})` }}
                >
                  <div className="rating">
                    <Heart size={14} fill="white" />
                    {remedy.ingredients.length} ingredients
                  </div>
                </div>
                <div className="snippet-body">
                  <div className="snippet-meta">
                    <Clock size={14} />
                    <span>{remedy.timeMins} mins</span>
                    <span className="dot">•</span>
                    <span>{remedy.difficulty}</span>
                  </div>
                  <h3>{remedy.name}</h3>
                  <p>{remedy.symptoms}</p>
                  <Link to={`/remedy/${remedy.id}`} className="view-link">
                    View Recipe
                  </Link>
                </div>
              </div>
            ))}
          </div>
          
          <div className="cta-block">
            <p>Looking for a personalized recommendation for your family?</p>
            <Link to="/auth?mode=signup" className="lib-button lib-button-primary">
              Join SwasthaParivar Free
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
