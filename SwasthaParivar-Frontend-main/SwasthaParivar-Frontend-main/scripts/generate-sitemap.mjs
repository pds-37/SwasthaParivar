import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import REMEDIES_DATA from "../src/data/remedies.js";
import { PUBLIC_GUIDES } from "../src/data/publicGuides.js";

const origin = "https://swasthaparivar.priyanshut.dev";
const sectors = [
  ["cold_flu", "Cold"],
  ["digestion", "Digestion"],
  ["headache", "Pain"],
  ["skin", "Skin"],
  ["sleep", "Sleep"],
  ["stress", "Relaxation"],
  ["immunity", "Immunity"],
];

const paths = [
  "/",
  "/remedy-library",
  ...PUBLIC_GUIDES.map((guide) => guide.path),
  "/pricing",
  "/privacy",
  "/terms",
  ...sectors
    .filter(([, tag]) => REMEDIES_DATA.some((remedy) => remedy.tags.includes(tag)))
    .map(([sector]) => `/remedy-library/${sector}`),
  ...REMEDIES_DATA.map((remedy) => `/remedy/${encodeURIComponent(remedy.id)}`),
];

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`),
  "</urlset>",
  "",
].join("\n");

const sitemapPath = fileURLToPath(new URL("../public/sitemap.xml", import.meta.url));
await writeFile(sitemapPath, xml, "utf8");
console.log(`Generated sitemap for ${paths.length} public pages`);
