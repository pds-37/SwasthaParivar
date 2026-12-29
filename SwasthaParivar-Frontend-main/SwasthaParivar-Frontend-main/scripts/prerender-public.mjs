import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import REMEDIES_DATA from "../src/data/remedies.js";
import { PUBLIC_GUIDES } from "../src/data/publicGuides.js";

const origin = "https://swasthaparivar.priyanshut.dev";
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const template = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const link = (path, text) => `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
const sectors = [
  ["cold_flu", "Cold and cough", "Cold"],
  ["digestion", "Digestion", "Digestion"],
  ["headache", "Pain", "Pain"],
  ["skin", "Skin and hair", "Skin"],
  ["sleep", "Sleep", "Sleep"],
  ["stress", "Relaxation", "Relaxation"],
  ["immunity", "Immunity", "Immunity"],
];
const recipeLinks = (recipes) => list(recipes.map((recipe) =>
  link(`/remedy/${encodeURIComponent(recipe.id)}`, recipe.name)
));

const pages = [
  {
    path: "/", title: "Family Health Records & Medication Reminders | SwasthaParivar",
    description: "Organize family health records, medication reminders, reports, and appointments in one place with SwasthaParivar. Keep each family member's care context together.",
    content: `<h1>Family health records and medication reminders in one place</h1>
      <p>Keep health records, reports, and care reminders organized for each family member.</p>
      <h2>What can SwasthaParivar help with?</h2>
      ${list(["Track medication, checkup, and vaccination reminders by person.", "Keep family health records and reports in one workspace.", "Review care context before a doctor visit."])}
      <p>AI guidance is informational and does not replace a clinician for diagnosis or treatment.</p>
      <p>${link("/family-health-records", "Explore family health records")} · ${link("/family-medication-reminders", "Explore medication reminders")}</p>
      <p>${link("/remedy-library", "Browse traditional preparations")} · ${link("/pricing", "See pricing")} · ${link("/auth?mode=signup", "Create an account")}</p>`,
  },
  {
    path: "/remedy-library", title: "Family Remedy Library | SwasthaParivar",
    description: "Browse eight traditional preparations with ingredient lists and preparation steps. Check suitability with a clinician before use.",
    content: `<h1>Family remedy library</h1><p>Browse traditional preparations by topic. Check ingredients and discuss suitability with a clinician.</p>
      <h2>Browse by topic</h2>${list(sectors.map(([sector, label]) => link(`/remedy-library/${sector}`, label)))}
      <h2>Preparations</h2>${recipeLinks(REMEDIES_DATA)}`,
  },
  {
    path: "/pricing", title: "Pricing | SwasthaParivar",
    description: "Core SwasthaParivar family health tools are free during launch. Family sharing is included, and referrals can unlock 30 days of Pro without payment.",
    content: `<h1>Free access and family sharing</h1><p>Core features are available for free during launch.</p>
      <h2>Free</h2><p>Family profiles, health history, local health chat, and document text extraction.</p>
      <h2>Pro by referral</h2><p>Both accounts receive 30 days of Pro when a referral code is applied. No payment or automatic renewal.</p>
      <h2>Family sharing</h2><p>Invite someone to a shared household with family profiles and care reminders.</p>`,
  },
  {
    path: "/privacy", title: "Privacy Policy | SwasthaParivar",
    description: "Read how SwasthaParivar collects, uses, and protects family health data and what controls are available to users.",
    content: `<h1>Privacy policy</h1><p>Learn how SwasthaParivar handles account details, family health records, reports, reminders, and AI inputs.</p>`,
  },
  {
    path: "/terms", title: "Terms of Service | SwasthaParivar",
    description: "Read the terms that govern use of SwasthaParivar's family health organization tools.",
    content: `<h1>Terms of service</h1><p>These terms cover use of SwasthaParivar's accounts, family dashboards, AI tools, reminders, and reports.</p>`,
  },
  ...PUBLIC_GUIDES.map((guide) => ({
    path: guide.path,
    title: guide.title,
    description: guide.description,
    content: `<h1>${escapeHtml(guide.heading)}</h1><p>${escapeHtml(guide.introduction)}</p>
      ${guide.sections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.text)}</p></section>`).join("")}
      <p>${link(guide.relatedPath, guide.relatedLabel)} · ${link("/auth?mode=signup", "Create an account")}</p>`,
  })),
  ...sectors.map(([sector, label, tag]) => ({
    path: `/remedy-library/${sector}`,
    title: `${label} Preparations | SwasthaParivar`,
    description: `Browse traditional ${label.toLowerCase()} preparations with ingredients and preparation steps. Check suitability with a clinician.`,
    content: `<h1>${escapeHtml(label)} preparations</h1><p>Traditional preparations are informational and are not a substitute for medical care.</p>${recipeLinks(REMEDIES_DATA.filter((recipe) => recipe.tags.includes(tag)))}`,
  })),
  ...REMEDIES_DATA.map((recipe) => ({
    path: `/remedy/${encodeURIComponent(recipe.id)}`,
    title: `${recipe.name} | SwasthaParivar`,
    description: recipe.description,
    content: `<article><h1>${escapeHtml(recipe.name)}</h1><p>${escapeHtml(recipe.description)}</p>
      <h2>Ingredients</h2>${list(recipe.ingredients.map(escapeHtml))}
      <h2>Preparation steps</h2><ol>${recipe.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
      <p>Traditional preparation. Check ingredients and discuss suitability with a clinician.</p>
      <p>${link("/remedy-library", "Back to the remedy library")}</p></article>`,
  })),
];

const replaceMeta = (html, attribute, value, content) => html.replace(
  new RegExp(`<meta ${attribute}="${value}" content="[^"]*" \\/>`),
  `<meta ${attribute}="${value}" content="${escapeHtml(content)}" />`
);

for (const page of pages) {
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`);
  html = replaceMeta(html, "name", "description", page.description);
  html = replaceMeta(html, "property", "og:url", `${origin}${page.path}`);
  html = replaceMeta(html, "property", "og:title", page.title);
  html = replaceMeta(html, "property", "og:description", page.description);
  html = replaceMeta(html, "name", "twitter:title", page.title);
  html = replaceMeta(html, "name", "twitter:description", page.description);
  html = html.replace("</head>", `<link rel="canonical" href="${origin}${page.path}" />\n  </head>`);
  html = html.replace('<div id="root"></div>', `<div id="root"><main class="seo-fallback">${page.content}</main></div>`);

  const output = join(dist, page.path.slice(1), "index.html");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, "utf8");
}

console.log(`Prerendered ${pages.length} public pages`);
