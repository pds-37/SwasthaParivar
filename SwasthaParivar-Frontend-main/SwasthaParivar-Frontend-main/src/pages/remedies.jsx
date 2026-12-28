import { useAuth } from "../components/auth-context";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ChevronDown,
  Heart,
  Leaf,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { motion as Motion } from "framer-motion";

import REMEDIES_DATA from "../data/remedies.js";
import notify from "../lib/notify";
import api from "../lib/api";
import {
  buildCatalog,
  decorateRemedyForContext,
  buildRemedyContext,
  getAllRemedyTags,
  getSeriousSymptomMatch,
} from "../lib/remedyInsights";
import { useFamilyStore } from "../store/family-store";
import "./remedies.css";

const createGradient = (from = "var(--color-primary-strong)", to = "var(--color-primary)") =>
  `linear-gradient(135deg, ${from}, ${to})`;

const shareRemedy = async (remedy) => {
  const text = [
    remedy.name,
    remedy.description || remedy.symptoms,
    `Ingredients: ${(remedy.ingredients || []).slice(0, 5).join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    if (navigator.share) {
      await navigator.share({ title: remedy.name, text });
    } else {
      await navigator.clipboard.writeText(text);
      notify.success("Copied remedy to clipboard");
    }
  } catch {
    // user cancelled share
  }
};

function RemedyCard({ remedy, onOpen, onShare, onToggleFavorite, favorite }) {
  const safetyStatus = remedy.insight?.safetyStatus || "safe";

  return (
    <article className="remedy-card">
      <div
        className="remedy-card__hero"
        style={{ background: createGradient(remedy.colorFrom, remedy.colorTo) }}
      >
        <div className="remedy-card__badges">
          {remedy.insight?.fallbackMatch ? (
            <span className="ai-chip">
              <Sparkles size={14} />
              Nearest match
            </span>
          ) : null}
          {remedy.source === "gemini" ? (
            <span className="ai-chip">
              <Sparkles size={14} />
              Generated
            </span>
          ) : null}
        </div>

        <button
          className={`favorite-chip ${favorite ? "active" : ""}`}
          onClick={() => onToggleFavorite(remedy.id)}
          aria-label={favorite ? "Remove favorite" : "Save favorite"}
        >
          <Heart size={18} />
        </button>
      </div>

      <div className="remedy-card__body">
        <div className="remedy-card__meta">
          <span>{remedy.timeMins} min prep</span>
          <span>{remedy.difficulty || "Easy"}</span>
          <span className={`family-chip family-chip--${safetyStatus}`}>
            {remedy.insight?.familyAwareTag}
          </span>
        </div>

        <h3>{remedy.name}</h3>
        <p className="remedy-card__description">{remedy.description || remedy.symptoms}</p>

        <div className="remedy-card__tags">
          {(remedy.tags || []).slice(0, 3).map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>

        {remedy.insight?.reasons?.length > 0 && (
          <div className="remedy-card__reasons">
            {remedy.insight.reasons.slice(0, 2).map((reason) => (
              <div key={reason} className="info-callout">
                <Sparkles size={14} />
                {reason}
              </div>
            ))}
          </div>
        )}

        {remedy.insight?.contraindications?.length > 0 ? (
          <div className="warning-stack">
            {remedy.insight.contraindications.slice(0, 2).map((warning) => (
              <div key={warning} className="warning-callout">
                <AlertTriangle size={14} />
                {warning}
              </div>
            ))}
          </div>
        ) : null}

        <div className="remedy-card__actions">
          <button className="action-button action-button--primary" onClick={() => onOpen(remedy)}>
            View recipe
            <ChevronDown size={14} />
          </button>
          <button className="action-button action-button--ghost" onClick={() => onShare(remedy)}>
            <Share2 size={14} />
            Share
          </button>
        </div>
      </div>
    </article>
  );
}

function RecipeModal({ remedy, onClose, onToggleFavorite, favorite, onShare, focusLabel }) {
  if (!remedy) return null;

  return (
    <div className="remedy-modal-backdrop" onClick={onClose}>
      <div className="remedy-modal" onClick={(event) => event.stopPropagation()}>
        <button className="remedy-modal__close" onClick={onClose}>
          <X size={18} />
        </button>

        <div
          className="remedy-modal__hero"
          style={{ background: createGradient(remedy.colorFrom, remedy.colorTo) }}
        >
          <div className="remedy-modal__overlay" />
          <div className="remedy-modal__hero-content">
            <div className="remedy-modal__chips">
              {(remedy.tags || []).slice(0, 3).map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
            <h2>{remedy.name}</h2>
            <p>{focusLabel}</p>
          </div>
        </div>

        <div className="remedy-modal__content">
          <div className="modal-section">
            <h3>Description</h3>
            <p>{remedy.description || remedy.symptoms}</p>
          </div>

          <div className="facts-grid">
            <div className="detail-card">
              <span className="detail-card__label">Prep time</span>
              <strong>{remedy.timeMins} min</strong>
            </div>
            <div className="detail-card">
              <span className="detail-card__label">Difficulty</span>
              <strong>{remedy.difficulty || "Easy"}</strong>
            </div>
            <div className="detail-card">
              <span className="detail-card__label">Family-aware tag</span>
              <strong>{remedy.insight?.familyAwareTag}</strong>
            </div>
          </div>

          {remedy.insight?.reasons?.length > 0 && (
            <div className="modal-section">
              <h3>Why It Fits Right Now</h3>
              <div className="detail-pill-row">
                {remedy.insight.reasons.map((reason) => (
                  <span key={reason} className="detail-pill detail-pill--good">
                    {reason}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="remedy-modal__grid">
            <div className="modal-section">
              <h3>Targets</h3>
              <div className="detail-pill-row">
                {(remedy.insight?.targetSymptoms || []).map((item) => (
                  <span key={item} className="detail-pill">
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <div className="modal-section">
              <h3>Active Ingredients</h3>
              <div className="detail-pill-row">
                {(remedy.insight?.activeIngredients || []).map((ingredient) => (
                  <span key={ingredient} className="detail-pill">
                    {ingredient}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="modal-section">
            <h3>Before use</h3>
            <p>This library cannot confirm suitability or determine a personal dose. Review the ingredients with a clinician.</p>
          </div>

          <div className="modal-section">
            <h3>Contraindications</h3>
            {remedy.insight?.contraindications?.length > 0 ? (
              <div className="warning-panel">
                {remedy.insight.contraindications.map((warning) => (
                  <div key={warning}>
                    <AlertTriangle size={14} />
                    <span>{warning}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="safe-callout">
                <Sparkles size={14} />
                No direct contraindications were detected for this profile.
              </div>
            )}
          </div>

          <div className="remedy-modal__grid">
            <div className="modal-section">
              <h3>Ingredients</h3>
              <ul className="detail-list">
                {(remedy.ingredients || []).map((ingredient) => (
                  <li key={ingredient}>{ingredient}</li>
                ))}
              </ul>
            </div>

            <div className="modal-section">
              <h3>Preparation</h3>
              <ol className="detail-list detail-list--numbered">
                {(remedy.steps || []).map((step, index) => (
                  <li key={`${step}-${index}`}>{step}</li>
                ))}
              </ol>
            </div>
          </div>

          {remedy.ayurveda && (
            <div className="modal-section">
              <h3>Ayurvedic Perspective</h3>
              <p>{remedy.ayurveda}</p>
            </div>
          )}

          <div className="remedy-modal__footer">
            <button className="action-button action-button--primary" onClick={() => onToggleFavorite(remedy.id)}>
              <Heart size={16} />
              {favorite ? "Saved" : "Save Remedy"}
            </button>
            <button className="action-button action-button--ghost" onClick={() => onShare(remedy)}>
              <Share2 size={14} />
              Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Remedies() {
  const navigate = useNavigate();
  const {
    members: householdMembers,
    selfMember,
    selectedMember,
    activeView,
  } = useFamilyStore();
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState("All");
  const [hasInteracted, setHasInteracted] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState("family");
  const { user } = useAuth();
  const favoritesKey = "remedy_favs:" + user.id;
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(favoritesKey) || "[]");
    } catch {
      return [];
    }
  });
  const [openRecipe, setOpenRecipe] = useState(null);
  const [generatedRemedy, setGeneratedRemedy] = useState(null);
  const [generatedError, setGeneratedError] = useState("");
  const [generating, setGenerating] = useState(false);
  const generatedSectionRef = useRef(null);

  const resetGeneratedState = () => {
    setGeneratedRemedy(null);
    setGeneratedError("");
  };

  const members = useMemo(() => {
    const seen = new Set();
    return [selfMember, ...(Array.isArray(householdMembers) ? householdMembers : [])].filter((member) => {
      if (!member?._id || seen.has(member._id)) return false;
      seen.add(member._id);
      return true;
    });
  }, [householdMembers, selfMember]);

  useEffect(() => {
    localStorage.setItem(favoritesKey, JSON.stringify(favorites));
  }, [favorites, favoritesKey]);

  useEffect(() => {
    if (activeView === "self" && selfMember?._id) {
      setSelectedMemberId(selfMember._id);
      return;
    }

    if (selectedMember?._id && members.some((member) => member._id === selectedMember._id)) {
      setSelectedMemberId((previous) => (previous === "family" ? selectedMember._id : previous));
    }
  }, [activeView, members, selectedMember?._id, selfMember?._id]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpenRecipe(null);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!generatedRemedy || !generatedSectionRef.current) return;

    generatedSectionRef.current.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, [generatedRemedy]);

  const context = useMemo(
    () => buildRemedyContext(members, selectedMemberId),
    [members, selectedMemberId]
  );

  const tagOptions = useMemo(
    () => getAllRemedyTags(REMEDIES_DATA, context.recommendedTags),
    [context.recommendedTags]
  );

  const querySeriousMatch = useMemo(
    () => getSeriousSymptomMatch(query),
    [query]
  );
  const seriousMatch = querySeriousMatch;
  const seriousSymptomText = query;

  const rankedRemedies = useMemo(() => {
    if (seriousMatch) return [];
    return buildCatalog(REMEDIES_DATA, context, query, activeTag);
  }, [activeTag, context, query, seriousMatch]);

  const fallbackRemedies = useMemo(() => {
    if (seriousMatch) return [];
    return buildCatalog(REMEDIES_DATA, context, "", activeTag === "All" ? "All" : activeTag).slice(0, 6);
  }, [activeTag, context, seriousMatch]);

  const visibleRemedies = hasInteracted ? rankedRemedies : fallbackRemedies;
  const hasCatalogFilters = Boolean(query.trim()) || activeTag !== "All";
  const showingNearestMatches =
    hasCatalogFilters &&
    visibleRemedies.length > 0 &&
    visibleRemedies.every((remedy) => remedy.insight?.fallbackMatch);
  const generationSeed =
    query.trim() ||
    (activeTag !== "All" ? activeTag : context.recommendedTags[0] || "daily immunity");

  const handleToggleFavorite = (id) => {
    setFavorites((previous) =>
      previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]
    );
  };

  const openFamilyAI = (symptomText = "") => {
    if (symptomText) {
      sessionStorage.setItem("remedies_red_flag_query", symptomText);
    }
    navigate("/ai-chat");
  };

  const handleFocusChange = (event) => {
    setSelectedMemberId(event.target.value);
    resetGeneratedState();
  };

  const handleQueryChange = (event) => {
    const nextQuery = event.target.value;
    setQuery(nextQuery);
    setHasInteracted(true);

    if (nextQuery.trim()) {
      setActiveTag("All");
    }

    if (generatedRemedy || generatedError) {
      resetGeneratedState();
    }
  };

  const handleTagSelect = (tag) => {
    setActiveTag(tag);
    setQuery("");
    resetGeneratedState();
    setHasInteracted(true);
  };

  const clearFilters = () => {
    setQuery("");
    setActiveTag("All");
    resetGeneratedState();
    setHasInteracted(false);
  };

  const handleGenerateRemedy = async () => {
    const seedText = String(generationSeed || "").trim();

    if (!seedText) {
      setGeneratedError("Enter symptoms or choose a tag first.");
      return;
    }

    const redFlagMatch = getSeriousSymptomMatch(seedText);
    if (redFlagMatch) {
      openFamilyAI(seedText);
      return;
    }

    setGeneratedError("");
    setGeneratedRemedy(null);
    setGenerating(true);

    try {
      const match = buildCatalog(REMEDIES_DATA, context, seedText, activeTag)[0];
      let generated = match;
      if (!match && navigator.onLine) {
        const res = await api.post("/remedies/generate", {
          query: seedText, memberId: selectedMemberId,
        }, { suppressErrorToast: true });
        if (res?.remedy) generated = decorateRemedyForContext(res.remedy, context, seedText);
      }
      if (!generated || generated.insight?.safetyStatus === "avoid") {
        setGeneratedError("No matching recipe for this profile.");
        return;
      }
      setGeneratedRemedy(generated);
      setOpenRecipe(generated);
    } catch (error) {
      setGeneratedError(error.serverMessage || "No matching recipe available.");
    } finally {
      setGenerating(false);
    }
  };

  const focusMembersLabel =
    selectedMemberId === "family"
      ? "Whole family profile check"
      : `${members.find((member) => member._id === selectedMemberId)?.name || "Selected"} profile check`;

  const resultsTitle = showingNearestMatches
    ? "Related matches"
    : hasCatalogFilters
      ? "Matched remedies"
      : "Recommended remedies";

  const resultsDescription = showingNearestMatches
    ? "No exact match was found, so these are the closest recipes for the current profile."
    : hasCatalogFilters
      ? "Ranked by symptom fit, selected tag, and family safety checks."
      : "Profile-aware options from the family remedy catalog.";

  return (
    <div className="remedies-page">
      <section className="remedies-hero">
        <Motion.div
          className="hero-copy"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <div className="hero-kicker">
            <Leaf size={18} />
            Remedies
            <span className="hero-badge">Care Edition</span>
          </div>
          <h1>Remedies for your family.</h1>
          <p>
            Smart filtering considers age, conditions, allergies, and medications to suggest what fits best.
          </p>
          <div className="hero-trust-badge">
            <ShieldCheck size={18} />
            <span><strong>Filtered by saved profiles</strong></span>
          </div>
        </Motion.div>

        <Motion.div
          className="hero-panel"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          <label className="hero-field">
            <span>👨‍👩‍👧 Who needs help today?</span>
            <select value={selectedMemberId} onChange={handleFocusChange}>
              <option value="family">Whole Family</option>
              {members.map((member) => (
                <option key={member._id} value={member._id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>

          <label className="hero-field hero-field--search">
            <span>🔍 What are the symptoms?</span>
            <div className="search-shell">
              <input
                placeholder="Try: cough, acidity, headache, poor sleep..."
                value={query}
                onChange={handleQueryChange}
              />
            </div>
          </label>

          <div className="hero-panel__actions">
            <button 
              className={`action-button action-button--primary action-button--glow ${generating ? 'loading' : ''}`} 
              onClick={handleGenerateRemedy}
              disabled={generating}
            >
              {generating ? (
                <>
                  <Sparkles size={16} className="spin" />
                  Searching...
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  Get personalized remedies
                </>
              )}
            </button>
            <p className="hero-microcopy">Results are tailored to your inputs</p>
          </div>

          {generatedError ? (
            <div className="hero-feedback hero-feedback--warning">
              <AlertTriangle size={14} />
              <span>{generatedError}</span>
            </div>
          ) : null}
        </Motion.div>
      </section>



      {!seriousMatch && generatedRemedy ? (
        <section ref={generatedSectionRef} className="generated-remedy-section">
          <section className="remedies-results-header">
            <div>
              <div className="remedies-results-title">
                <h2>Best safe match</h2>
                <span>1 curated remedy</span>
              </div>
              <p>
                Selected from the remedy catalog using symptom fit and family safety checks.
              </p>
            </div>
            <button className="action-button action-button--ghost" onClick={resetGeneratedState}>
              Dismiss
            </button>
          </section>

          <section className="remedies-grid">
            <RemedyCard
              remedy={generatedRemedy}
              onOpen={setOpenRecipe}
              onShare={shareRemedy}
              onToggleFavorite={handleToggleFavorite}
              favorite={favorites.includes(generatedRemedy.id)}
            />
          </section>
        </section>
      ) : null}

      <section className="tag-filter-container">
        <label className="hero-field">
          <span>Browse by Category</span>
          <select
            value={activeTag}
            onChange={(e) => handleTagSelect(e.target.value)}
          >
            {tagOptions.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </label>
      </section>

      {seriousMatch ? (
        <section className="triage-panel">
          <div className="triage-panel__icon">
            <AlertTriangle size={18} />
          </div>
          <div>
            <strong>{seriousMatch.label}</strong>
            <p>{seriousMatch.guidance}</p>
          </div>
          <div className="triage-panel__actions">
            <button className="action-button action-button--ghost" onClick={clearFilters}>
              Clear symptoms
            </button>
            <button className="action-button action-button--primary" onClick={() => openFamilyAI(seriousSymptomText)}>
              Open Family AI
            </button>
          </div>
        </section>
      ) : null}

      {!seriousMatch ? (
        hasInteracted ? (
          <>
            <section className="remedies-results-header">
              <div>
                <div className="remedies-results-title">
                  <h2>{resultsTitle}</h2>
                  <span>{visibleRemedies.length} {visibleRemedies.length === 1 ? "match" : "matches"}</span>
                </div>
                <p>{resultsDescription}</p>
              </div>
              <button className="action-button action-button--ghost" onClick={clearFilters}>
                Reset filters
              </button>
            </section>

            <section className="remedies-grid">
              {visibleRemedies.map((remedy) => (
                <RemedyCard
                  key={remedy.id}
                  remedy={remedy}
                  onOpen={setOpenRecipe}
                  onShare={shareRemedy}
                  onToggleFavorite={handleToggleFavorite}
                  favorite={favorites.includes(remedy.id)}
                />
              ))}
            </section>

            {visibleRemedies.length === 0 ? (
              <div className="empty-state">
                <h3>No recipes matched.</h3>
                <p>Reset the filters or ask Family AI for a safer next step.</p>
              </div>
            ) : null}
          </>
        ) : (
          <div className="empty-state" style={{ marginTop: '32px', padding: '48px 20px' }}>
            <Sparkles size={42} style={{ color: 'var(--text-soft)', marginBottom: '16px', opacity: 0.6 }} />
            <h3 style={{ fontSize: '1.25rem', marginBottom: '8px' }}>Ready to find a remedy?</h3>
            <p style={{ maxWidth: '440px', margin: '0 auto', lineHeight: 1.6, color: 'var(--muted)' }}>
              Select a category from the dropdown or search for symptoms (like "cough", "digestion") to view profile-aware recipes.
            </p>
          </div>
        )
      ) : null}

      <RecipeModal
        remedy={openRecipe}
        onClose={() => setOpenRecipe(null)}
        onToggleFavorite={handleToggleFavorite}
        favorite={Boolean(openRecipe && favorites.includes(openRecipe.id))}
        onShare={shareRemedy}
        focusLabel={focusMembersLabel}
      />

      {generating && (
        <Motion.div 
          className="remedy-loader-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="remedy-loader-card">
            <div className="remedy-loader-icon">
              <Sparkles size={32} className="spin" />
            </div>
            <h3>Analyzing Symptoms</h3>
            <p>Checking the catalog against the selected profile...</p>
            <div className="remedy-loader-bar">
              <Motion.div 
                className="remedy-loader-progress"
                animate={{ width: ["0%", "40%", "70%", "100%"] }}
                transition={{ duration: 4, times: [0, 0.4, 0.8, 1], repeat: Infinity }}
              />
            </div>
          </div>
        </Motion.div>
      )}
    </div>
  );
}
